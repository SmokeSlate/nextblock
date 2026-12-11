import Foundation
import ActivityKit
import WidgetKit

private struct LiveActivityPayload: Codable {
    var dateString: String
    var mode: String
    var title: String
    var room: String
    var block: String
    var slotType: String
    var containsLunch: Bool
    var startEpoch: Double
    var endEpoch: Double
    var startLabel: String
    var endLabel: String
    var transitionLabel: String
    var nextTitle: String
    var nextRoom: String
    var nextBlock: String
    var nextTime: String
    var subtitle: String
    var theme: String
}

private final class BridgeStateStore: @unchecked Sendable {
    static let shared = BridgeStateStore()
    private let lock = NSLock()
    private var lastErrorPtr: UnsafeMutablePointer<CChar>?
    private var groupPathPtr: UnsafeMutablePointer<CChar>?

    func setError(_ message: String?) {
        lock.lock()
        defer { lock.unlock() }
        if let existing = lastErrorPtr {
            free(existing)
            lastErrorPtr = nil
        }
        if let message {
            lastErrorPtr = strdup(message)
        }
    }

    func getError() -> UnsafePointer<CChar>? {
        lock.lock()
        defer { lock.unlock() }
        return lastErrorPtr.map { UnsafePointer($0) }
    }

    func getGroupPath() -> UnsafePointer<CChar>? {
        lock.lock()
        defer { lock.unlock() }
        if let existing = groupPathPtr {
            free(existing)
            groupPathPtr = nil
        }
        guard let url = WickAppGroup.containerURL() else {
            return nil
        }
        groupPathPtr = strdup(url.path)
        return groupPathPtr.map { UnsafePointer($0) }
    }
}

@_cdecl("wc_app_group_path")
public func wc_app_group_path() -> UnsafePointer<CChar>? {
    BridgeStateStore.shared.getGroupPath()
}

@_cdecl("wc_widget_reload_all")
public func wc_widget_reload_all() {
    WidgetCenter.shared.reloadAllTimelines()
}

@_cdecl("wc_la_last_error")
public func wc_la_last_error() -> UnsafePointer<CChar>? {
    BridgeStateStore.shared.getError()
}

@_cdecl("wc_la_are_enabled")
public func wc_la_are_enabled() -> Int32 {
    if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled ? 1 : 0
    }
    return 0
}

@_cdecl("wc_la_is_active")
public func wc_la_is_active() -> Int32 {
    if #available(iOS 16.2, *) {
        return Activity<WickScheduleAttributes>.activities.isEmpty ? 0 : 1
    }
    return 0
}

@_cdecl("wc_la_start_or_update")
public func wc_la_start_or_update(_ jsonPtr: UnsafePointer<CChar>?) -> Int32 {
    BridgeStateStore.shared.setError(nil)
    guard #available(iOS 16.2, *) else {
        BridgeStateStore.shared.setError("Live Activities require iOS 16.2 or newer.")
        return 0
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else {
        BridgeStateStore.shared.setError("Live Activities are disabled for WickCentral in iOS Settings.")
        return 0
    }
    guard let jsonPtr else {
        BridgeStateStore.shared.setError("Missing Live Activity payload.")
        return -1
    }
    let jsonString = String(cString: jsonPtr)
    guard let data = jsonString.data(using: .utf8),
          let payload = try? JSONDecoder().decode(LiveActivityPayload.self, from: data) else {
        BridgeStateStore.shared.setError("Could not decode Live Activity payload.")
        return -1
    }

    let state = WickScheduleAttributes.ContentState(
        mode: payload.mode,
        title: payload.title,
        room: payload.room,
        block: payload.block,
        slotType: payload.slotType,
        containsLunch: payload.containsLunch,
        startEpoch: payload.startEpoch,
        endEpoch: payload.endEpoch,
        startLabel: payload.startLabel,
        endLabel: payload.endLabel,
        transitionLabel: payload.transitionLabel,
        nextTitle: payload.nextTitle,
        nextRoom: payload.nextRoom,
        nextBlock: payload.nextBlock,
        nextTime: payload.nextTime,
        subtitle: payload.subtitle,
        theme: payload.theme
    )

    let staleDate: Date
    if payload.mode == "current", payload.endEpoch > Date().timeIntervalSince1970 {
        staleDate = Date(timeIntervalSince1970: payload.endEpoch)
    } else if payload.mode == "upcoming", payload.startEpoch > Date().timeIntervalSince1970 {
        staleDate = Date(timeIntervalSince1970: payload.startEpoch)
    } else {
        staleDate = Date().addingTimeInterval(60 * 60 * 4)
    }

    let content = ActivityContent(state: state, staleDate: staleDate)
    let active = Activity<WickScheduleAttributes>.activities

    if let primary = active.first {
        let extras = Array(active.dropFirst())
        Task {
            await primary.update(content)
            for extra in extras {
                await extra.end(nil, dismissalPolicy: .immediate)
            }
        }
        return 2
    }

    do {
        let attributes = WickScheduleAttributes(dateString: payload.dateString)
        _ = try Activity<WickScheduleAttributes>.request(
            attributes: attributes,
            content: content,
            pushType: nil
        )
        return 1
    } catch {
        BridgeStateStore.shared.setError(error.localizedDescription)
        return -2
    }
}

@_cdecl("wc_la_end_all")
public func wc_la_end_all() -> Int32 {
    BridgeStateStore.shared.setError(nil)
    guard #available(iOS 16.2, *) else {
        return 0
    }
    let active = Activity<WickScheduleAttributes>.activities
    guard !active.isEmpty else { return 0 }
    Task {
        for activity in active {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
    return Int32(active.count)
}
