#if NEXT_BLOCK_PUSH
  import SwiftUI
  import UserNotifications
  #if os(iOS)
    import UIKit
  #else
    import AppKit
  #endif

  @MainActor
  final class SchoolAlertDelegate: NSObject {
    func registered(_ data: Data) {
      Task { await SchoolAlerts.shared.register(data) }
    }
  }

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
    private(set) var enabled = false
    private(set) var busy = false
    private(set) var message: String?
    var available: Bool { session != nil }

    func connect(_ access: SessionAccess?) {
      session = access
      enabled = access != nil && UserDefaults.standard.bool(forKey: preference)
      busy = false
      message = nil
      if enabled { requestToken() }
    }

    func signOut() {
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
          stop()
          UserDefaults.standard.removeObject(forKey: preference)
        }
      } catch {
        if owner === session { message = "Couldn’t change school alerts. Try again." }
      }
    }

    func register(_ data: Data) async {
      guard enabled, !busy, let owner = session else { return }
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
      defer { if owner === session { busy = false } }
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

  struct SchoolAlertSettings: View {
    var body: some View {
      let alerts = SchoolAlerts.shared
      if alerts.available {
        Section("Notifications") {
          Toggle("School announcements", isOn: Binding(get: { alerts.enabled }, set: { value in
            Task { await alerts.toggle(value) }
          })).disabled(alerts.busy)
          if let message = alerts.message {
            Text(message).font(.nextBlock(.footnote)).foregroundStyle(.secondary)
          }
        }
      }
    }
  }
#endif
