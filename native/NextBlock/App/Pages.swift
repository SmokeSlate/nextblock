import SwiftUI

struct LunchOrderPicker: View {
  @Environment(Store.self) private var s
  let data: SchoolData
  let date: Date

  var body: some View {
    if let day = data.day(date), day.fixedLunchOrder != true, day.slots.contains(where: \.lunch) {
      let key = School.key(date)
      let order = data.prefs.lunchOrderDays?[key] ?? ""
      Picker("Lunch order for " + School.format(date, "MMM d"), selection: Binding(
        get: { order },
        set: { value in
          guard value != order else { return }
          let edit: [String: Any] = ["date": key, "order": value.isEmpty ? NSNull() : value]
          Task {
            await s.saveChanges("settings", "PATCH", ["lunchOrderEdit": edit], close: s.sheet != nil)
          }
        }
      )) {
        Text("Regular order").tag("")
        Text("Eat then meet").tag("eat_then_meet")
        Text("Meet then eat").tag("meet_then_eat")
      }.pickerStyle(.menu).disabled(s.busy || s.saving || s.preview)
    }
  }
}

struct MenuPair: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData, date: Date
  var compact = false
  var horizontal = false
  var body: some View {
    let layout =
      horizontal
      ? AnyLayout(HStackLayout(alignment: .top, spacing: 12)) : AnyLayout(VStackLayout(spacing: 12))
    if !compact { LunchOrderPicker(data: data, date: date) }
    layout {
      menu("north", "North Campus", 16)
      menu("south", "South Campus", 15)
    }
  }
  func menu(_ school: String, _ title: String, _ n: Int) -> some View {
    let rows = data.menu(date, school)
    return VStack(alignment: .leading, spacing: 10) {
      HStack {
        Image(systemName: "fork.knife").frame(width: 31, height: 31).foregroundStyle(.black)
          .tile(s.look.shade(n, .light), radius: 10)
        Text(title).font(.nextBlock(.headline))
      }
      if rows.isEmpty { Text("No menu published").foregroundStyle(.secondary) }
      ForEach(Array(rows.prefix(compact ? 2 : rows.count).enumerated()), id: \.offset) { i, row in
        Divider()
        Text(row).font(.nextBlock(.body, weight: i == 0 ? .semibold : .regular)).fixedSize(
          horizontal: false, vertical: true)
      }
      if compact && rows.count > 2 { Button("All items") { s.sheet = .meal(date) } }
    }.frame(maxWidth: .infinity, alignment: .leading).padding(16).tile(s.look.card(scheme))
  }
}
struct Lunch: View {
  @Environment(Store.self) var s
  let data: SchoolData
  var body: some View {
    @Bindable var store = s
    GeometryReader { geo in
      let wide = geo.size.width > 875
      VStack(spacing: 14) {
        HStack {
          Text("Lunch").font(s.look.heading(34))
          Spacer()
          Picker("View", selection: $store.look.weekLunch) {
            Text("Day").tag(false)
            Text("Week").tag(true)
          }.pickerStyle(.segmented).labelsHidden().frame(width: 135)
        }
        HStack {
          Button {
            s.choose(School.add(s.date, -7))
          } label: {
            Image(systemName: "chevron.left")
          }
          Spacer()
          Button(School.format(s.date, "EEEE, MMMM d")) { s.sheet = .calendar }
          Spacer()
          Button {
            s.choose(School.add(s.date, 7))
          } label: {
            Image(systemName: "chevron.right")
          }
        }.buttonStyle(.plain).font(.nextBlock(.headline))
        Strip(data: data)
        if s.look.weekLunch {
          ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
              ForEach(School.week(s.date).dropFirst().prefix(5), id: \.self) { day in
                Button(School.format(day, "EEEE, MMMM d") + "  →") {
                  s.choose(day)
                  s.look.weekLunch = false
                }
                .buttonStyle(Press()).font(.nextBlock(.title3, weight: .bold))
                MenuPair(data: data, date: day, horizontal: geo.size.width > 620)
              }
            }
          }
        } else if wide {
          HStack(alignment: .top, spacing: 14) {
            ScrollView { MenuPair(data: data, date: s.date, horizontal: true) }
            ScrollView { periods }.frame(width: geo.size.width * 0.32)
          }
        } else {
          ScrollView {
            MenuPair(data: data, date: s.date)
            periods
          }
        }
      }.padding()
        .animation(.easeInOut(duration: 0.2), value: s.look.weekLunch)
    }
  }
  var periods: some View {
    PeriodList(slots: data.day(s.date)?.slots ?? [], data: data, day: s.date)
  }
}
struct Classes: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData
  var body: some View {
    ScrollView {
      HStack {
        Text("Classes").font(s.look.heading(34))
        Spacer()
        Button {
          s.look.listClasses.toggle()
        } label: {
          Image(systemName: s.look.listClasses ? "square.grid.2x2" : "list.bullet")
            .contentTransition(.symbolEffect(.replace))
            .frame(width: 40, height: 40)
        }.accessibilityLabel("Change layout")
      }
      LazyVGrid(
        columns: [
          s.look.listClasses
            ? GridItem(.flexible()) : GridItem(.adaptive(minimum: 265), spacing: 13)
        ], spacing: 13
      ) {
        ForEach(data.courses.sorted { ($0.block ?? "~") < ($1.block ?? "~") }) { c in
          Button {
            s.open(.course(c))
          } label: {
            VStack(alignment: .leading, spacing: 10) {
              HStack {
                if let block = c.block?.nonempty {
                  Text(block).font(.nextBlock(.headline)).frame(width: 30, height: 30)
                    .tile(
                      s.look.shade(
                        4 + ("ABCDEFG".map(String.init).firstIndex(of: block) ?? 9), scheme),
                      radius: 10)
                }
                Text(c.name).font(.nextBlock(.title3, weight: .bold)).lineLimit(2)
                Spacer()
                Image(systemName: "chevron.right").font(.caption)
              }
              Text([c.section, c.room].compactMap { $0?.nonempty }.joined(separator: " · "))
                .foregroundStyle(.secondary)
              if !s.look.listClasses {
                let tasks = data.work.filter { $0.course_id == c.id && !$0.finished }
                Text(tasks.first?.title ?? "No upcoming work").lineLimit(1).font(.nextBlock(.callout))
              }
            }.padding(16).frame(maxWidth: .infinity, alignment: .leading).tile(s.look.card(scheme))
          }.buttonStyle(Press())
        }
      }
    }.padding()
      .animation(.smooth(duration: 0.25), value: s.look.listClasses)
      .refreshable { await s.reload() }
  }
}
struct Search: View {
  @Environment(Store.self) var s
  let data: SchoolData
  @State private var text = ""
  @FocusState private var focus: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Search").font(s.look.heading(34))
      TextField("Search assignments, tasks and classes", text: $text).textFieldStyle(.roundedBorder)
        .focused($focus)
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 10) {
          ForEach(
            data.courses.filter {
              text.isEmpty
                || [$0.name, $0.room ?? "", $0.block ?? ""].joined(separator: " ")
                  .localizedCaseInsensitiveContains(text)
            }
          ) { c in
            Button {
              focus = false
              s.open(.course(c))
            } label: {
              Label(c.name, systemImage: "book.closed").font(.nextBlock(.headline)).frame(
                maxWidth: .infinity, alignment: .leading
              ).padding(10)
            }.buttonStyle(Press())
            Divider()
          }
          ForEach(
            data.work.filter {
              text.isEmpty
                || [$0.title, $0.notes ?? "", data.subject($0)].joined(separator: " ")
                  .localizedCaseInsensitiveContains(text)
            }, id: \.key
          ) {
            WorkRow(item: $0, data: data)
          }
        }
      }
    }.padding().onAppear { focus = true }
  }
}
struct PhoneBackground: ViewModifier {
  @Environment(Store.self) private var store
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    #if os(iOS)
      if isPhone {
        let paper = store.look.paper(scheme)
        content
          .scrollContentBackground(.hidden)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(paper.ignoresSafeArea())
          .toolbarBackground(paper, for: .navigationBar)
          .foregroundStyle(store.look.ink(scheme))
      } else {
        content
      }
    #else
      content
    #endif
  }
}

struct ThemedForm<Content: View>: View {
  @Environment(Store.self) private var store
  @Environment(\.colorScheme) private var scheme
  @ViewBuilder let content: Content

  var body: some View {
    if isPhone {
      let look = store.look
      Form {
        content.listRowBackground(look.card(scheme))
      }
      .scrollContentBackground(.hidden)
      .background(look.paper(scheme).ignoresSafeArea())
      .tint(scheme == .dark ? look.accent.mix(with: .white, by: 0.36) : look.accent)
    } else {
      Form { content }
    }
  }
}

struct Detail: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  var detents: Set<PresentationDetent> {
    if isPhone, case .profile = item, !typeSize.isAccessibilitySize { return [.medium, .large] }
    if isPhone, case .calendar = item { return [.medium, .large] }
    return [.large]
  }
  @Environment(\.dismiss) var dismiss
  let item: Sheet, data: SchoolData
  var body: some View {
    NavigationStack {
      DetailContent(item: item, data: data)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
      #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
      #endif
    }
    #if os(macOS)
      .frame(width: 510, height: 590)
    #else
      .presentationDetents(detents).presentationDragIndicator(.visible)
    #endif
  }
}

struct DetailContent: View {
  @Environment(Store.self) var s
  @Environment(\.dismiss) var dismiss
  let item: Sheet, data: SchoolData

  var body: some View {
    Group {
      #if os(iOS)
        if isPhone, case .period(let p, let day) = item {
          PhoneClass(
            data: data, course: p.block.flatMap { data.course($0) }, period: p, day: day)
        } else if isPhone, case .course(let c) = item {
          PhoneClass(data: data, course: data.courses.first { $0.id == c.id } ?? c)
        } else {
          sharedContent
        }
      #else
        sharedContent
      #endif
    }
    .modifier(PhoneBackground())
  }
  @ViewBuilder var sharedContent: some View {
    switch item {
    #if NEXT_BLOCK_PUSH || os(iOS)
      case .schoolAlerts: SchoolNotices()
    #endif
    case .work(let work, let day): WorkEditor(item: work, day: day ?? s.date)
    case .calendar:
      DatePicker(
        "Choose a day",
        selection: Binding(
          get: { s.date },
          set: {
            s.choose($0)
            dismiss()
          }), displayedComponents: .date
      )
      .datePickerStyle(.graphical).padding()
    case .meal(let d):
      ScrollView { MenuPair(data: data, date: d).padding() }.navigationTitle(
        School.format(d, "EEE, MMM d"))
    case .period(let p, let day):
      let course = p.block.flatMap { data.course($0) }
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Text(data.name(p)).font(.nextBlock(.largeTitle, weight: .bold))
          Label(School.format(day, "EEE, MMM d") + " · " + p.hours, systemImage: "clock")
          if !data.room(p).isEmpty { Label(data.room(p), systemImage: "mappin") }
          if p.lunch { MenuPair(data: data, date: day) }
          if let course { courseBody(course) }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(20)
      }
    case .course(let c):
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          Text(c.name).font(.nextBlock(.title, weight: .bold))
          Text(
            [c.block, c.room, c.section].compactMap { $0?.nonempty }.joined(separator: " · "))
          courseBody(c)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(20)
      }
    case .connections:
      ThemedForm {
        Section("Next Block") {
          Text(data.person.email)
          Text("Updated " + School.format(data.updated, "MMM d · h:mm a"))
          if let message = data.person.syncError?.nonempty { Text(message) }
          Button("Refresh data") { Task { await s.reload() } }
        }
        Section("School accounts") {
          ForEach(["Google Classroom", "Canvas"], id: \.self) { name in
            let count = data.courses.filter {
              ($0.source ?? "").lowercased().contains(name == "Canvas" ? "canvas" : "classroom")
            }.count
            LabeledContent(name, value: "\(count) classes")
          }
          Link(
            "Manage connections in Next Block",
            destination: URL(string: API.origin + "#settings/connections")!)
          Text(
            "Manage Google, Apps Script and Canvas connections in the account linked to this email."
          ).font(.nextBlock(.caption))
        }
        Button("Sign out", role: .destructive) { s.logout() }
      }.formStyle(.grouped).navigationTitle("Connections")
    case .account: EditAccount(data: data)
    case .search: Search(data: data)
    case .profile, .settings, .appearance, .widgets, .setup:
      #if os(iOS)
        PhoneOptions(data: data, item: item)
      #else
        Options(data: data)
      #endif
    case .themes: ThemeEditor()
    }
  }
  func courseBody(_ c: Course) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      if let url = c.url?.secureURL { Link("Open class", destination: url) }
      if let meeting = data.upcomingMeetings(c.block, at: s.now).first {
        Label(
          "Meets " + School.format(meeting.start, "EEEE, MMM d"),
          systemImage: "calendar")
      }
      Divider()
      Text("Assignments").font(.nextBlock(.headline))
      let items = data.work.filter { $0.course_id == c.id }
      if items.isEmpty { Text("No assignments").foregroundStyle(.secondary) }
      ForEach(items, id: \.key) { WorkRow(item: $0, data: data) }
    }
  }
}
