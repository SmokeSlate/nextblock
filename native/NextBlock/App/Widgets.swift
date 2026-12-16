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
    static let identifier = (Bundle.main.bundleIdentifier ?? "gg.smke.wickcentral.beta") + ".schedule"
    static func scheduleRefresh() {
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
      guard !Live.activities.isEmpty, let snap = WickAppGroup.loadSnapshot() else { return }
      let current = WickScheduleResolver.resolve(snapshot: snap, at: Date())
      guard let slot = current.activeSlot else { return }
      let request = BGAppRefreshTaskRequest(identifier: identifier)
      request.earliestBeginDate = current.mode == .current ? slot.endDate : slot.startDate
      try? BGTaskScheduler.shared.submit(request)
    }
    static func backgroundRefresh() async {
      guard !Live.activities.isEmpty else { return }
      _ = try? await update(WickAppGroup.loadSnapshot(), enabled: true)
      scheduleRefresh()
    }
    static func end() async {
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
      for activity in Live.activities { await activity.end(nil, dismissalPolicy: .immediate) }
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
