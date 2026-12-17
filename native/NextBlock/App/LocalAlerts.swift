import Foundation

struct ReminderTiming {
  static let leads = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880]
  var leadMinutes = 1440
  var lunchTime = "10:00"

  var leadLabel: String {
    if leadMinutes < 60 { return "\(leadMinutes) minutes" }
    return leadMinutes == 60 ? "1 hour" : "\(leadMinutes / 60) hours"
  }

  static func load(_ defaults: UserDefaults) -> Self {
    let minutes = defaults.integer(forKey: "nextblock.workLead")
    return Self(leadMinutes: leads.contains(minutes) ? minutes : 1440,
                lunchTime: defaults.string(forKey: "nextblock.lunchTime") ?? "10:00")
  }

  func save(_ defaults: UserDefaults) {
    defaults.set(leadMinutes, forKey: "nextblock.workLead")
    defaults.set(lunchTime, forKey: "nextblock.lunchTime")
  }
}

struct LocalReminder {
  let id: String
  let date: Date
  let title, body: String

  static func plan(_ data: SchoolData, now: Date, timing: ReminderTiming = ReminderTiming()) -> [LocalReminder] {
    var reminders: [LocalReminder] = []
    for work in data.work where !work.finished {
      guard let due = work.deadline else { continue }
      let fire = due.addingTimeInterval(-60 * Double(timing.leadMinutes))
      guard fire > now else { continue }
      reminders.append(Self(id: "local.work." + work.key, date: fire,
                            title: "Due in \(timing.leadLabel)", body: work.title))
    }
    for day in data.days where day.open {
      guard let fire = School.instant(day.date, timing.lunchTime), fire > now else { continue }
      let menu = ["north", "south"].compactMap { data.menu(fire, $0).first?.nonempty }
      guard !menu.isEmpty else { continue }
      reminders.append(Self(id: "local.lunch." + day.date, date: fire,
                            title: "Today’s lunch", body: menu.joined(separator: " · ")))
    }
    return Array(reminders.sorted { $0.date < $1.date }.prefix(60))
  }
}

#if os(iOS) && !NEXT_BLOCK_PUSH
  import SwiftUI
  import BackgroundTasks
  import UserNotifications

  @MainActor @Observable
  final class SchoolAlerts {
    static let shared = SchoolAlerts()
    nonisolated static let refreshID =
      (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?
        .first { $0.hasSuffix(".alerts") } ?? "gg.smke.wickcentral.alerts"
    private let preference = "nextblock.localAlerts"
    private let seen = "nextblock.localNoticeIDs"
    private weak var session: SessionAccess?
    private let center = UNUserNotificationCenter.current()
    private var job: Task<Void, Never>?
    private(set) var timing = ReminderTiming.load(.standard)

    func changeTiming(_ value: ReminderTiming, store: Store) {
      timing = value
      timing.save(.standard)
      if let data = store.data { sync(data) }
    }

    private(set) var enabled = false
    private(set) var busy = false
    var message: String?
    var openInbox = false
    var available: Bool { session != nil }

    func connect(_ access: SessionAccess?) {
      session = access
      enabled = available && UserDefaults.standard.bool(forKey: preference)
    }

    func notices() async throws -> [SchoolNotice] {
      guard let owner = session else { throw CancellationError() }
      let rows: [SchoolNotice] = try await owner.perform { token in
        try await API(token: token).list("announcements?date=" + School.key(.now))
      }
      guard owner === session else { throw CancellationError() }
      return rows
    }

    func signOut() {
      job?.cancel()
      enabled = false
      busy = false
      openInbox = false
      message = nil
      session = nil
      UserDefaults.standard.removeObject(forKey: preference)
      UserDefaults.standard.removeObject(forKey: seen)
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshID)
      Vault.clearAlerts(center)
    }

    func toggle(_ on: Bool, store: Store) async {
      guard let owner = session, !busy else { return }
      if !on {
        signOut()
        connect(owner)
        return
      }
      busy = true
      defer { if session === owner { busy = false } }
      let granted = try? await center.requestAuthorization(options: [.alert, .sound])
      guard session === owner else { return }
      guard granted == true else {
        message = "Allow notifications for Next Block in iPhone Settings."
        return
      }
      enabled = true
      UserDefaults.standard.set(true, forKey: preference)
      if let data = store.data { sync(data) }
    }

    func scheduleRefresh() {
      guard enabled else { return }
      let request = BGAppRefreshTaskRequest(identifier: Self.refreshID)
      request.earliestBeginDate = Date().addingTimeInterval(1800)
      try? BGTaskScheduler.shared.submit(request)
    }

    func sync(_ data: SchoolData) {
      guard enabled else { return }
      scheduleRefresh()
      let previous = job
      previous?.cancel()
      job = Task {
        await previous?.value
        guard !Task.isCancelled else { return }
        message = nil
        let plan = LocalReminder.plan(data, now: .now, timing: timing)
        let ids = Set(plan.map(\.id))
        let pending = await center.pendingNotificationRequests()
        guard !Task.isCancelled else { return }
        center.removePendingNotificationRequests(withIdentifiers:
          pending.map(\.identifier).filter { $0.hasPrefix("local.") && !ids.contains($0) })
        for item in plan {
          guard !Task.isCancelled else { return }
          let content = UNMutableNotificationContent()
          content.title = item.title
          content.body = item.body
          content.sound = .default
          let parts = School.calendar.dateComponents(
            [.timeZone, .year, .month, .day, .hour, .minute, .second], from: item.date)
          let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
          do {
            try await center.add(UNNotificationRequest(identifier: item.id, content: content, trigger: trigger))
          } catch {
            if !Task.isCancelled { message = "Some reminders couldn’t be scheduled." }
          }
          if Task.isCancelled {
            center.removePendingNotificationRequests(withIdentifiers: [item.id])
            return
          }
        }
        do {
          let rows = try await notices()
          try Task.checkCancellation()
          let ids = rows.map(\.id)
          if let old = UserDefaults.standard.stringArray(forKey: seen),
            let first = rows.first(where: { !old.contains($0.id) }) {
            let content = UNMutableNotificationContent()
            content.title = "School announcements"
            content.body = first.title
            content.sound = .default
            content.userInfo = ["eventId": first.id]
            try await center.add(UNNotificationRequest(identifier: "local.school", content: content, trigger: nil))
            try Task.checkCancellation()
          }
          UserDefaults.standard.set(ids, forKey: seen)
        } catch {
          if !Task.isCancelled { message = "Couldn’t check school announcements. We’ll retry on the next sync." }
        }
      }
    }

    func finishSync() async { await job?.value }
  }

  extension Store {
    func refreshAlerts() async {
      let alerts = SchoolAlerts.shared
      if starting {
        await start()
      } else if alerts.enabled {
        await reload()
      }
      alerts.scheduleRefresh()
      await alerts.finishSync()
    }
  }

  struct LocalAlertToggle: View {
    @Environment(Store.self) var store
    var body: some View {
      let alerts = SchoolAlerts.shared
      Toggle("Local notifications", isOn: Binding(get: { alerts.enabled }, set: { value in
        Task { await alerts.toggle(value, store: store) }
      })).disabled(alerts.busy)
      if alerts.enabled {
        Picker("Before work is due", selection: Binding(
          get: { alerts.timing.leadMinutes },
          set: { minutes in
            var timing = alerts.timing
            timing.leadMinutes = minutes
            alerts.changeTiming(timing, store: store)
          }
        )) {
          ForEach(ReminderTiming.leads, id: \.self) { minutes in
            Text(ReminderTiming(leadMinutes: minutes).leadLabel).tag(minutes)
          }
        }
        DatePicker("Lunch menu (Eastern)", selection: Binding(
          get: { School.instant("2001-01-01", alerts.timing.lunchTime) ?? .now },
          set: { date in
            var timing = alerts.timing
            timing.lunchTime = School.format(date, "HH:mm")
            alerts.changeTiming(timing, store: store)
          }
        ), displayedComponents: .hourAndMinute)
        .environment(\.timeZone, School.zone)
      }
      Text("New school announcements appear when the app syncs. iOS decides when it can refresh in the background.")
        .font(.nextBlock(.footnote)).foregroundStyle(.secondary)
    }
  }
#endif
