#if os(iOS)
  import SwiftUI

  private struct LoginFeature: View {
    let text: String, icon: String, fill: Color
    var body: some View {
      VStack(spacing: 9) {
        Image(systemName: icon).font(.title3)
        Text(text).font(.nextBlock(.subheadline, weight: .semibold))
      }.frame(maxWidth: .infinity).padding(.vertical, 16).foregroundStyle(fill.contrast).tile(fill)
    }
  }

  struct LoginTiles: View {
    @Environment(Store.self) private var store
    @Environment(\.colorScheme) private var scheme
    var body: some View {
      HStack {
        LoginFeature(text: "Schedule", icon: "calendar", fill: store.look.shade(14, scheme))
        LoginFeature(text: "Work", icon: "checklist", fill: store.look.shade(17, scheme))
        LoginFeature(text: "Lunch", icon: "fork.knife", fill: store.look.shade(16, scheme))
      }
    }
  }

  struct PhoneHome: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    @Environment(\.reduceAppMotion) private var reduce
    let data: SchoolData
    var body: some View {
      @Bindable var store = s
      NavigationStack(path: $store.phonePath) {
        TabView(selection: $store.page) {
          Tab("Today", systemImage: "calendar", value: SectionID.day) { screen(.day) }
          Tab("Work", systemImage: "checklist", value: SectionID.work) { screen(.work) }
          Tab("Classes", systemImage: "book.closed.fill", value: SectionID.classes) {
            screen(.classes)
          }
          Tab("Lunch", systemImage: "fork.knife", value: SectionID.lunch) { screen(.lunch) }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(for: PhoneRoute.self) { route in
          DetailContent(item: route.item, data: data)
            .navigationBarTitleDisplayMode(.inline)
        }
      }
      .tint(scheme == .dark ? Color.white : s.look.accent)
      .onChange(of: s.page) { previous, page in
        if page == .settings || page == .search {
          s.page = previous
          s.open(page == .settings ? .settings : .search)
        }
      }
    }
    func screen(_ page: SectionID) -> some View {
      GeometryReader { bounds in
        ScrollView {
          VStack(spacing: s.look.compact ? 7 : 11) {
            PhoneHeader(page: page, data: data)
            if let error = s.message {
              HStack {
                Text(error).font(.nextBlock(.footnote))
                Spacer()
                Button("Retry") { Task { await s.reload() } }
                Button("Dismiss", systemImage: "xmark") { s.message = nil }.labelStyle(.iconOnly)
              }.padding(12).tile(s.look.card(scheme))
            }
            switch page {
            case .day: PhoneDay(data: data)
            case .work: PhoneWork(data: data)
            case .classes: PhoneClasses(data: data)
            case .lunch: PhoneLunch(data: data)
            default: EmptyView()
            }
          }.frame(minHeight: page == .day ? max(0, bounds.size.height - 17) : 0, alignment: .top)
            .padding(.horizontal, 16).padding(.top, 5).padding(.bottom, 12)
        }.scrollIndicators(.hidden).refreshable { await s.reload() }
          .dayGestures(enabled: page == .day || page == .lunch) { gesture in
            withAnimation(reduce ? nil : .smooth(duration: 0.23)) {
              s.choose(gesture.destination(from: s.date, today: s.now))
            }
          }
          .background(s.look.paper(scheme).ignoresSafeArea())
          .foregroundStyle(s.look.ink(scheme))
      }
    }
  }

  private struct PhoneHeader: View {
    @Environment(Store.self) private var s
    let page: SectionID, data: SchoolData
    private var subtitle: String {
      if page == .classes {
        let linked = data.courses.filter { !$0.id.hasPrefix("local-") }.count
        let missing = data.courses.count - linked
        return "\(linked) classes" + (missing == 0 ? "" : " · \(missing) unlinked")
      }
      return School.format(s.date, "EEEE, MMMM d")
    }
    var body: some View {
      HStack(spacing: 8) {
        if page == .day {
          Button {
            s.sheet = .calendar
          } label: {
            HStack(spacing: 6) {
              Text(School.format(s.date, "EEE, MMM d"))
                .font(s.look.heading(35)).tracking(-1.6).lineLimit(1).minimumScaleFactor(0.65)
              if s.look.phoneStack == true {
                Image(systemName: "chevron.down").font(.caption.bold())
              }
            }.frame(minHeight: 44)
          }.buttonStyle(Press()).accessibilityHint("Choose another date")
            .contextMenu { Button("Today") { s.choose(s.now) } }
        } else {
          VStack(alignment: .leading, spacing: 0) {
            Text(subtitle).font(.nextBlock(.footnote)).foregroundStyle(.secondary)
            Text(page.rawValue).font(s.look.heading(35)).tracking(-1.4)
          }
        }
        Spacer(minLength: 0)
        HStack(spacing: 0) {
          if page == .day || page == .work {
            Button {
              s.sheet = .work(nil)
            } label: {
              Image(systemName: "plus").frame(width: 44, height: 44)
            }.accessibilityLabel("Add task")
          }
          Button {
            s.sheet = .profile
          } label: {
            Image(systemName: "person.crop.circle.fill").frame(width: 44, height: 44)
          }.accessibilityLabel("Profile")
        }.font(.nextBlock(size: 21, weight: .semibold)).buttonStyle(Press()).glass(Capsule())
      }
    }
  }

  struct PhoneDates: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    @Environment(\.reduceAppMotion) private var reduce
    @Namespace private var selection
    var body: some View {
      HStack(spacing: 3) {
        ForEach(School.week(s.date), id: \.self) { day in
          let selected = School.key(day) == School.key(s.date)
          let fill = scheme == .dark ? s.look.shade(14, scheme) : s.look.accent
          Button {
            withAnimation(reduce ? nil : .smooth(duration: 0.23)) { s.choose(day) }
          } label: {
            VStack(spacing: 3) {
              Text(School.format(day, "EEEEE")).font(.nextBlock(size: 10, weight: .medium)).opacity(
                0.8)
              Text(School.format(day, "d")).font(.nextBlock(size: 17, weight: .semibold))
            }.frame(maxWidth: .infinity, minHeight: 48)
              .foregroundStyle(selected ? fill.contrast : s.look.ink(scheme))
              .background {
                if selected {
                  RoundedRectangle(cornerRadius: 15, style: .continuous).fill(fill)
                    .matchedGeometryEffect(id: "date", in: selection)
                }
              }
          }.buttonStyle(Press()).accessibilityLabel(School.format(day, "EEEE, MMMM d"))
            .accessibilityAddTraits(selected ? .isSelected : [])
        }
      }
      .accessibilityAdjustableAction { direction in
        s.choose(School.add(s.date, direction == .increment ? 1 : -1))
      }
    }
  }

  extension Look {
    func phoneColor(_ index: Int, _ scheme: ColorScheme) -> Color {
      if theme.name == "Pine" && theme.codes == Theme.palettes[0].codes
        && (scheme == .light || vivid)
      {
        let codes = [
          "fae7b1", "bad4ff", "d4f59a", "e6d7ff", "f6c7ca", "ffd8b3", "b8e7df", "ffd8b3", "f6c7ca",
          "e5ece6",
        ]
        if (4...13).contains(index) { return Color(rgb: codes[index - 4]) }
      }
      return shade(index, scheme)
    }
    func phoneColor(_ p: Period, _ scheme: ColorScheme) -> Color {
      let key = p.lunch ? "L" : p.block ?? (p.type == "flex" || p.label == "Flex" ? "X" : "H")
      return phoneColor(("ABCDEFGLXH".map(String.init).firstIndex(of: key) ?? 9) + 4, scheme)
    }
  }

  struct PhoneBadge: View {
    let period: Period
    var body: some View {
      Group {
        if let block = period.block?.nonempty {
          Text(block)
        } else {
          Image(systemName: period.symbol)
        }
      }.font(.nextBlock(size: 13, weight: .bold)).frame(minWidth: 24, minHeight: 24)
        .foregroundStyle(Color(rgb: "18392f"))
        .background(.white.opacity(0.66), in: RoundedRectangle(cornerRadius: 8))
    }
  }

  struct PhoneDay: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    var day: Day? { data.day(s.date) }
    var slots: [Period] { day?.slots ?? [] }
    var current: Period? { slots.first { !past($0) } ?? slots.last }
    var stacked: Bool { s.look.phoneStack == true }
    func past(_ p: Period) -> Bool {
      (School.instant(School.key(s.date), p.end) ?? .distantFuture) <= s.now
    }
    var visible: [Period] {
      slots.filter { s.look.earlier || !past($0) || $0.id == current?.id }
    }
    var body: some View {
      PhoneDates()
      if let day, !day.exams.isEmpty {
        ExamCards(exams: day.exams)
        if s.look.showLunch { lunch(s.date) }
        if s.look.showWork { due(s.date, row: true, expanded: true) }
      } else if let focus = current {
        if stacked {
          VStack(spacing: -15) {
            ForEach(visible) { p in
              if p.id == focus.id { hero(p) } else { block(p, row: true) }
            }
          }
          if s.look.showWork { due(s.date, row: true, expanded: true) }
        } else {
          hero(focus)
          let rest = visible.filter { $0.id != focus.id }
          ForEach(Array(stride(from: 0, to: rest.count, by: 2)), id: \.self) { i in
            HStack(spacing: 10) {
              block(rest[i], row: false)
              if i + 1 < rest.count { block(rest[i + 1], row: false) }
            }
          }
          HStack(spacing: 10) {
            if s.look.showWork { due(s.date, row: false) }
            if s.look.showLunch { lunch(s.date) }
          }
        }
      } else if day != nil {
        weekend
      } else if s.busy {
        ProgressView().padding()
      } else {
        ContentUnavailableView("Schedule unavailable", systemImage: "calendar")
      }
      if s.look.tomorrow, let next = data.next(s.date), let date = School.instant(next.date) {
        if !stacked { Spacer(minLength: 0) }
        nextDay(next, date)
      }
    }

    var shortMenu: String? {
      guard stacked, s.look.showLunch else { return nil }
      return ["north", "south"].compactMap { data.menu(s.date, $0).first?.nonempty }
        .joined(separator: " · ").nonempty
    }

    func hero(_ p: Period) -> some View {
      let start = School.instant(School.key(s.date), p.start) ?? s.date
      let end = School.instant(School.key(s.date), p.end) ?? start
      let live = s.now >= start && s.now < end
      let after = s.now >= end
      let fill = s.look.shade(14, scheme)
      let minutes = max(1, Int(ceil((live ? end : start).timeIntervalSince(s.now) / 60)))
      return Button {
        s.open(.period(p, s.date))
      } label: {
        VStack(alignment: .leading, spacing: 10) {
          HStack(spacing: 6) {
            if stacked { PhoneBadge(period: p) } else { Circle().frame(width: 7, height: 7) }
            Text(
              (after ? "LAST PERIOD" : live ? "NOW" : "UP NEXT")
                + (p.block.map { "  ·  \($0) BLOCK" } ?? "")
            )
            .font(.nextBlock(size: 11, weight: .heavy)).tracking(1.2)
            Spacer()
            if stacked { Text(p.hours).font(.nextBlock(.caption, weight: .bold)) }
          }
          HStack {
            VStack(alignment: .leading, spacing: 5) {
              Text(data.name(p)).font(
                stacked ? s.look.heading(31) : .nextBlock(size: 31, weight: .bold)
              )
              .tracking(-1.4).lineLimit(2).minimumScaleFactor(0.73)
              if p.lunch, let shortMenu {
                Text(shortMenu).font(.nextBlock(.subheadline)).lineLimit(2)
              }
              let room = s.look.rooms ? data.room(p) : ""
              if !stacked || !room.isEmpty {
                Text(
                  [room, stacked ? "" : p.hours].filter { !$0.isEmpty }.joined(separator: "  ·  ")
                )
                .font(.nextBlock(.subheadline, weight: .medium))
              }
            }
            Spacer(minLength: 4)
            Rosette().frame(width: stacked ? 67 : 85, height: stacked ? 64 : 72)
          }
          if live || (!after && minutes <= 90) {
            HStack {
              if live {
                ProgressView(
                  value: s.now.timeIntervalSince(start) / max(1, end.timeIntervalSince(start))
                )
                .tint(fill.contrast).frame(maxWidth: stacked ? .infinity : 100)
              }
              Text(live ? "\(minutes) min left" : "Starts in \(minutes) min").font(
                .nextBlock(.caption, weight: .semibold))
            }
          }
        }.frame(minHeight: stacked ? 105 : 120).padding(16).padding(
          .bottom, stacked && visible.last?.id != p.id ? 14 : 0
        )
        .foregroundStyle(fill.contrast).tile(fill, radius: 25)
      }.buttonStyle(Press())
    }

    func block(_ p: Period, row: Bool) -> some View {
      let fill = s.look.phoneColor(p, scheme)
      return Button {
        s.open(.period(p, s.date))
      } label: {
        VStack(alignment: .leading, spacing: 5) {
          HStack(spacing: 6) {
            PhoneBadge(period: p)
            if row {
              Text(data.name(p)).font(.nextBlock(.subheadline, weight: .bold)).lineLimit(1).minimumScaleFactor(0.79)
              if p.lunch, let shortMenu {
                Text(shortMenu).font(.nextBlock(.caption)).lineLimit(1).layoutPriority(-1)
              }
            }
            Spacer(minLength: 0)
            Text(p.hours).font(.nextBlock(size: row ? 13 : 12, weight: .medium)).minimumScaleFactor(
              0.75
            ).lineLimit(1)
          }
          if !row {
            Text(data.name(p)).font(.nextBlock(size: 15, weight: .semibold)).lineLimit(1)
              .minimumScaleFactor(0.76)
          }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(
          s.look.compact ? 8 : row ? 15 : 11
        )
        .padding(.bottom, row && visible.last?.id != p.id ? 15 : 0)
        .foregroundStyle(fill.contrast).tile(fill, radius: row ? 20 : 16)
      }.buttonStyle(Press())
    }

    func due(_ date: Date, row: Bool, expanded: Bool = false) -> some View {
      let tasks = data.due(date).filter { !$0.finished }
      let minutes = tasks.minutes
      let fill = s.look.shade(15, scheme)
      return Button {
        s.choose(date)
        s.assignmentFilter = "Today"
        s.page = .work
      } label: {
        VStack(alignment: .leading, spacing: 6) {
          HStack {
            if row {
              Label(
                "\(tasks.count) due "
                  + (School.key(date) == School.key(s.now) ? "today" : School.format(date, "EEE")),
                systemImage: "checkmark.circle"
              ).font(.nextBlock(.headline))
            } else {
              Text(School.dueLabel(date, now: s.now).uppercased()).font(.nextBlock(.caption2, weight: .bold)).tracking(1)
            }
            Spacer()
            if row { Text(minutes > 0 ? "\(minutes) min" : "Open work").font(.nextBlock(.subheadline)) }
            Image(systemName: row ? "chevron.right" : "checklist")
          }
          if expanded {
            if tasks.isEmpty {
              Text("All clear").font(.nextBlock(.subheadline))
            }
            ForEach(tasks.prefix(5), id: \.key) { task in
              Divider()
              Label(task.title, systemImage: "circle").font(.nextBlock(.subheadline))
                .lineLimit(2).multilineTextAlignment(.leading)
            }
            if tasks.count > 5 {
              Text("+\(tasks.count - 5) more").font(.nextBlock(.caption))
            }
            Spacer(minLength: 0)
          } else if !row {
            Spacer(minLength: 0)
            Text(
              tasks.isEmpty
                ? "All clear" : "\(tasks.count) " + (tasks.count == 1 ? "task" : "tasks")
            ).font(.nextBlock(.title2, weight: .bold))
            Text(minutes > 0 ? "\(minutes) min of work" : "View work").font(.nextBlock(.footnote))
          }
        }.frame(maxWidth: .infinity, minHeight: row ? 26 : 84, alignment: .leading).padding(14)
          .foregroundStyle(fill.contrast).tile(fill)
      }.buttonStyle(Press())
    }

    func lunch(_ date: Date) -> some View {
      let fill = s.look.shade(16, scheme)
      return Button {
        s.choose(date)
        s.page = .lunch
      } label: {
        VStack(alignment: .leading, spacing: 5) {
          HStack {
            Text("LUNCH").font(.nextBlock(.caption2, weight: .bold)).tracking(1)
            Spacer()
            Image(systemName: "fork.knife")
          }
          Spacer(minLength: 0)
          ForEach(["north", "south"], id: \.self) { school in
            Text(
              data.menu(date, school).first
                ?? (school == "north" ? "No North menu" : "No South menu")
            )
            .font(.nextBlock(.subheadline, weight: school == "north" ? .semibold : .regular)).lineLimit(1)
          }
        }.frame(maxWidth: .infinity, minHeight: 84, alignment: .leading).padding(14)
          .foregroundStyle(fill.contrast).tile(fill)
      }.buttonStyle(Press())
    }

    func nextDay(_ next: Day, _ date: Date) -> some View {
      Button {
        s.choose(date)
      } label: {
        VStack(spacing: 8) {
          HStack {
            Text(next.date == School.key(School.add(s.date, 1)) ? "Tomorrow" : "Next school day")
              .font(.nextBlock(.caption, weight: .bold))
            Text(School.format(date, "EEE, MMM d")).foregroundStyle(.secondary)
            Spacer(minLength: 2)
            if let first = next.slots.first, let last = next.slots.last {
              Text(School.label(first.start) + " – " + School.label(last.end))
            }
            Image(systemName: "chevron.right")
          }.font(.nextBlock(.caption)).lineLimit(1).minimumScaleFactor(0.8)
          if !next.exams.isEmpty {
            ExamSummary(exams: next.exams)
          }
          HStack(spacing: 5) {
            ForEach(next.slots) { p in
              let color = s.look.phoneColor(p, scheme)
              PhoneBadge(period: p).frame(maxWidth: .infinity, minHeight: 31)
                .foregroundStyle(color.contrast).tile(color, radius: 10).accessibilityLabel(
                  data.name(p))
            }
          }
        }.padding(12).tile(s.look.card(scheme))
      }.buttonStyle(Press())
    }

    @ViewBuilder var weekend: some View {
      let fill = s.look.phoneColor(4, scheme)
      let next = data.next(s.date)
      HStack {
        VStack(alignment: .leading, spacing: 7) {
          Text(School.calendar.isDateInWeekend(s.date) ? "WEEKEND" : "DAY OFF").font(
            .nextBlock(.caption2, weight: .bold)
          ).tracking(1)
          Text(day?.reason?.nonempty ?? "No classes").font(s.look.heading(30))
          if let next, let d = School.instant(next.date), let first = next.slots.first {
            Text("School starts " + School.format(d, "EEEE") + " at " + School.label(first.start))
              .font(.nextBlock(.subheadline))
          }
        }
        Spacer()
        Image(systemName: "sun.max").font(.largeTitle)
      }.padding(20).foregroundStyle(fill.contrast).tile(fill, radius: 24)
      if let next, let d = School.instant(next.date) {
        if s.look.showWork {
          due(d, row: true)
          let work = data.due(d).filter { !$0.finished }
          if !work.isEmpty {
            Text("Due " + School.format(d, "EEEE")).font(.nextBlock(.headline)).frame(
              maxWidth: .infinity, alignment: .leading)
            PhoneRows(data: data, tasks: Array(work.prefix(3)))
          }
        }
        if s.look.showLunch {
          let color = s.look.shade(16, scheme)
          Button {
            s.choose(d)
            s.page = .lunch
          } label: {
            HStack {
              Label(School.format(d, "EEEE") + "’s lunch", systemImage: "fork.knife")
              Spacer()
              Text("Both menus ›")
            }
            .font(.nextBlock(.subheadline, weight: .semibold)).padding(16).foregroundStyle(color.contrast).tile(
              color)
          }.buttonStyle(Press())
        }
      }
    }
  }

  struct Rosette: View {
    var body: some View {
      Canvas { context, size in
        context.translateBy(x: size.width / 2, y: size.height / 2)
        let r = size.width * 0.49
        for _ in 0..<20 {
          context.rotate(by: .degrees(9))
          context.stroke(
            Path(ellipseIn: CGRect(x: -r, y: -0.3 * r, width: 2 * r, height: 0.6 * r)),
            with: .foreground, lineWidth: 0.65)
        }
      }.accessibilityHidden(true)
    }
  }
#endif
