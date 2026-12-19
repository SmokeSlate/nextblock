import WidgetKit
import SwiftUI

struct WickScheduleEntry: TimelineEntry {
    let date: Date
    let resolved: WickResolvedSchedule
}

struct WickScheduleProvider: TimelineProvider {
    func placeholder(in context: Context) -> WickScheduleEntry {
        WickScheduleEntry(date: Date(), resolved: Self.previewResolved())
    }

    func getSnapshot(in context: Context, completion: @escaping (WickScheduleEntry) -> Void) {
        let now = Date()
        if context.isPreview {
            completion(WickScheduleEntry(date: now, resolved: Self.previewResolved(now: now)))
            return
        }
        let snapshot = WickAppGroup.loadSnapshot()
        completion(WickScheduleEntry(date: now, resolved: WickScheduleResolver.resolve(snapshot: snapshot, at: now)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WickScheduleEntry>) -> Void) {
        let now = Date()
        let snapshot = WickAppGroup.loadSnapshot()

        var boundaries: Set<TimeInterval> = [now.timeIntervalSince1970]
        if let snapshot {
            let cutoff = now.addingTimeInterval(60 * 60 * 60).timeIntervalSince1970
            for assignment in snapshot.upcomingAssignments
                where assignment.dueEpoch > now.timeIntervalSince1970 && assignment.dueEpoch <= cutoff {
                boundaries.insert(assignment.dueEpoch)
            }
            for day in snapshot.days where day.open {
                let sorted = day.slots.sorted { $0.startEpoch < $1.startEpoch }
                if let first = sorted.first {
                    let pre = first.startEpoch - 15 * 60
                    if pre > now.timeIntervalSince1970 && pre <= cutoff {
                        boundaries.insert(pre)
                    }
                }
                for slot in sorted {
                    if slot.startEpoch > now.timeIntervalSince1970 && slot.startEpoch <= cutoff {
                        boundaries.insert(slot.startEpoch)
                    }
                    if slot.endEpoch > now.timeIntervalSince1970 && slot.endEpoch <= cutoff {
                        boundaries.insert(slot.endEpoch + 1)
                    }
                }
            }
        }

        let sortedTimes = boundaries.sorted().prefix(48)
        let entries = sortedTimes.map { ts -> WickScheduleEntry in
            let date = Date(timeIntervalSince1970: ts)
            return WickScheduleEntry(
                date: date,
                resolved: WickScheduleResolver.resolve(snapshot: snapshot, at: date)
            )
        }

        let refreshAt = now.addingTimeInterval(60 * 30)
        completion(Timeline(entries: entries, policy: .after(refreshAt)))
    }

    static func previewResolved(now: Date = Date()) -> WickResolvedSchedule {
        let start = now.addingTimeInterval(-18 * 60)
        let end = now.addingTimeInterval(32 * 60)
        let nextStart = end.addingTimeInterval(10 * 60)
        let nextEnd = nextStart.addingTimeInterval(50 * 60)
        let current = WickWidgetSlot(
            name: "Hon Biology",
            room: "B-S010",
            block: "G",
            type: "class",
            containsLunch: false,
            transitionLabel: nil,
            startEpoch: start.timeIntervalSince1970,
            endEpoch: end.timeIntervalSince1970,
            startLabel: "10:10 AM",
            endLabel: "11:00 AM"
        )
        let next = WickWidgetSlot(
            name: "English IX",
            room: "B-50",
            block: "A",
            type: "class",
            containsLunch: false,
            transitionLabel: nil,
            startEpoch: nextStart.timeIntervalSince1970,
            endEpoch: nextEnd.timeIntervalSince1970,
            startLabel: "11:10 AM",
            endLabel: "12:00 PM"
        )
        return WickResolvedSchedule(
            mode: .current,
            activeSlot: current,
            nextSlot: next,
            dayLabel: "Day 4",
            reason: nil,
            remainingSlots: [next],
            nextAssignment: nil,
            theme: "Evergreen"
        )
    }
}

struct WickCentralLockScreenWidget: Widget {
    let kind: String = "WickCentralScheduleWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: WickScheduleProvider()) { entry in
            WickWidgetEntryView(entry: entry)
                .widgetURL(URL(string: "nextblock://today"))
        }
        .configurationDisplayName("Next Block Schedule")
        .description("See your current class, countdown, and what is up next on your Lock Screen or Home Screen.")
        #if os(macOS)
        .supportedFamilies([.systemSmall, .systemMedium])
        #else
        .supportedFamilies([
            .accessoryRectangular,
            .accessoryCircular,
            .accessoryInline,
            .systemSmall,
            .systemMedium
        ])
        #endif
    }
}

private struct WickWidgetEntryView: View {
    @Environment(\.widgetFamily) private var family
    let entry: WickScheduleEntry

    var body: some View {
        switch family {
        #if os(iOS)
        case .accessoryRectangular:
            WickAccessoryRectangularView(entry: entry)
                .wickClearWidgetBackground()
        case .accessoryCircular:
            WickAccessoryCircularView(entry: entry)
                .wickClearWidgetBackground()
        case .accessoryInline:
            WickAccessoryInlineView(entry: entry)
                .wickClearWidgetBackground()
        #endif
        case .systemMedium:
            WickHomeMediumView(entry: entry)
                .wickBrandedWidgetBackground(theme: entry.resolved.theme)
        default:
            WickHomeSmallView(entry: entry)
                .wickBrandedWidgetBackground(theme: entry.resolved.theme)
        }
    }
}

#if os(iOS)
private struct WickAccessoryRectangularView: View {
    let entry: WickScheduleEntry

    var body: some View {
        let resolved = entry.resolved
        switch resolved.mode {
        case .current:
            if let slot = resolved.activeSlot {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 4) {
                        slotPrefix(slot)
                        Text(headerMeta(slot: slot, fallback: resolved.dayLabel))
                            .font(.nextBlock(size: 10.5, weight: .semibold))
                            .textCase(.uppercase)
                            .lineLimit(1)
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 4)
                        if let range = safeInterval(slot.startDate, slot.endDate) {
                            Text(timerInterval: range, countsDown: true)
                                .font(.nextBlock(size: 11, weight: .bold))
                                .monospacedDigit()
                                .multilineTextAlignment(.trailing)
                                .widgetAccentable()
                        }
                    }

                    Text(slot.name)
                        .font(.nextBlock(size: 15, weight: .bold))
                        .lineLimit(1)

                    if let range = safeInterval(slot.startDate, slot.endDate) {
                        ProgressView(
                            timerInterval: range,
                            countsDown: false,
                            label: { EmptyView() },
                            currentValueLabel: { EmptyView() }
                        )
                        .progressViewStyle(.linear)
                        .widgetAccentable()
                    }

                    if let next = resolved.nextSlot {
                        Text("Next: \(next.name) · \(next.startLabel)")
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    } else if let transition = slot.transitionLabel, !transition.isEmpty {
                        Text(transition)
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    } else {
                        Text("Ends \(slot.endLabel)")
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }

        case .upcoming:
            if let slot = resolved.activeSlot {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 4) {
                        Image(systemName: "clock.fill")
                            .font(.system(size: 9.5, weight: .semibold))
                            .widgetAccentable()
                        Text("UP NEXT")
                            .font(.nextBlock(size: 10.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 4)
                        if let range = safeInterval(entry.date, slot.startDate) {
                            Text(timerInterval: range, countsDown: true)
                                .font(.nextBlock(size: 11, weight: .bold))
                                .monospacedDigit()
                                .multilineTextAlignment(.trailing)
                                .widgetAccentable()
                        } else {
                            Text(slot.startLabel)
                                .font(.nextBlock(size: 11, weight: .bold))
                        }
                    }

                    Text(slot.name)
                        .font(.nextBlock(size: 15, weight: .bold))
                        .lineLimit(1)

                    Text(detailLine(slot: slot))
                        .font(.nextBlock(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }

        case .nextDay:
            if let slot = resolved.activeSlot {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 4) {
                        Image(systemName: "calendar")
                            .font(.system(size: 9.5, weight: .semibold))
                            .widgetAccentable()
                        Text(resolved.dayLabel)
                            .font(.nextBlock(size: 10.5, weight: .semibold))
                            .textCase(.uppercase)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                        Spacer(minLength: 4)
                        Text(slot.startLabel)
                            .font(.nextBlock(size: 11, weight: .semibold))
                            .widgetAccentable()
                    }

                    Text(slot.name)
                        .font(.nextBlock(size: 15, weight: .bold))
                        .lineLimit(1)

                    if let assignment = resolved.nextAssignment {
                        Text("Due: \(assignment.title)")
                            .font(.nextBlock(size: 11, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    } else {
                        Text(detailLine(slot: slot))
                            .font(.nextBlock(size: 11, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }

        case .empty:
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 10, weight: .semibold))
                        .widgetAccentable()
                    Text("NEXT BLOCK")
                        .font(.nextBlock(size: 10, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                Text("No more classes")
                    .font(.nextBlock(size: 14.5, weight: .bold))
                    .lineLimit(1)
                Text(resolved.nextAssignment.map { "Due: \($0.title)" } ?? (resolved.reason ?? "All done for today"))
                    .font(.nextBlock(size: 11))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func slotPrefix(_ slot: WickWidgetSlot) -> some View {
        if let block = slot.block, !block.isEmpty {
            Text(block)
                .font(.nextBlock(size: 9.5, weight: .heavy, design: .rounded))
                .padding(.horizontal, 4)
                .padding(.vertical, 1)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 3))
                .widgetAccentable()
        } else {
            Image(systemName: WickThemePalette.symbolName(for: slot.type, containsLunch: slot.containsLunch))
                .font(.system(size: 9.5, weight: .semibold))
                .widgetAccentable()
        }
    }

    private func headerMeta(slot: WickWidgetSlot, fallback: String) -> String {
        if let room = WickThemePalette.formattedRoom(slot.room) {
            return room
        }
        if let block = slot.block, !block.isEmpty {
            return "Block \(block)"
        }
        return fallback
    }

    private func detailLine(slot: WickWidgetSlot) -> String {
        if let room = WickThemePalette.formattedRoom(slot.room) {
            return "\(slot.startLabel) · \(room)"
        }
        return "\(slot.startLabel) – \(slot.endLabel)"
    }
}

private struct WickAccessoryCircularView: View {
    let entry: WickScheduleEntry

    var body: some View {
        let resolved = entry.resolved
        switch resolved.mode {
        case .current:
            if let slot = resolved.activeSlot, let range = safeInterval(slot.startDate, slot.endDate) {
                ProgressView(
                    timerInterval: range,
                    countsDown: false,
                    label: { EmptyView() },
                    currentValueLabel: {
                        VStack(spacing: 0) {
                            circularCenterGlyph(slot: slot)
                        }
                    }
                )
                .progressViewStyle(.circular)
                .widgetAccentable()
            } else {
                doneCircle
            }

        case .upcoming, .nextDay:
            if let slot = resolved.activeSlot {
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: 1) {
                        circularCenterGlyph(slot: slot)
                        Text(shortClock(slot.startLabel))
                            .font(.nextBlock(size: 9.5, weight: .semibold))
                            .monospacedDigit()
                            .lineLimit(1)
                            .foregroundStyle(.secondary)
                    }
                }
            } else {
                doneCircle
            }

        case .empty:
            doneCircle
        }
    }

    @ViewBuilder
    private func circularCenterGlyph(slot: WickWidgetSlot) -> some View {
        if let block = slot.block, !block.isEmpty {
            Text(block)
                .font(.nextBlock(size: 19, weight: .bold, design: .rounded))
                .widgetAccentable()
        } else {
            Image(systemName: WickThemePalette.symbolName(for: slot.type, containsLunch: slot.containsLunch))
                .font(.system(size: 16, weight: .semibold))
                .widgetAccentable()
        }
    }

    private var doneCircle: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 2) {
                Image(systemName: "checkmark")
                    .font(.system(size: 15, weight: .bold))
                    .widgetAccentable()
                Text("Done")
                    .font(.nextBlock(size: 9, weight: .semibold))
                    .foregroundStyle(.secondary)
            }
        }
    }

    private func shortClock(_ label: String) -> String {
        label.replacingOccurrences(of: " AM", with: "").replacingOccurrences(of: " PM", with: "")
    }
}

private struct WickAccessoryInlineView: View {
    let entry: WickScheduleEntry

    var body: some View {
        let resolved = entry.resolved
        switch resolved.mode {
        case .current:
            if let slot = resolved.activeSlot {
                HStack(spacing: 4) {
                    Image(systemName: WickThemePalette.symbolName(for: slot.type, containsLunch: slot.containsLunch))
                    if let range = safeInterval(slot.startDate, slot.endDate) {
                        Text("\(slot.name) · \(Text(timerInterval: range, countsDown: true))")
                    } else {
                        Text("\(slot.name) till \(slot.endLabel)")
                    }
                }
            } else {
                Text("Next Block")
            }

        case .upcoming:
            if let slot = resolved.activeSlot {
                HStack(spacing: 4) {
                    Image(systemName: "clock")
                    Text("\(slot.name) \(slot.startLabel)")
                }
            } else {
                Text("Next Block")
            }

        case .nextDay:
            if let slot = resolved.activeSlot {
                HStack(spacing: 4) {
                    Image(systemName: "calendar")
                    Text("\(resolved.dayLabel): \(slot.name) \(slot.startLabel)")
                }
            } else {
                Text("No classes")
            }

        case .empty:
            HStack(spacing: 4) {
                Image(systemName: "checkmark.circle")
                Text("No more classes")
            }
        }
    }
}

#endif
private struct WickHomeSmallView: View {
    let entry: WickScheduleEntry

    var body: some View {
        let resolved = entry.resolved
        let palette = WickThemePalette.forName(resolved.theme)

        VStack(alignment: .leading, spacing: 6) {
            HStack {
                if let slot = resolved.activeSlot {
                    blockPill(slot: slot, palette: palette)
                } else {
                    Image(systemName: "calendar")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(palette.accent)
                }
                Spacer()
                Text(resolved.mode == .current ? "NOW" : resolved.mode == .upcoming ? "UP NEXT" : resolved.dayLabel.uppercased())
                    .font(.nextBlock(size: 10, weight: .bold))
                    .tracking(0.8)
                    .foregroundStyle(palette.accent)
                    .lineLimit(1)
            }

            Spacer(minLength: 2)

            if let slot = resolved.activeSlot {
                Text(slot.name)
                    .font(.nextBlock(size: 17, weight: .bold, design: .serif))
                    .foregroundStyle(palette.textPrimary)
                    .lineLimit(2)

                if let room = WickThemePalette.formattedRoom(slot.room) {
                    Text(room)
                        .font(.nextBlock(size: 12, weight: .medium))
                        .foregroundStyle(palette.textMuted)
                        .lineLimit(1)
                }

                if resolved.mode == .current, let range = safeInterval(slot.startDate, slot.endDate) {
                    ProgressView(
                        timerInterval: range,
                        countsDown: false,
                        label: { EmptyView() },
                        currentValueLabel: { EmptyView() }
                    )
                    .tint(palette.accent)

                    HStack {
                        Text(timerInterval: range, countsDown: true)
                            .font(.nextBlock(size: 11.5, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(palette.accent)
                        Spacer()
                        Text(slot.endLabel)
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                    }
                } else {
                    Text("\(slot.startLabel) – \(slot.endLabel)")
                        .font(.nextBlock(size: 11.5, weight: .semibold))
                        .foregroundStyle(palette.accent)
                        .lineLimit(1)
                }
            } else {
                Text("No more classes")
                    .font(.nextBlock(size: 16, weight: .bold, design: .serif))
                    .foregroundStyle(palette.textPrimary)
                Text(resolved.reason ?? "All done for today")
                    .font(.nextBlock(size: 12))
                    .foregroundStyle(palette.textMuted)
                    .lineLimit(2)
            }
        }
        .padding(2)
    }

    @ViewBuilder
    private func blockPill(slot: WickWidgetSlot, palette: WickThemePalette) -> some View {
        ZStack {
            RoundedRectangle(cornerRadius: 8)
                .fill(palette.badgeBg)
                .frame(width: 28, height: 28)
            if let block = slot.block, !block.isEmpty {
                Text(block)
                    .font(.nextBlock(size: 14, weight: .bold, design: .rounded))
                    .foregroundStyle(palette.accent)
            } else {
                Image(systemName: WickThemePalette.symbolName(for: slot.type, containsLunch: slot.containsLunch))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(palette.accent)
            }
        }
    }
}

private struct WickHomeMediumView: View {
    let entry: WickScheduleEntry

    var body: some View {
        let resolved = entry.resolved
        let palette = WickThemePalette.forName(resolved.theme)

        HStack(spacing: 14) {
            WickHomeSmallView(entry: entry)
                .frame(maxWidth: .infinity, alignment: .leading)

            Rectangle()
                .fill(palette.textMuted.opacity(0.22))
                .frame(width: 1)
                .padding(.vertical, 4)

            VStack(alignment: .leading, spacing: 7) {
                Text(resolved.mode == .current ? "LATER TODAY" : "SCHEDULE")
                    .font(.nextBlock(size: 9.5, weight: .bold))
                    .tracking(1.0)
                    .foregroundStyle(palette.textMuted)

                let upcoming = resolved.mode == .current
                    ? Array(resolved.remainingSlots.prefix(3))
                    : Array(resolved.remainingSlots.dropFirst().prefix(3))

                if upcoming.isEmpty {
                    if let assignment = resolved.nextAssignment {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("COMING UP")
                                .font(.nextBlock(size: 9, weight: .bold))
                                .foregroundStyle(palette.accent)
                            Text(assignment.title)
                                .font(.nextBlock(size: 12.5, weight: .semibold))
                                .foregroundStyle(palette.textPrimary)
                                .lineLimit(2)
                            Text(assignment.dueLabel)
                                .font(.nextBlock(size: 11))
                                .foregroundStyle(palette.textMuted)
                                .lineLimit(1)
                        }
                    } else {
                        Text("Schedule clear")
                            .font(.nextBlock(size: 12.5, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                    }
                } else {
                    ForEach(Array(upcoming.enumerated()), id: \.offset) { _, slot in
                        HStack(spacing: 6) {
                            Text(slot.block ?? "•")
                                .font(.nextBlock(size: 10.5, weight: .bold, design: .rounded))
                                .foregroundStyle(palette.accent)
                                .frame(width: 16, alignment: .center)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(slot.name)
                                    .font(.nextBlock(size: 12, weight: .semibold))
                                    .foregroundStyle(palette.textPrimary)
                                    .lineLimit(1)
                                Text(slot.startLabel)
                                    .font(.nextBlock(size: 10))
                                    .foregroundStyle(palette.textMuted)
                                    .lineLimit(1)
                            }
                        }
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(2)
    }
}

private func safeInterval(_ start: Date, _ end: Date) -> ClosedRange<Date>? {
    guard end.timeIntervalSince1970 > start.timeIntervalSince1970 else { return nil }
    return start...end
}

private extension View {
    @ViewBuilder
    func wickClearWidgetBackground() -> some View {
        if #available(iOS 17.0, *) {
            self.containerBackground(.clear, for: .widget)
        } else {
            self
        }
    }

    @ViewBuilder
    func wickBrandedWidgetBackground(theme: String) -> some View {
        let palette = WickThemePalette.forName(theme)
        if #available(iOS 17.0, *) {
            self.containerBackground(for: .widget) {
                LinearGradient(
                    colors: [palette.cardBg, palette.bannerBg],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            }
        } else {
            self.background(palette.bannerBg)
        }
    }
}
