import SwiftUI

struct Schedule: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData
  var slots: [Period] { data.day(s.date)?.slots ?? [] }
  var today: Bool { School.key(s.date) == School.key(s.now) }
  var remaining: [Period] {
    let time = School.format(s.now, "HH:mm")
    return today ? slots.filter { $0.end > time } : slots
  }
  var body: some View {
    GeometryReader { geo in
      let wide = geo.size.width >= 920
      let inset: CGFloat = geo.size.width > 700 ? 22 : 12
      VStack(spacing: 12) {
        header(geo.size.width)
        if s.week {
          Week(data: data)
        } else {
          HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 10) {
              Strip(data: data)
              GeometryReader { space in
                ScrollView {
                  ZStack(alignment: .top) {
                    dashboard(space.size, wide: wide)
                      .id(School.key(s.date))
                      .transition(.opacity)
                  }
                  .animation(.easeInOut(duration: 0.18), value: School.key(s.date))
                  if !wide && s.look.showWork { Assignments(data: data) }
                }.scrollIndicators(.hidden).refreshable { await s.reload() }
              }
              if s.look.tomorrow, let next = data.next(s.date) {
                PreviewDay(day: next, data: data)
              }
            }
            if wide && s.look.showWork {
              Assignments(data: data).frame(width: min(400, geo.size.width * 0.295))
            }
          }
        }
      }
      .padding(.horizontal, inset).padding(.top, geo.size.width > 700 ? 16 : 8)
      .padding(.bottom, geo.size.width > 700 ? 16 : 0)
      .animation(s.look.reduce ? nil : .easeInOut(duration: 0.2), value: s.week)
    }
  }
  func header(_ width: CGFloat) -> some View {
    @Bindable var store = s
    let layout =
      width < 750
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
      : AnyLayout(HStackLayout(spacing: 12))
    return layout {
      Button {
        s.sheet = .calendar
      } label: {
        ViewThatFits(in: .horizontal) {
          ForEach(["EEEE, MMMM d", "EEEE, MMM d", "EEE, MMM d"], id: \.self) { pattern in
            Text(School.format(s.date, pattern)).fixedSize()
              .contentTransition(.numericText(value: s.date.timeIntervalSince1970))
              .animation(.smooth(duration: 0.23), value: School.key(s.date))
          }
        }.font(s.look.heading(width < 750 ? 29 : 36)).tracking(-1.2)
      }.buttonStyle(Press()).frame(maxWidth: .infinity, alignment: .leading)
      HStack(spacing: width < 460 ? 4 : 12) {
        dateButton(-1)
        Button("Today") { s.choose(.now) }.buttonStyle(.bordered).tint(.primary)
        dateButton(1)
        if width < 750 { Spacer(minLength: 0) }
        Picker("Schedule", selection: $store.week) {
          Text("Day").tag(false)
          Text("Week").tag(true)
        }.labelsHidden().pickerStyle(.segmented).frame(width: width < 420 ? 110 : 135)
        if width < 750 { Spacer(minLength: 0) }
        AddTask(compact: width < 374).fixedSize()
      }.font(.nextBlock(size: width < 420 ? 13 : 15, weight: .medium))
    }
  }
  func dateButton(_ sign: Int) -> some View {
    Button {
      s.choose(School.add(s.date, sign * (s.week ? 7 : 1)))
    } label: {
      Image(systemName: sign < 0 ? "chevron.left" : "chevron.right")
        .frame(width: 32, height: 40)
    }.buttonStyle(Press()).accessibilityLabel(sign < 0 ? "Previous" : "Next")
  }
  @ViewBuilder func dashboard(_ size: CGSize, wide: Bool) -> some View {
    let focus = remaining.first ?? slots.last
    let shown = s.look.earlier || remaining.isEmpty ? slots : remaining
    let height = max(460, size.height)
    if let focus {
      let kit = s.look.layout == "Tile Kit"
      let home = s.look.layout == "Home Base"
      let cards = (kit || home)
      let split = cards && size.width >= 650
      let heroHeight = max(192, height * 0.39)
      let main = Hero(p: focus, data: data, after: remaining.isEmpty, today: today)
      let grid = PeriodGrid(
        slots: shown, day: s.date, data: data, height: split && kit ? height : 0)
      let extras = OtherTiles(
        data: data, slots: slots, remaining: remaining, height: split ? height - heroHeight - 12 : 0
      )
      if split && kit {
        HStack(alignment: .top, spacing: 14) {
          VStack(spacing: 12) {
            main.frame(height: heroHeight)
            extras
          }.frame(width: size.width * 0.56)
          grid
        }
      } else if cards {
        VStack(spacing: 10) {
          main.frame(height: home ? 165 : 190)
          if split {
            HStack(alignment: .top, spacing: 12) {
              PeriodList(slots: shown, data: data, day: s.date)
              extras.frame(width: size.width * 0.46)
            }
          } else {
            if kit { grid } else { PeriodList(slots: shown, data: data, day: s.date) }
            extras
          }
        }
      } else {
        VStack(spacing: 10) {
          if ["Focus", "Daybook"].contains(s.look.layout) {
            main.frame(height: s.look.layout == "Focus" ? 255 : 170)
          }
          if s.look.layout == "Planner" {
            grid
          } else {
            PeriodList(slots: shown, data: data, day: s.date)
          }
          if s.look.showLunch { MenuPair(data: data, date: s.date, compact: true) }
        }
      }
    } else if let day = data.day(s.date), !day.exams.isEmpty {
      VStack(spacing: 12) {
        ExamCards(exams: day.exams)
        if s.look.showLunch { MenuPair(data: data, date: s.date, compact: true) }
      }
    } else {
      VStack(spacing: 18) {
        ContentUnavailableView(
          data.day(s.date)?.reason?.nonempty ?? "No classes", systemImage: "sun.max",
          description: Text(School.format(s.date, "EEEE, MMMM d"))
        ).frame(minHeight: 200)
          .tile(s.look.shade(14, scheme))
        if s.look.showLunch { MenuPair(data: data, date: s.date, compact: true) }
      }
    }
  }
}
struct Strip: View {
  @Environment(Store.self) var s
  @Namespace private var selection
  let data: SchoolData
  var body: some View {
    HStack(spacing: 4) {
      ForEach(School.week(s.date).map { School.calendar.startOfDay(for: $0) }, id: \.self) { d in
        let active = School.key(d) == School.key(s.date)
        let today = School.key(d) == School.key(s.now)
        Button {
          s.choose(d)
        } label: {
          ViewThatFits(in: .horizontal) {
            HStack {
              Text(School.format(d, "EEE"))
              Text(School.format(d, "d")).font(.nextBlock(size: 15, weight: .bold))
            }.fixedSize().frame(minWidth: 72)
            VStack(spacing: 2) {
              Text(School.format(d, "EEE")).font(.nextBlock(size: 11))
              Text(School.format(d, "d")).font(.nextBlock(size: 15, weight: .bold))
            }
          }
          .font(.nextBlock(size: 15)).frame(maxWidth: .infinity, minHeight: 42)
          .foregroundStyle(active ? s.look.accent.contrast : Color.primary)
          .background {
            if active {
              RoundedRectangle(cornerRadius: 11).fill(s.look.accent)
                .matchedGeometryEffect(id: "date", in: selection)
            }
          }
          .tile(Color.primary.opacity(0.045), radius: 11)
          .overlay {
            if today && !active {
              RoundedRectangle(cornerRadius: 11).strokeBorder(s.look.accent.opacity(0.6))
            }
          }
        }.buttonStyle(Press())
          .accessibilityLabel(School.format(d, "EEEE, MMMM d"))
          .accessibilityAddTraits(active ? .isSelected : [])
      }
    }
    .animation(.smooth(duration: 0.25), value: School.key(s.date))
  }
}
struct Hero: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let p: Period, data: SchoolData, after: Bool, today: Bool
  var body: some View {
    let start = School.instant(School.key(s.date), p.start) ?? .now
    let end = School.instant(School.key(s.date), p.end) ?? start
    let live = today && !after && s.now >= start
    let color = s.look.shade(14, scheme)
    Button {
      s.sheet = .period(p, s.date)
    } label: {
      GeometryReader { bounds in
        let art = min(145, bounds.size.width * 0.31)
        ZStack(alignment: .trailing) {
          Canvas { ctx, size in
            ctx.translateBy(x: size.width / 2, y: size.height / 2)
            for _ in 0..<14 {
              ctx.rotate(by: .degrees(180 / 14))
              let w = size.width
              ctx.stroke(
                Path(
                  ellipseIn: CGRect(x: -w * 0.48, y: -w * 0.14, width: w * 0.96, height: w * 0.28)),
                with: .color(color.contrast.opacity(0.75)), lineWidth: 0.8)
            }
          }.aspectRatio(1, contentMode: .fit).frame(width: art, height: art).padding(.trailing, 14)
          VStack(alignment: .leading, spacing: 5) {
            HStack {
              Text(after ? "LAST CLASS" : live ? "NOW" : "UP NEXT").tracking(1.4)
              Spacer()
              Image(systemName: "clock")
            }.font(.nextBlock(.caption, weight: .bold))
            Spacer()
            Text(data.name(p)).font(.nextBlock(size: 37, weight: .bold)).tracking(-1.5).lineLimit(2)
              .minimumScaleFactor(0.67).padding(.trailing, art + 8)
            let room = s.look.rooms ? data.room(p) : ""
            let remaining = Int(ceil(end.timeIntervalSince(s.now) / 60))
            Text(
              [room, live ? "\(remaining) min left" : p.hours].filter { !$0.isEmpty }.joined(
                separator: " · ")
            ).font(.nextBlock(.callout)).padding(.trailing, art - 8).lineLimit(2)
              .contentTransition(.numericText(countsDown: true))
              .animation(.smooth(duration: 0.22), value: remaining)
            Spacer()
            HStack(spacing: 8) {
              Text("Open")
              Image(systemName: "arrow.right")
              if live && end > start {
                Spacer()
                ProgressView(timerInterval: start...end, countsDown: false) {
                  EmptyView()
                } currentValueLabel: { EmptyView() }
                .frame(width: art).tint(color.contrast).accessibilityLabel("Class progress")
              }
            }.font(.nextBlock(.callout, weight: .bold))
          }.padding(21)
        }.frame(maxWidth: .infinity, maxHeight: .infinity).foregroundStyle(color.contrast).tile(
          color, radius: 23)
      }
    }.buttonStyle(Press())
  }
}
struct PeriodGrid: View {
  let slots: [Period], day: Date, data: SchoolData, height: CGFloat
  var body: some View {
    let count = (slots.count + 1) / 2
    VStack(spacing: 8) {
      ForEach(0..<count, id: \.self) { i in
        HStack(spacing: 8) {
          ForEach(Array(slots.dropFirst(i * 2).prefix(2))) { slot in
            PeriodCard(p: slot, day: day, data: data)
          }
        }.frame(minHeight: height > 0 ? (height + 8) / CGFloat(count) - 8 : 72)
      }
    }
  }
}
struct PeriodCard: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let p: Period, day: Date, data: SchoolData
  var body: some View {
    let hue = s.look.block(p, scheme)
    let color =
      s.look.style == "Stripe"
      ? s.look.card(scheme)
      : s.look.style == "Subtle" ? hue.mix(with: s.look.paper(scheme), by: 0.6) : hue
    let clock = School.format(s.now, "HH:mm")
    let live = School.key(day) == School.key(s.now) && p.start <= clock && p.end > clock
    let room = s.look.rooms ? data.room(p) : ""
    Button {
      s.sheet = .period(p, day)
    } label: {
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 3) {
          Badge(p: p)
          Spacer(minLength: 0)
          Text(p.hours).font(.nextBlock(size: 12, weight: .medium)).lineLimit(1).minimumScaleFactor(
            0.7)
        }
        Text(data.name(p)).font(.nextBlock(size: 16, weight: .semibold)).tracking(-0.4).lineLimit(2)
          .minimumScaleFactor(0.8)
        HStack {
          if !room.isEmpty { Text(room).font(.nextBlock(.caption)) }
          Spacer(minLength: 0)
          if live {
            Text("Now").font(.nextBlock(.caption2, weight: .bold)).padding(.horizontal, 6).background(
              color.contrast, in: Capsule()
            ).foregroundStyle(color)
          }
        }
      }
      .padding(s.look.compact ? 7 : 10).frame(
        maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading
      )
      .foregroundStyle(color.contrast).tile(color, radius: 14)
      .overlay(alignment: .leading) {
        if s.look.style == "Stripe" { Capsule().fill(hue).frame(width: 4).padding(.vertical, 9) }
      }
      .overlay {
        if live { RoundedRectangle(cornerRadius: 14).stroke(color.contrast, lineWidth: 1.6) }
      }
    }.buttonStyle(Press())
  }
}
struct Badge: View {
  let p: Period
  var body: some View {
    Group {
      if let block = p.block?.nonempty { Text(block) } else { Image(systemName: p.symbol) }
    }.font(.nextBlock(size: 12, weight: .bold)).frame(width: 22, height: 22).tile(
      .white.opacity(0.48), radius: 7
    ).foregroundStyle(.black)
  }
}
struct OtherTiles: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData, slots: [Period], remaining: [Period], height: CGFloat
  var body: some View {
    let next = remaining.dropFirst().first
    let last = slots.last
    let due = data.work.filter { !$0.finished && $0.deadline.map(School.key) == School.key(s.date) }
    let lunch = slots.first { $0.lunch }
    VStack(spacing: 10) {
      if s.look.next || s.look.showLunch {
        HStack(spacing: 10) {
          if s.look.next {
            mini(
              "Then", "book.closed", next.map(data.name) ?? "All done",
              next.map { School.label($0.start, suffix: true) } ?? "No more classes", 15
            ) {
              if let next { s.sheet = .period(next, s.date) } else { s.page = .work }
            }
          }
          if s.look.showLunch {
            let lines = ["north", "south"].compactMap { data.menu(s.date, $0).first }
              .joined(separator: "\n")
            mini(
              "Lunch", "fork.knife", lunch.map { School.label($0.start) } ?? "Menus",
              lines.nonempty ?? "Both schools", 16
            ) { s.sheet = .meal(s.date) }
          }
        }
      }
      HStack(spacing: 10) {
        mini(
          School.dueLabel(s.date, now: s.now), "checkmark", due.isEmpty ? "All clear" : "\(due.count) left",
          due.first?.title ?? "Nothing left for this date", 17
        ) {
          s.assignmentFilter = "Today"
          s.page = .work
        }
        mini(
          "Last bell", "bell", last.map { School.label($0.end) } ?? "—", last.map(data.name) ?? "",
          nil
        ) {
          if let last { s.sheet = .period(last, s.date) }
        }
      }
    }.frame(minHeight: max(0, height))
  }
  func mini(
    _ name: String, _ symbol: String, _ value: String, _ detail: String, _ n: Int?,
    action: @escaping () -> Void
  ) -> some View {
    let bg = n.map { s.look.shade($0, scheme) } ?? s.look.card(scheme)
    return Button(action: action) {
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text(name.uppercased()).tracking(1)
          Spacer()
          Image(systemName: symbol)
        }.font(.nextBlock(.caption, weight: .bold))
        Spacer(minLength: 10)
        Text(value).font(.nextBlock(size: 26, weight: .bold)).tracking(-1).lineLimit(2)
          .minimumScaleFactor(0.65)
        Text(detail).font(.nextBlock(.callout)).lineLimit(3)
      }.padding(16).frame(
        maxWidth: .infinity, minHeight: max(123, (height - 10) / 2), maxHeight: .infinity,
        alignment: .leading
      )
      .foregroundStyle(bg.contrast).tile(bg)
    }.buttonStyle(Press())
  }
}
