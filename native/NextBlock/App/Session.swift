import Foundation

enum Failure: LocalizedError {
  case expired, unauthorized, invalid, keychain, unavailable, denied
  case server(Int)
  case widgets
  var errorDescription: String? {
    switch self {
    case .expired: "Your connection expired. Sign in again."
    case .unauthorized: "Next Block couldn’t verify this request. Please retry."
    case .unavailable: "Unlock your device to resume your saved session."
    case .invalid: "Check your personal token or start sign-in again."
    case .denied: "Sign-in was cancelled or expired."
    case .keychain: "Keychain couldn’t save your sign-in. Unlock your device and retry."
    case .server(403): "This connection lacks permission. Check app access in Next Block Settings."
    case .server(let status):
      "Next Block couldn’t complete the request (\(status)). Please try again."
    case .widgets: "Widget storage is unavailable. Check the app group in this installation."
    }
  }
}
struct Session: Codable {
  var token: String
  var refresh: String?
  var expiry: Date?
  var key: Data
}

#if os(iOS)
  import UIKit
#endif

/// One owner per sign-in. A refresh token can be used only once, even across concurrent requests.
@MainActor
final class SessionAccess {
  private(set) var value: Session
  private(set) var needsSave = false
  private var active = true
  private var rotation: Task<Void, Error>?
  private let save: ((Session) throws -> Void)?
  private let exchange: (String) async throws -> Session

  init(_ value: Session, save: ((Session) throws -> Void)?,
       exchange: @escaping (String) async throws -> Session) {
    self.value = value
    self.save = save
    self.exchange = exchange
  }

  func persist() {
    guard active, let save else { return }
    do {
      try save(value)
      needsSave = false
    } catch {
      // A locked device can reject writes. Keep the new pair and retry on unlock.
      needsSave = true
    }
  }

  func invalidate() {
    active = false
    rotation?.cancel()
  }

  private func renew() async throws {
    guard active else { throw CancellationError() }
    if let rotation { return try await rotation.value }
    guard let refresh = value.refresh else { throw Failure.expired }
    let task = Task { [self] in
      defer { rotation = nil }
      try Task.checkCancellation()
      #if os(iOS)
        guard UIApplication.shared.isProtectedDataAvailable else { throw Failure.unavailable }
        // Finish the exchange and Keychain write together if the user switches apps.
        let app = UIApplication.shared
        let background = app.beginBackgroundTask(withName: "Renew Next Block session") { [weak self] in
          self?.rotation?.cancel()
        }
        defer { if background != .invalid { app.endBackgroundTask(background) } }
      #endif
      let pair = try await exchange(refresh)
      guard active else { throw CancellationError() }
      // The encrypted schedule is still tied to the original device key.
      value.token = pair.token
      value.refresh = pair.refresh
      value.expiry = pair.expiry
      persist()
    }
    rotation = task
    try await task.value
  }

  func perform<T>(_ operation: (String) async throws -> T) async throws -> T {
    guard active else { throw CancellationError() }
    if needsSave { persist() }
    let due = value.refresh != nil && (value.expiry ?? .distantPast).timeIntervalSinceNow < 90
    if due || rotation != nil { try await renew() }
    guard active else { throw CancellationError() }
    let token = value.token
    do {
      return try await operation(token)
    } catch Failure.unauthorized {
      guard active else { throw CancellationError() }
      guard value.refresh != nil else { throw Failure.expired }
      // A second 401 after renewal is a request failure. Only invalid_grant ends OAuth.
      if token == value.token {
        guard !due else { throw Failure.unauthorized }
        try await renew()
      }
      guard active else { throw CancellationError() }
      return try await operation(value.token)
    }
  }
}
