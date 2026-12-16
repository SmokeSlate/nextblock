#if os(iOS)
import ActivityKit
import WidgetKit
import SwiftUI

@available(iOS 16.2, *)
struct WickCentralLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WickScheduleAttributes.self) { context in
            WickLiveActivityBannerView(state: context.state)
                .activityBackgroundTint(WickThemePalette.forName(context.state.theme).bannerBg.opacity(0.92))
                .activitySystemActionForegroundColor(WickThemePalette.forName(context.state.theme).accent)
                .widgetURL(URL(string: "nextblock://today"))
        } dynamicIsland: { context in
            let state = context.state
            let palette = WickThemePalette.forName(state.theme)
            let now = Date()
            let start = Date(timeIntervalSince1970: state.startEpoch)
            let end = Date(timeIntervalSince1970: state.endEpoch)

            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 8) {
                        blockBadge(state: state, palette: palette, size: 34)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(statusEyebrow(state))
                                .font(.nextBlock(size: 10, weight: .bold))
                                .tracking(0.8)
                                .foregroundStyle(palette.accent)
                                .lineLimit(1)
                            Text(state.title)
                                .font(.nextBlock(size: 15, weight: .bold, design: .serif))
                                .foregroundStyle(palette.textPrimary)
                                .lineLimit(1)
                        }
                    }
                    .padding(.leading, 2)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 2) {
                        countdownLabel(state: state, now: now, start: start, end: end, palette: palette, fontSize: 15)
                        Text("\(shortClock(state.startLabel))–\(shortClock(state.endLabel))")
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                            .lineLimit(1)
                    }
                    .padding(.trailing, 2)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 7) {
                        if state.mode == "current", let range = safeLiveInterval(start, end) {
                            ProgressView(
                                timerInterval: range,
                                countsDown: false,
                                label: { EmptyView() },
                                currentValueLabel: { EmptyView() }
                            )
                            .tint(palette.accent)
                        }

                        HStack(spacing: 6) {
                            if let room = WickThemePalette.formattedRoom(state.room) {
                                Label(room, systemImage: "mappin.and.ellipse")
                                    .font(.nextBlock(size: 11, weight: .medium))
                                    .foregroundStyle(palette.textMuted)
                                    .lineLimit(1)
                            }
                            if !state.transitionLabel.isEmpty {
                                Text("· \(state.transitionLabel)")
                                    .font(.nextBlock(size: 11, weight: .semibold))
                                    .foregroundStyle(palette.accent)
                                    .lineLimit(1)
                            }
                            Spacer(minLength: 4)
                            if !state.nextTitle.isEmpty {
                                Text("Next: \(state.nextTitle) \(shortClock(state.nextTime))")
                                    .font(.nextBlock(size: 11, weight: .semibold))
                                    .foregroundStyle(palette.textPrimary.opacity(0.9))
                                    .lineLimit(1)
                            }
                        }
                    }
                    .padding(.top, 2)
                }
            } compactLeading: {
                HStack(spacing: 4) {
                    if !state.block.isEmpty {
                        Text(state.block)
                            .font(.nextBlock(size: 12, weight: .heavy, design: .rounded))
                            .foregroundStyle(palette.bannerBg)
                            .frame(width: 20, height: 20)
                            .background(palette.accent, in: Circle())
                    } else {
                        Image(systemName: WickThemePalette.symbolName(for: state.slotType, containsLunch: state.containsLunch))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(palette.accent)
                    }
                }
            } compactTrailing: {
                compactCountdown(state: state, now: now, start: start, end: end, palette: palette)
            } minimal: {
                if !state.block.isEmpty {
                    Text(state.block)
                        .font(.nextBlock(size: 13, weight: .heavy, design: .rounded))
                        .foregroundStyle(palette.accent)
                } else {
                    Image(systemName: WickThemePalette.symbolName(for: state.slotType, containsLunch: state.containsLunch))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(palette.accent)
                }
            }
            .keylineTint(palette.accent)
            .widgetURL(URL(string: "nextblock://today"))
        }
    }

    @ViewBuilder
    private func blockBadge(state: WickScheduleAttributes.ContentState, palette: WickThemePalette, size: CGFloat) -> some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28)
                .fill(palette.badgeBg)
                .frame(width: size, height: size)
            if !state.block.isEmpty {
                Text(state.block)
                    .font(.nextBlock(size: size * 0.48, weight: .bold, design: .rounded))
                    .foregroundStyle(palette.accent)
            } else {
                Image(systemName: WickThemePalette.symbolName(for: state.slotType, containsLunch: state.containsLunch))
                    .font(.system(size: size * 0.44, weight: .semibold))
                    .foregroundStyle(palette.accent)
            }
        }
    }

    @ViewBuilder
    private func countdownLabel(
        state: WickScheduleAttributes.ContentState,
        now: Date,
        start: Date,
        end: Date,
        palette: WickThemePalette,
        fontSize: CGFloat
    ) -> some View {
        if state.mode == "current", let range = safeLiveInterval(start, end) {
            Text(timerInterval: range, countsDown: true)
                .font(.nextBlock(size: fontSize, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
                .multilineTextAlignment(.trailing)
        } else if state.mode == "upcoming", let range = safeLiveInterval(now, start) {
            Text(timerInterval: range, countsDown: true)
                .font(.nextBlock(size: fontSize, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
                .multilineTextAlignment(.trailing)
        } else {
            Text(state.startLabel.isEmpty ? "Done" : state.startLabel)
                .font(.nextBlock(size: fontSize - 1, weight: .bold))
                .foregroundStyle(palette.accent)
                .lineLimit(1)
        }
    }

    @ViewBuilder
    private func compactCountdown(
        state: WickScheduleAttributes.ContentState,
        now: Date,
        start: Date,
        end: Date,
        palette: WickThemePalette
    ) -> some View {
        if state.mode == "current", let range = safeLiveInterval(start, end) {
            Text(timerInterval: range, countsDown: true)
                .font(.nextBlock(size: 12, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 46)
        } else if state.mode == "upcoming", let range = safeLiveInterval(now, start) {
            Text(timerInterval: range, countsDown: true)
                .font(.nextBlock(size: 12, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 46)
        } else {
            Text(shortClock(state.startLabel))
                .font(.nextBlock(size: 11.5, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
                .lineLimit(1)
        }
    }

    private func statusEyebrow(_ state: WickScheduleAttributes.ContentState) -> String {
        switch state.mode {
        case "current":
            return state.subtitle.isEmpty ? "IN CLASS" : "IN CLASS · \(state.subtitle.uppercased())"
        case "upcoming":
            return "UP NEXT"
        case "nextDay":
            return state.subtitle.isEmpty ? "NEXT DAY" : state.subtitle.uppercased()
        default:
            return "NEXT BLOCK"
        }
    }

    private func shortClock(_ label: String) -> String {
        label.replacingOccurrences(of: " AM", with: "").replacingOccurrences(of: " PM", with: "")
    }
}

@available(iOS 16.2, *)
private struct WickLiveActivityBannerView: View {
    let state: WickScheduleAttributes.ContentState

    var body: some View {
        let palette = WickThemePalette.forName(state.theme)
        let now = Date()
        let start = Date(timeIntervalSince1970: state.startEpoch)
        let end = Date(timeIntervalSince1970: state.endEpoch)

        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 11) {
                ZStack {
                    RoundedRectangle(cornerRadius: 11)
                        .fill(palette.badgeBg)
                        .frame(width: 38, height: 38)
                    if !state.block.isEmpty {
                        Text(state.block)
                            .font(.nextBlock(size: 18, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.accent)
                    } else {
                        Image(systemName: WickThemePalette.symbolName(for: state.slotType, containsLunch: state.containsLunch))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(palette.accent)
                    }
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(bannerEyebrow(state))
                        .font(.nextBlock(size: 10.5, weight: .bold))
                        .tracking(1.0)
                        .foregroundStyle(palette.accent)
                        .lineLimit(1)
                    Text(state.title)
                        .font(.nextBlock(size: 18, weight: .bold, design: .serif))
                        .foregroundStyle(palette.textPrimary)
                        .lineLimit(1)
                }

                Spacer(minLength: 6)

                VStack(alignment: .trailing, spacing: 2) {
                    if state.mode == "current", let range = safeLiveInterval(start, end) {
                        Text(timerInterval: range, countsDown: true)
                            .font(.nextBlock(size: 16, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(palette.accent)
                            .multilineTextAlignment(.trailing)
                        Text("left")
                            .font(.nextBlock(size: 10, weight: .semibold))
                            .foregroundStyle(palette.textMuted)
                    } else if state.mode == "upcoming", let range = safeLiveInterval(now, start) {
                        Text(timerInterval: range, countsDown: true)
                            .font(.nextBlock(size: 16, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(palette.accent)
                            .multilineTextAlignment(.trailing)
                        Text("until start")
                            .font(.nextBlock(size: 10, weight: .semibold))
                            .foregroundStyle(palette.textMuted)
                    } else {
                        Text(state.startLabel.isEmpty ? "Done" : state.startLabel)
                            .font(.nextBlock(size: 15, weight: .bold))
                            .foregroundStyle(palette.accent)
                        if !state.subtitle.isEmpty {
                            Text(state.subtitle)
                                .font(.nextBlock(size: 10, weight: .semibold))
                                .foregroundStyle(palette.textMuted)
                        }
                    }
                }
            }

            if state.mode == "current", let range = safeLiveInterval(start, end) {
                VStack(spacing: 4) {
                    ProgressView(
                        timerInterval: range,
                        countsDown: false,
                        label: { EmptyView() },
                        currentValueLabel: { EmptyView() }
                    )
                    .tint(palette.accent)

                    HStack {
                        Text(state.startLabel)
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                        Spacer()
                        if !state.transitionLabel.isEmpty {
                            Text(state.transitionLabel)
                                .font(.nextBlock(size: 10.5, weight: .semibold))
                                .foregroundStyle(palette.accent)
                            Spacer()
                        }
                        Text(state.endLabel)
                            .font(.nextBlock(size: 10.5, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                    }
                }
            }

            Rectangle()
                .fill(palette.textMuted.opacity(0.22))
                .frame(height: 0.75)

            HStack(spacing: 6) {
                if !state.nextTitle.isEmpty {
                    Text("UP NEXT")
                        .font(.nextBlock(size: 9.5, weight: .bold))
                        .tracking(0.9)
                        .foregroundStyle(palette.textMuted)
                    Text(state.nextTitle)
                        .font(.nextBlock(size: 12.5, weight: .semibold))
                        .foregroundStyle(palette.textPrimary)
                        .lineLimit(1)
                    if let nextRoom = WickThemePalette.formattedRoom(state.nextRoom) {
                        Text("· \(nextRoom)")
                            .font(.nextBlock(size: 12, weight: .medium))
                            .foregroundStyle(palette.textMuted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    Text(state.nextTime)
                        .font(.nextBlock(size: 12, weight: .semibold))
                        .foregroundStyle(palette.accent)
                        .lineLimit(1)
                } else {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 11.5))
                        .foregroundStyle(palette.accent)
                    Text(state.mode == "current" ? "Last period of the day" : "Schedule synced with Next Block")
                        .font(.nextBlock(size: 12, weight: .medium))
                        .foregroundStyle(palette.textMuted)
                        .lineLimit(1)
                    Spacer()
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
    }

    private func bannerEyebrow(_ state: WickScheduleAttributes.ContentState) -> String {
        let room = WickThemePalette.formattedRoom(state.room)
        switch state.mode {
        case "current":
            if let room { return "IN CLASS · \(room.uppercased())" }
            return state.subtitle.isEmpty ? "IN CLASS" : "IN CLASS · \(state.subtitle.uppercased())"
        case "upcoming":
            if let room { return "UP NEXT · \(room.uppercased())" }
            return "UP NEXT · \(state.startLabel)"
        case "nextDay":
            if let room { return "\(state.subtitle.uppercased()) · \(room.uppercased())" }
            return state.subtitle.isEmpty ? "NEXT SCHOOL DAY" : state.subtitle.uppercased()
        default:
            return "NEXT BLOCK"
        }
    }
}

private func safeLiveInterval(_ start: Date, _ end: Date) -> ClosedRange<Date>? {
    guard end.timeIntervalSince1970 > start.timeIntervalSince1970 else { return nil }
    return start...end
}

#endif
