import Foundation

import WidgetKit

#if os(iOS)
  import ActivityKit
  import BackgroundTasks
#endif
@MainActor
enum WidgetSync {
  static func publish(_ snapshot: WickWidgetSnapshot?) throws {
    guard let url = WickAppGroup.snapshotURL() else { throw Failure.widgets }
    try write(snapshot, to: url)
    WidgetCenter.shared.reloadAllTimelines()
  }
  static func write(_ snapshot: WickWidgetSnapshot?, to url: URL) throws {
    if let snapshot {
      try JSONEncoder().encode(snapshot).write(to: url, options: .atomic)
    } else if FileManager.default.fileExists(atPath: url.path) {
      try FileManager.default.removeItem(at: url)
    }
  }
  #if os(iOS)
    typealias Live = Activity<WickScheduleAttributes>
    // JAS may change the bundle ID after Xcode expands the permitted identifier.
    static let identifier =
      (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?
        .first { $0.hasSuffix(".schedule") } ?? "gg.smke.wickcentral.schedule"

    static func scheduleRefresh() {
      var next: Date?
      #if !NEXT_BLOCK_PUSH
        if SchoolAlerts.shared.refreshRequested { next = Date().addingTimeInterval(1800) }
      #endif
      if !Live.activities.isEmpty, let snap = WickAppGroup.loadSnapshot() {
        let current = WickScheduleResolver.resolve(snapshot: snap, at: Date())
        if let slot = current.activeSlot {
          next = min(next ?? .distantFuture, current.mode == .current ? slot.endDate : slot.startDate)
        }
      }
      guard let next else {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
        return
      }
      let request = BGAppRefreshTaskRequest(identifier: identifier)
      request.earliestBeginDate = next
      try? BGTaskScheduler.shared.submit(request)
    }
    static func backgroundRefresh() async {
      // Queue the next wake even when protected data is unavailable.
      scheduleRefresh()
      guard !Live.activities.isEmpty else { return }
      _ = try? await update(WickAppGroup.loadSnapshot(), enabled: true)
    }
    static func end() async {
      for activity in Live.activities { await activity.end(nil, dismissalPolicy: .immediate) }
      scheduleRefresh()
    }
    static func update(_ snapshot: WickWidgetSnapshot?, enabled: Bool, manual: Bool = false)
      async throws -> String
    {
      guard enabled, let snapshot else {
        await end()
        return "Off"
      }
      let now = Date()
      let current = WickScheduleResolver.resolve(snapshot: snapshot, at: now)
      guard ActivityAuthorizationInfo().areActivitiesEnabled else {
        return "Allow Live Activities for Next Block in iPhone Settings."
      }
      guard let slot = current.activeSlot else {
        await end()
        return "No upcoming classes in this schedule."
      }
      let day = School.key(slot.startDate)
      let existing = Live.activities.first { $0.attributes.dateString == day }
      // Keep a manually started next-day preview until it expires or the user ends it.
      let nearClass = current.mode == .current ||
        (current.mode == .upcoming && slot.startDate.timeIntervalSince(now) <= 3600)
      guard manual || existing != nil || nearClass else {
        await end()
        return "Open Next Block within an hour of class, or start a preview now."
      }
      let next = current.nextSlot
      let state = WickScheduleAttributes.ContentState(
        mode: current.mode.rawValue, title: slot.name,
        room: slot.room ?? "", block: slot.block ?? "", slotType: slot.type,
        containsLunch: slot.containsLunch,
        startEpoch: slot.startEpoch, endEpoch: slot.endEpoch, startLabel: slot.startLabel,
        endLabel: slot.endLabel,
        transitionLabel: slot.transitionLabel ?? "", nextTitle: next?.name ?? "",
        nextRoom: next?.room ?? "",
        nextBlock: next?.block ?? "", nextTime: next?.startLabel ?? "", subtitle: current.dayLabel,
        theme: snapshot.theme)
      let content = ActivityContent(
        state: state, staleDate: current.mode == .current ? slot.endDate : slot.startDate)
      if let activity = existing {
        if activity.content.state != state { await activity.update(content) }
      } else {
        await end()
        _ = try Live.request(
          attributes: WickScheduleAttributes(dateString: day), content: content, pushType: nil)
      }
      return current.mode == .nextDay
        ? "Previewing \(current.dayLabel) · \(slot.name)" : "Live now · " + slot.name
    }
  #endif
}
