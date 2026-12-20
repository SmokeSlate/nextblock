import Foundation

enum DayGesture: Hashable {
  case previous, next, today

  static func swipe(_ translation: CGSize) -> Self? {
    let distance = abs(translation.width)
    guard distance >= 40, distance > 1.5 * abs(translation.height) else { return nil }
    return translation.width < 0 ? .previous : .next
  }

  func destination(from date: Date, today: Date) -> Date {
    switch self {
    case .previous: School.add(date, -1)
    case .next: School.add(date, 1)
    case .today: today
    }
  }
}

#if os(iOS)
  import SwiftUI

  extension View {
    func dayGestures(enabled: Bool = true, perform: @escaping (DayGesture) -> Void) -> some View {
      self
        .simultaneousGesture(
          DragGesture(minimumDistance: 25).onEnded { value in
            if let gesture = DayGesture.swipe(value.translation) { perform(gesture) }
          }, isEnabled: enabled
        )
        .simultaneousGesture(
          TapGesture(count: 3).onEnded { perform(.today) }, isEnabled: enabled
        )
    }
  }

  struct DayTour: View {
    @Environment(Store.self) private var store
    @Environment(\.colorScheme) private var scheme
    @Environment(\.reduceAppMotion) private var reduce
    @State private var preview: Date?
    @State private var tried: Set<DayGesture> = []

    var body: some View {
      Section("Try changing days") {
        VStack(spacing: 12) {
          Text("Use these gestures on Today and Lunch. Practice on the date below or tap a tip to see what it does.")
            .font(.nextBlock(.subheadline)).foregroundStyle(.secondary)
          VStack(spacing: 4) {
            Text(School.format(preview ?? store.now, "EEEE, MMM d"))
              .font(store.look.heading(26)).contentTransition(.numericText())
            Text(School.key(preview ?? store.now) == School.key(store.now) ? "Today" : "Practice")
              .font(.nextBlock(.footnote))
          }
          .frame(maxWidth: .infinity, minHeight: 92)
          .tile(store.look.shade(14, scheme))
          .foregroundStyle(store.look.shade(14, scheme).contrast)
          .contentShape(Rectangle())
          .dayGestures(perform: practice)
          tip(.previous, "arrow.left", "Swipe left for the previous day")
          tip(.next, "arrow.right", "Swipe right for the next day")
          tip(.today, "hand.tap", "Tap three times for today")
        }.padding(.vertical, 6)
      }
    }

    private func practice(_ gesture: DayGesture) {
      withAnimation(reduce ? nil : .smooth(duration: 0.23)) {
        preview = gesture.destination(from: preview ?? store.now, today: store.now)
        tried.insert(gesture)
      }
    }

    private func tip(_ gesture: DayGesture, _ icon: String, _ title: String) -> some View {
      Button { practice(gesture) } label: {
        HStack {
          Image(systemName: icon).frame(width: 24)
          Text(title).multilineTextAlignment(.leading)
          Spacer()
          if tried.contains(gesture) { Image(systemName: "checkmark.circle.fill") }
        }.frame(minHeight: 44).contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityValue(tried.contains(gesture) ? "Tried" : "")
    }
  }
#endif
