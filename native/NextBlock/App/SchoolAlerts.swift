#if NEXT_BLOCK_PUSH || os(iOS)
  import SwiftUI
  import UserNotifications
  #if os(iOS)
    import UIKit
  #else
    import AppKit
  #endif

  @MainActor
  final class SchoolAlertDelegate: NSObject, UNUserNotificationCenterDelegate {
    override init() {
      super.init()
      UNUserNotificationCenter.current().delegate = self
    }

    nonisolated func userNotificationCenter(
      _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
      #if !NEXT_BLOCK_PUSH
        if notification.request.identifier.hasPrefix("local.") { return [.banner, .sound] }
      #endif
      guard notification.request.content.userInfo["eventId"] != nil else { return [] }
      return await MainActor.run { SchoolAlerts.shared.enabled ? [.banner, .sound] : [] }
    }

    nonisolated func userNotificationCenter(
      _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
    ) async {
      guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
        response.notification.request.content.userInfo["eventId"] != nil else { return }
      await MainActor.run { SchoolAlerts.shared.openInbox = true }
    }

    #if NEXT_BLOCK_PUSH
    func registered(_ data: Data) {
      Task { await SchoolAlerts.shared.register(data) }
    }
    #endif
  }

  #if NEXT_BLOCK_PUSH
  #if os(iOS)
    extension SchoolAlertDelegate: UIApplicationDelegate {
      func application(_ app: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        registered(token)
      }
      func application(_ app: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        SchoolAlerts.shared.failed()
      }
    }
  #else
    extension SchoolAlertDelegate: NSApplicationDelegate {
      func application(_ app: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        registered(token)
      }
      func application(_ app: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        SchoolAlerts.shared.failed()
      }
    }
  #endif

  @Observable @MainActor
  final class SchoolAlerts {
    static let shared = SchoolAlerts()
    private let preference = "nextblock.schoolAlerts"
    private let installation = "nextblock.pushInstallation"
    private weak var session: SessionAccess?
    private var pendingToken: Data?
    private(set) var enabled = false
    private(set) var busy = false
    private(set) var message: String?
    var openInbox = false

    func notices() async throws -> [SchoolNotice] {
      guard let owner = session else { throw CancellationError() }
      let rows: [SchoolNotice] = try await owner.perform { token in
        try await API(token: token).list("announcements?date=" + School.key(.now))
      }
      guard owner === session else { throw CancellationError() }
      return rows
    }

    var available: Bool { session != nil }

    func connect(_ access: SessionAccess?) {
      pendingToken = nil
      session = access
      enabled = access != nil && UserDefaults.standard.bool(forKey: preference)
      busy = false
      message = nil
      if enabled { requestToken() }
    }

    func signOut() {
      openInbox = false
      if enabled { stop() }
      UserDefaults.standard.removeObject(forKey: preference)
      connect(nil)
    }

    private func requestToken() {
      #if os(iOS)
        UIApplication.shared.registerForRemoteNotifications()
      #else
        NSApplication.shared.registerForRemoteNotifications()
      #endif
    }

    private func stop() {
      #if os(iOS)
        UIApplication.shared.unregisterForRemoteNotifications()
      #else
        NSApplication.shared.unregisterForRemoteNotifications()
      #endif
    }

    func toggle(_ allow: Bool) async {
      guard let owner = session, !busy else { return }
      busy = true
      message = nil
      defer { if owner === session { busy = false } }
      do {
        if allow {
          let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
          guard owner === session else { return }
          guard granted else {
            message = "Allow notifications for Next Block in Settings."
            return
          }
          enabled = true
          message = "Registering for school alerts…"
          requestToken()
        } else {
          if let id = UserDefaults.standard.string(forKey: installation) {
            _ = try await owner.perform { token in
              try await API(token: token).request("notifications/native/unregister", "POST", ["installationId": id])
            }
          }
          guard owner === session else { return }
          enabled = false
          pendingToken = nil
          stop()
          UserDefaults.standard.removeObject(forKey: preference)
        }
      } catch {
        if owner === session { message = "Couldn’t change school alerts. Try again." }
      }
    }

    func register(_ data: Data) async {
      guard enabled, let owner = session else { return }
      if busy {
        pendingToken = data
        return
      }
      let defaults = UserDefaults.standard
      let id = defaults.string(forKey: installation) ?? UUID().uuidString
      defaults.set(id, forKey: installation)
      #if NEXT_BLOCK_PUSH_SANDBOX
        let provider = "apns-sandbox"
      #else
        let provider = "apns"
      #endif
      let device = data.map { String(format: "%02x", $0) }.joined()
      busy = true
      defer {
        if owner === session {
          busy = false
          if let pendingToken {
            self.pendingToken = nil
            if pendingToken != data {
              Task { if owner === session { await register(pendingToken) } }
            }
          }
        }
      }
      do {
        _ = try await owner.perform { token in
          try await API(token: token).request("notifications/native/register", "POST",
            ["installationId": id, "provider": provider, "token": device])
        }
        guard owner === session else { return }
        defaults.set(true, forKey: preference)
        message = nil
      } catch {
        if owner === session { failed() }
      }
    }

    func failed() {
      guard enabled else { return }
      enabled = UserDefaults.standard.bool(forKey: preference)
      message = "Couldn’t register for school alerts. Try again later."
    }
  }

  #else
    extension SchoolAlertDelegate: UIApplicationDelegate {}
  #endif

  struct SchoolNotice: Decodable, Identifiable {
    let id: String
    let title: String
    let body: String
  }

  struct SchoolNotices: View {
    @Environment(Store.self) private var store
    @Environment(\.colorScheme) private var scheme
    @State private var items: [SchoolNotice]?
    @State private var failed = false

    var body: some View {
      Group {
        if let items, !items.isEmpty {
          List(items) { notice in
            VStack(alignment: .leading, spacing: 8) {
              Text(notice.title).font(.nextBlock(.headline))
              Text(linkedSchoolText(notice.body)).font(.nextBlock(.body)).tint(.blue).textSelection(.enabled)
            }.padding(.vertical, 8)
              .listRowBackground(isPhone ? store.look.card(scheme) : nil)
          }.refreshable { await load() }
        } else if failed {
          ContentUnavailableView {
            Label("Couldn’t load announcements", systemImage: "wifi.exclamationmark")
          } actions: {
            Button("Retry") { Task { await load() } }
          }
        } else if items != nil {
          ContentUnavailableView("No active announcements", systemImage: "bell")
        } else {
          ProgressView("Loading school announcements…")
        }
      }
      .navigationTitle("School announcements")
      .task { await load() }
    }

    private func load() async {
      failed = false
      do { items = try await SchoolAlerts.shared.notices() }
      catch { if !Task.isCancelled { failed = true } }
    }
  }

  struct SchoolAlertSettings: View {
    var body: some View {
      let alerts = SchoolAlerts.shared
      if alerts.available {
        Section("Notifications") {
          #if NEXT_BLOCK_PUSH
          Toggle("School announcements", isOn: Binding(get: { alerts.enabled }, set: { value in
            Task { await alerts.toggle(value) }
          })).disabled(alerts.busy)
          #else
          LocalAlertToggle()
          #endif
          NavigationLink("View school announcements") { SchoolNotices().modifier(PhoneBackground()) }
          if let message = alerts.message {
            Text(message).font(.nextBlock(.footnote)).foregroundStyle(.secondary)
          }
        }
      }
    }
  }
#endif
