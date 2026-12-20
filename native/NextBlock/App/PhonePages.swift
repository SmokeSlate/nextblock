#if os(iOS)
  import SwiftUI

  private func dueLabel(_ key: String, today: String, tomorrow: String) -> String {
    if key == today { return "Today" }
    if key == tomorrow { return "Tomorrow" }
    return School.instant(key).map { School.format($0, "EEE, MMM d") } ?? "No date"
  }

  extension Array where Element == Work {
    func dueGroups(now: Date) -> [(String, [Work])] {
      let keyed = Dictionary(grouping: self) { item in item.deadline.map(School.key) ?? "~" }
      let today = School.key(now), tomorrow = School.key(School.add(now, 1))
      return keyed.keys.sorted().map { key in
        (dueLabel(key, today: today, tomorrow: tomorrow), keyed[key] ?? [])
      }
    }
    var minutes: Int { compactMap(\.estimate_minutes).reduce(0, +) }
  }

  struct PhoneRows: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData, tasks: [Work]
    var body: some View {
      LazyVStack(spacing: 0) {
        ForEach(tasks, id: \.key) { work in
          if work.key != tasks.first?.key { Divider().padding(.leading, 36) }
          HStack(spacing: 9) {
            Button {
              Task { await s.toggle(work) }
            } label: {
              Image(
                systemName: work.finished
                  ? "checkmark.circle.fill" : work.canToggle ? "circle" : "book.closed"
              )
              .font(.nextBlock(size: 21)).frame(width: 32, height: 44).contentTransition(
                .symbolEffect(.replace))
            }.disabled(!work.canToggle || (s.busy && !work.personal) || s.saving)
              .accessibilityLabel(
                work.finished ? "Completed" : work.canToggle ? "Mark complete" : "Assignment")
            Button {
              s.sheet = .work(work)
            } label: {
              HStack(spacing: 6) {
                let details = typeSize.isAccessibilitySize
                  ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                  : AnyLayout(HStackLayout(spacing: 6))
                details {
                  VStack(alignment: .leading, spacing: 4) {
                    Text(work.title).font(.nextBlock(.subheadline, weight: .semibold)).strikethrough(work.finished)
                      .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                    Text(
                      [data.subject(work), work.estimate_minutes.map { "\($0) min" }].compactMap {
                        $0
                      }.joined(separator: " · ")
                    )
                    .font(.nextBlock(.caption)).foregroundStyle(.secondary).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                  }
                  if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                  if let d = work.deadline, work.hasDueTime {
                    Text(School.format(d, "h:mm a")).font(.nextBlock(.caption)).foregroundStyle(.secondary)
                      .layoutPriority(1)
                  }
                }.frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right").font(.caption2.bold()).foregroundStyle(.tertiary)
              }.frame(minHeight: 50)
            }
          }.padding(.vertical, s.look.compact ? 3 : 7).opacity(work.finished ? 0.64 : 1)
        }
      }.buttonStyle(Press()).padding(.horizontal, 12).tile(s.look.card(scheme), radius: 21)
    }
  }

  struct PhoneWork: View {
    @State private var studying = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    private var groups: [(String, [Work])] {
      let filter = s.assignmentFilter
      let keyed = data.workByDay
      let keys = filter == "Today" ? [School.key(s.date)] : keyed.keys.sorted()
      let today = School.key(s.now), tomorrow = School.key(School.add(s.now, 1))
      return keys.compactMap { key in
        guard let rows = keyed[key] else { return nil }
        let items = filter == "All" ? rows : rows.filter { $0.finished == (filter == "Done") }
        guard !items.isEmpty else { return nil }
        return (dueLabel(key, today: today, tomorrow: tomorrow), items)
      }
    }
    var body: some View {
      Picker("Work view", selection: $studying) {
        Text("Assignments").tag(false)
        Text("Study plan").tag(true)
      }.pickerStyle(.segmented)
      if studying {
        StudySection(work: data.work)
      } else {
        assignments
      }
    }
    @ViewBuilder private var assignments: some View {
      @Bindable var store = s
      let today = data.due(s.date)
      let open = today.filter { !$0.finished }
      let totals = open.compactMap(\.estimate_minutes).map(String.init).joined(separator: " + ")
      let stats = typeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
      stats {
        stat(
          School.key(s.date) == School.key(s.now)
            ? "DUE TODAY" : "DUE " + School.format(s.date, "MMM d").uppercased(),
          "checkmark.circle", "\(open.count) " + (open.count == 1 ? "task" : "tasks"),
          "\(today.count - open.count) of \(today.count) done", 17,
          Double(today.count - open.count) / Double(max(1, today.count)))
        stat(
          "STUDY TIME", "timer", "\(open.minutes) min",
          totals.isEmpty ? "No estimates" : totals + " min", 15, nil)
      }
      Picker("Work", selection: $store.assignmentFilter) {
        Text("Open").tag("Upcoming")
        Text(School.key(s.date) == School.key(s.now) ? "Today" : School.format(s.date, "MMM d"))
          .tag("Today")
        Text("Done").tag("Done")
        Text("All").tag("All")
      }.pickerStyle(.segmented).padding(.vertical, 3)

      let sections = groups
      if sections.isEmpty {
        ContentUnavailableView("Nothing here", systemImage: "checkmark.circle")
      }
      LazyVStack(spacing: 10) {
        ForEach(sections.indices, id: \.self) { i in
          HStack {
            Text(sections[i].0).font(.nextBlock(.headline))
            Spacer()
            Text(sections[i].1.count == 1 ? "1 item" : "\(sections[i].1.count) items").font(
              .nextBlock(.caption)
            ).foregroundStyle(.secondary)
          }.padding(.top, 6)
          PhoneRows(data: data, tasks: sections[i].1)
        }
      }
    }
    func stat(
      _ label: String, _ icon: String, _ value: String, _ detail: String, _ index: Int,
      _ progress: Double?
    ) -> some View {
      let color = s.look.shade(index, scheme)
      return VStack(alignment: .leading, spacing: 7) {
        HStack {
          Text(label).font(.nextBlock(.caption2, weight: .bold)).tracking(1)
          Spacer()
          Image(systemName: icon)
        }
        Text(value).font(.nextBlock(size: 28, weight: .bold)).tracking(-1).minimumScaleFactor(0.7)
          .lineLimit(1)
        if let progress { ProgressView(value: progress).tint(color.contrast) }
        Spacer(minLength: 0)
        Text(detail).font(.nextBlock(.footnote)).lineLimit(1)
      }.frame(maxWidth: .infinity, minHeight: 102, alignment: .leading).padding(15)
        .foregroundStyle(color.contrast).tile(color, radius: 22)
    }
  }

  struct PhoneClasses: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    var body: some View {
      LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
        ForEach(data.courses.sorted { ($0.block ?? "~") < ($1.block ?? "~") }) { course in
          courseTile(course)
        }
      }
      if let meeting = data.nextClass(at: s.now) {
        let p = meeting.period
        let upcoming = School.key(meeting.start) == School.key(s.now)
          ? "Coming up" : "Coming up · " + School.format(meeting.start, "EEE, MMM d")
        Text(upcoming).font(.nextBlock(.headline)).frame(maxWidth: .infinity, alignment: .leading)
        let color = s.look.phoneColor(p, scheme)
        Button {
          s.open(.period(p, meeting.start))
        } label: {
          HStack {
            PhoneBadge(period: p)
            Text(p.block.flatMap { data.course($0)?.name } ?? data.name(p)).font(.nextBlock(.subheadline, weight: .bold))
            Spacer()
            Text(p.hours).font(.nextBlock(.caption))
          }
          .padding(14).foregroundStyle(color.contrast).tile(color)
        }.buttonStyle(Press())
      }
    }
    func classIcon(_ name: String) -> String {
      let rules = [
        ("bio", "leaf"), ("spanish", "globe.americas"), ("french", "globe.europe.africa"),
        ("math", "function"), ("geometry", "triangle"), ("computer", "terminal"),
        ("history", "building.columns"),
        ("music", "music.note"), ("chem", "flask"), ("physics", "atom"), ("art ", "paintpalette"),
      ]
      return rules.first { name.localizedCaseInsensitiveContains($0.0) }?.1 ?? "book.closed"
    }
    func courseTile(_ c: Course) -> some View {
      let index = "ABCDEFG".map(String.init).firstIndex(of: c.block ?? "") ?? 9
      let local = c.id.hasPrefix("local-")
      let color = local ? s.look.card(scheme) : s.look.phoneColor(4 + index, scheme)
      return Button {
        s.open(.course(c))
      } label: {
        VStack(alignment: .leading, spacing: 6) {
          HStack {
            Text(c.block?.nonempty ?? "–").font(.nextBlock(.subheadline, weight: .bold)).frame(width: 30, height: 30)
              .foregroundStyle(Color(rgb: "18392f"))
              .background(.white.opacity(0.66), in: RoundedRectangle(cornerRadius: 9))
            Spacer()
            Image(systemName: local ? "link.badge.plus" : classIcon(c.name))
          }
          Spacer(minLength: 0)
          Text(c.name)
            .font(.nextBlock(.headline)).lineLimit(2).minimumScaleFactor(0.8)
          Text(
            local
              ? "Link a class"
              : (c.block.flatMap { data.prefs.rooms?[$0]?.nonempty } ?? c.room ?? c.section
                ?? "View class")
          )
          .font(.nextBlock(.footnote)).lineLimit(1)
        }.frame(maxWidth: .infinity, minHeight: 92, alignment: .leading).padding(14)
          .foregroundStyle(color.contrast).tile(color, radius: 20)
          .overlay {
            if local {
              RoundedRectangle(cornerRadius: 20).stroke(
                .secondary, style: StrokeStyle(dash: [5, 5]))
            }
          }
      }.buttonStyle(Press())
    }
  }

  struct PhoneLunch: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    var body: some View {
      PhoneDates()
      let slots = data.day(s.date)?.slots ?? []
      let lunch = slots.first(where: \.lunch)
      if let lunch {
        LunchOrderPicker(data: data, date: s.date)
        let color = s.look.shade(14, scheme)
        Button {
          s.open(.period(lunch, s.date))
        } label: {
          HStack {
            Label(lunch.hours, systemImage: "clock").font(.nextBlock(.subheadline, weight: .bold))
            Spacer()
            Text(data.name(lunch)).lineLimit(1)
          }.font(.nextBlock(.subheadline)).padding(16).foregroundStyle(color.contrast).tile(color)
        }.buttonStyle(Press())
      }
      menu("north", "North Campus", 16)
      menu("south", "South Campus", 15)
      if let lunch, let p = slots.first(where: { $0.start >= lunch.end }) {
        let color = s.look.phoneColor(p, scheme)
        Button {
          s.open(.period(p, s.date))
        } label: {
          HStack {
            Label("Next up", systemImage: "arrow.right")
            Spacer()
            Text(data.name(p) + " · " + School.label(p.start)).font(.nextBlock(.subheadline, weight: .bold))
          }.font(.nextBlock(.subheadline)).padding(16).foregroundStyle(color.contrast).tile(color)
        }.buttonStyle(Press())
      }
    }
    func menu(_ id: String, _ name: String, _ index: Int) -> some View {
      let color = s.look.shade(index, scheme)
      let rows = data.menu(s.date, id)
      return VStack(alignment: .leading, spacing: 12) {
        HStack {
          Text(name).font(.nextBlock(.subheadline, weight: .bold))
          Spacer()
          Image(systemName: index == 16 ? "fork.knife" : "takeoutbag.and.cup.and.straw")
        }
        Text(rows.first ?? "No menu published").font(s.look.heading(26)).tracking(-0.8)
        if rows.count > 1 {
          Divider()
          ForEach(1..<rows.count, id: \.self) { i in
            HStack(alignment: .firstTextBaseline, spacing: 10) {
              Image(systemName: "leaf").font(.caption)
              Text(rows[i]).font(.nextBlock(.subheadline)).fixedSize(horizontal: false, vertical: true)
            }
          }
        }
      }.padding(19).frame(maxWidth: .infinity, alignment: .leading).foregroundStyle(color.contrast)
        .tile(color, radius: 24)
    }
  }
#endif
