import Foundation
import ActivityKit
import SwiftUI

public enum WickAppGroup {
    public static let fallbackIdentifier = "group.gg.smke.wickcentral"

    public static func resolvedIdentifier() -> String {
        let bundleId = Bundle.main.bundleIdentifier ?? "gg.smke.wickcentral"
        let hostId: String
        if bundleId.hasSuffix(".widget") {
            hostId = String(bundleId.dropLast(".widget".count))
        } else {
            hostId = bundleId
        }
        let dynamicId = "group.\(hostId)"
        if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: dynamicId) != nil {
            return dynamicId
        }
        if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: fallbackIdentifier) != nil {
            return fallbackIdentifier
        }
        return dynamicId
    }

    public static func containerURL() -> URL? {
        let primary = resolvedIdentifier()
        if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: primary) {
            return url
        }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: fallbackIdentifier)
    }

    public static func snapshotURL() -> URL? {
        containerURL()?.appendingPathComponent("widget-snapshot.json")
    }

    public static func loadSnapshot() -> WickWidgetSnapshot? {
        guard let url = snapshotURL(),
              let data = try? Data(contentsOf: url) else {
            return nil
        }
        return try? JSONDecoder().decode(WickWidgetSnapshot.self, from: data)
    }
}

@available(iOS 16.2, *)
public struct WickScheduleAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var mode: String
        public var title: String
        public var room: String
        public var block: String
        public var slotType: String
        public var containsLunch: Bool
        public var startEpoch: Double
        public var endEpoch: Double
        public var startLabel: String
        public var endLabel: String
        public var transitionLabel: String
        public var nextTitle: String
        public var nextRoom: String
        public var nextBlock: String
        public var nextTime: String
        public var subtitle: String
        public var theme: String

        public init(
            mode: String,
            title: String,
            room: String,
            block: String,
            slotType: String,
            containsLunch: Bool,
            startEpoch: Double,
            endEpoch: Double,
            startLabel: String,
            endLabel: String,
            transitionLabel: String,
            nextTitle: String,
            nextRoom: String,
            nextBlock: String,
            nextTime: String,
            subtitle: String,
            theme: String
        ) {
            self.mode = mode
            self.title = title
            self.room = room
            self.block = block
            self.slotType = slotType
            self.containsLunch = containsLunch
            self.startEpoch = startEpoch
            self.endEpoch = endEpoch
            self.startLabel = startLabel
            self.endLabel = endLabel
            self.transitionLabel = transitionLabel
            self.nextTitle = nextTitle
            self.nextRoom = nextRoom
            self.nextBlock = nextBlock
            self.nextTime = nextTime
            self.subtitle = subtitle
            self.theme = theme
        }
    }

    public var dateString: String

    public init(dateString: String) {
        self.dateString = dateString
    }
}

public struct WickWidgetSnapshot: Codable, Hashable {
    public var generatedAt: Double
    public var theme: String
    public var days: [WickWidgetDay]
    public var upcomingAssignments: [WickWidgetAssignment]

    public init(
        generatedAt: Double,
        theme: String,
        days: [WickWidgetDay],
        upcomingAssignments: [WickWidgetAssignment]
    ) {
        self.generatedAt = generatedAt
        self.theme = theme
        self.days = days
        self.upcomingAssignments = upcomingAssignments
    }
}

public struct WickWidgetDay: Codable, Hashable {
    public var date: String
    public var open: Bool
    public var reason: String?
    public var rotationIndex: Int?
    public var slots: [WickWidgetSlot]

    public init(
        date: String,
        open: Bool,
        reason: String?,
        rotationIndex: Int?,
        slots: [WickWidgetSlot]
    ) {
        self.date = date
        self.open = open
        self.reason = reason
        self.rotationIndex = rotationIndex
        self.slots = slots
    }
}

public struct WickWidgetSlot: Codable, Hashable {
    public var name: String
    public var room: String?
    public var block: String?
    public var type: String
    public var containsLunch: Bool
    public var transitionLabel: String?
    public var startEpoch: Double
    public var endEpoch: Double
    public var startLabel: String
    public var endLabel: String

    public init(
        name: String,
        room: String?,
        block: String?,
        type: String,
        containsLunch: Bool,
        transitionLabel: String?,
        startEpoch: Double,
        endEpoch: Double,
        startLabel: String,
        endLabel: String
    ) {
        self.name = name
        self.room = room
        self.block = block
        self.type = type
        self.containsLunch = containsLunch
        self.transitionLabel = transitionLabel
        self.startEpoch = startEpoch
        self.endEpoch = endEpoch
        self.startLabel = startLabel
        self.endLabel = endLabel
    }

    public var startDate: Date { Date(timeIntervalSince1970: startEpoch) }
    public var endDate: Date { Date(timeIntervalSince1970: endEpoch) }
}

public struct WickWidgetAssignment: Codable, Hashable {
    public var title: String
    public var courseName: String
    public var dueLabel: String
    public var dueEpoch: Double

    public init(title: String, courseName: String, dueLabel: String, dueEpoch: Double) {
        self.title = title
        self.courseName = courseName
        self.dueLabel = dueLabel
        self.dueEpoch = dueEpoch
    }
}

public struct WickResolvedSchedule: Hashable {
    public enum Mode: String, Hashable {
        case current
        case upcoming
        case nextDay
        case empty
    }

    public var mode: Mode
    public var activeSlot: WickWidgetSlot?
    public var nextSlot: WickWidgetSlot?
    public var dayLabel: String
    public var reason: String?
    public var remainingSlots: [WickWidgetSlot]
    public var nextAssignment: WickWidgetAssignment?
    public var theme: String

    public init(
        mode: Mode,
        activeSlot: WickWidgetSlot?,
        nextSlot: WickWidgetSlot?,
        dayLabel: String,
        reason: String?,
        remainingSlots: [WickWidgetSlot],
        nextAssignment: WickWidgetAssignment?,
        theme: String
    ) {
        self.mode = mode
        self.activeSlot = activeSlot
        self.nextSlot = nextSlot
        self.dayLabel = dayLabel
        self.reason = reason
        self.remainingSlots = remainingSlots
        self.nextAssignment = nextAssignment
        self.theme = theme
    }
}

public enum WickScheduleResolver {
    private static let schoolTimeZone = TimeZone(identifier: "America/New_York") ?? .current

    public static func dateKey(for date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = schoolTimeZone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    public static func shortDayName(from dateKey: String) -> String {
        let parser = DateFormatter()
        parser.calendar = Calendar(identifier: .gregorian)
        parser.locale = Locale(identifier: "en_US_POSIX")
        parser.timeZone = schoolTimeZone
        parser.dateFormat = "yyyy-MM-dd"
        guard let date = parser.date(from: dateKey) else { return dateKey }
        let out = DateFormatter()
        out.calendar = Calendar(identifier: .gregorian)
        out.locale = Locale(identifier: "en_US_POSIX")
        out.timeZone = schoolTimeZone
        out.dateFormat = "EEE"
        return out.string(from: date)
    }

    public static func resolve(snapshot: WickWidgetSnapshot?, at now: Date) -> WickResolvedSchedule {
        guard let snapshot else {
            return WickResolvedSchedule(
                mode: .empty,
                activeSlot: nil,
                nextSlot: nil,
                dayLabel: "WickCentral",
                reason: "Open WickCentral to sync",
                remainingSlots: [],
                nextAssignment: nil,
                theme: "Evergreen"
            )
        }

        let todayKey = dateKey(for: now)
        let nowEpoch = now.timeIntervalSince1970
        let nextAssignment = snapshot.upcomingAssignments.first { $0.dueEpoch > nowEpoch } ?? snapshot.upcomingAssignments.first

        if let today = snapshot.days.first(where: { $0.date == todayKey }), today.open, !today.slots.isEmpty {
            let sorted = today.slots.sorted { $0.startEpoch < $1.startEpoch }
            let dayText = today.rotationIndex.map { "Day \($0)" } ?? "School day"

            if let currentIdx = sorted.firstIndex(where: { $0.startEpoch <= nowEpoch && nowEpoch < $0.endEpoch }) {
                let current = sorted[currentIdx]
                let next = (currentIdx + 1 < sorted.count) ? sorted[currentIdx + 1] : nil
                let remaining = Array(sorted[(currentIdx + 1)...])
                return WickResolvedSchedule(
                    mode: .current,
                    activeSlot: current,
                    nextSlot: next,
                    dayLabel: dayText,
                    reason: today.reason,
                    remainingSlots: remaining,
                    nextAssignment: nextAssignment,
                    theme: snapshot.theme
                )
            }

            if let upcomingIdx = sorted.firstIndex(where: { $0.startEpoch > nowEpoch }) {
                let upcoming = sorted[upcomingIdx]
                let after = (upcomingIdx + 1 < sorted.count) ? sorted[upcomingIdx + 1] : nil
                let remaining = Array(sorted[upcomingIdx...])
                return WickResolvedSchedule(
                    mode: .upcoming,
                    activeSlot: upcoming,
                    nextSlot: after,
                    dayLabel: dayText,
                    reason: today.reason,
                    remainingSlots: remaining,
                    nextAssignment: nextAssignment,
                    theme: snapshot.theme
                )
            }
        }

        if let nextDay = snapshot.days
            .filter({ $0.date > todayKey && $0.open && !$0.slots.isEmpty })
            .sorted(by: { $0.date < $1.date })
            .first {
            let sorted = nextDay.slots.sorted { $0.startEpoch < $1.startEpoch }
            let shortDay = shortDayName(from: nextDay.date)
            let dayText = nextDay.rotationIndex.map { "\(shortDay) · Day \($0)" } ?? shortDay
            let first = sorted.first
            let second = sorted.count > 1 ? sorted[1] : nil
            return WickResolvedSchedule(
                mode: .nextDay,
                activeSlot: first,
                nextSlot: second,
                dayLabel: dayText,
                reason: nil,
                remainingSlots: sorted,
                nextAssignment: nextAssignment,
                theme: snapshot.theme
            )
        }

        let todayReason = snapshot.days.first(where: { $0.date == todayKey })?.reason
        return WickResolvedSchedule(
            mode: .empty,
            activeSlot: nil,
            nextSlot: nil,
            dayLabel: "All done",
            reason: todayReason ?? "No upcoming classes",
            remainingSlots: [],
            nextAssignment: nextAssignment,
            theme: snapshot.theme
        )
    }
}

public struct WickThemePalette {
    public let bannerBg: Color
    public let cardBg: Color
    public let badgeBg: Color
    public let accent: Color
    public let textPrimary: Color
    public let textMuted: Color

    public static func forName(_ name: String) -> WickThemePalette {
        switch name {
        case "RoseSage":
            return WickThemePalette(
                bannerBg: Color(red: 0.086, green: 0.188, blue: 0.169),
                cardBg: Color(red: 0.125, green: 0.231, blue: 0.208),
                badgeBg: Color(red: 0.235, green: 0.333, blue: 0.298),
                accent: Color(red: 0.831, green: 0.686, blue: 0.725),
                textPrimary: Color(red: 0.969, green: 0.945, blue: 0.953),
                textMuted: Color(red: 0.72, green: 0.74, blue: 0.69)
            )
        case "DuskGold":
            return WickThemePalette(
                bannerBg: Color(red: 0.145, green: 0.149, blue: 0.212),
                cardBg: Color(red: 0.196, green: 0.200, blue: 0.278),
                badgeBg: Color(red: 0.286, green: 0.278, blue: 0.353),
                accent: Color(red: 0.953, green: 0.871, blue: 0.541),
                textPrimary: Color(red: 0.976, green: 0.973, blue: 0.973),
                textMuted: Color(red: 0.804, green: 0.816, blue: 0.882)
            )
        default:
            return WickThemePalette(
                bannerBg: Color(red: 0.114, green: 0.235, blue: 0.200),
                cardBg: Color(red: 0.145, green: 0.294, blue: 0.259),
                badgeBg: Color(red: 0.196, green: 0.357, blue: 0.306),
                accent: Color(red: 0.616, green: 0.851, blue: 0.706),
                textPrimary: Color(red: 0.973, green: 0.965, blue: 0.929),
                textMuted: Color(red: 0.765, green: 0.855, blue: 0.804)
            )
        }
    }

    public static func symbolName(for slotType: String, containsLunch: Bool = false) -> String {
        if slotType == "lunch" || containsLunch { return "fork.knife" }
        switch slotType {
        case "advisory": return "person.2.fill"
        case "assembly": return "megaphone.fill"
        case "free": return "sparkles"
        case "class": return "book.closed.fill"
        default: return "clock.fill"
        }
    }

    public static func formattedRoom(_ room: String?) -> String? {
        guard let raw = room?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return nil
        }
        let lower = raw.lowercased()
        if lower.hasPrefix("room ") || lower.hasPrefix("lab") || lower.hasPrefix("gym") || lower.hasPrefix("auditorium") {
            return raw
        }
        return "Room \(raw)"
    }
}
