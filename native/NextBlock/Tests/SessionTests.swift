import Foundation

// swiftc App/Session.swift Tests/SessionTests.swift -o session-tests
@main
struct SessionTests {
  @MainActor
  static func main() async throws {
    let valid = Date().addingTimeInterval(900)
    let key = Data(repeating: 7, count: 32)
    let old = Session(token: "first", refresh: "r1", expiry: valid, key: key)
    let next = Session(token: "second", refresh: "r2", expiry: valid, key: Data())
    var saved: Data?
    var locked = false
    var calls = 0
    let login = SessionAccess(old, save: {
      if locked { throw Failure.keychain }
      saved = try JSONEncoder().encode($0)
    }, exchange: { refresh in
      precondition(refresh == "r1")
      calls += 1
      try await Task.sleep(for: .milliseconds(20))
      return next
    })
    login.persist()
    precondition(saved != nil)
    @Sendable func resource(_ token: String) async throws -> String {
      if token == "first" { throw Failure.unauthorized }
      return token
    }
    locked = true
    async let a = login.perform(resource)
    async let b = login.perform(resource)
    let results = try await [a,b]
    precondition(results == ["second","second"] && calls == 1 && login.needsSave)
    locked = false
    _ = try await login.perform(resource)
    let restored = try JSONDecoder().decode(Session.self, from: saved!)
    precondition(restored.refresh == "r2" && restored.key == key && !login.needsSave)
    let restarted = SessionAccess(restored, save: nil, exchange: { _ in fatalError("Unexpected refresh") })
    let token = try await restarted.perform(resource)
    precondition(token == "second")

    var expired = old
    expired.expiry = .distantPast
    var offline = true
    let intermittent = SessionAccess(expired, save: nil, exchange: { refresh in
      precondition(refresh == "r1")
      if offline { throw URLError(.notConnectedToInternet) }
      return next
    })
    do {
      _ = try await intermittent.perform(resource)
      fatalError("Expected offline error")
    } catch let error as URLError { precondition(error.code == .notConnectedToInternet) }
    precondition(intermittent.value.refresh == "r1")
    offline = false
    let reconnected = try await intermittent.perform(resource)
    precondition(reconnected == "second")

    var attempts = 0
    let rejected = SessionAccess(old, save: nil, exchange: { _ in next })
    do {
      try await rejected.perform { _ in attempts += 1; throw Failure.unauthorized }
      fatalError("Expected rejected request")
    } catch Failure.unauthorized { precondition(attempts == 2 && rejected.value.refresh == "r2") }
    let revoked = SessionAccess(expired, save: nil, exchange: { _ in throw Failure.expired })
    do {
      _ = try await revoked.perform(resource)
      fatalError("Revoked grants must require sign-in")
    } catch Failure.expired {}
    let personal = SessionAccess(Session(token: "first", key: key), save: nil,
      exchange: { _ in fatalError("Personal tokens cannot refresh") })
    do {
      _ = try await personal.perform(resource)
      fatalError("Invalid personal token must require sign-in")
    } catch Failure.expired {}

    var resumed = false
    let signingOut = SessionAccess(expired, save: { _ in fatalError("Saved after logout") },
      exchange: { _ in
        resumed = true
        try? await Task.sleep(for: .milliseconds(200))
        return next
      })
    let pending = Task { try await signingOut.perform(resource) }
    while !resumed { await Task.yield() }
    signingOut.invalidate()
    do {
      _ = try await pending.value
      fatalError("A late refresh must not restore a signed-out account")
    } catch is CancellationError {}
    print("Passed renewal, concurrent requests, Keychain retry, restart, offline, revocation, personal token and logout checks.")
  }
}
