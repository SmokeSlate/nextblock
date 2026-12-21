import SwiftUI

private let linkDetector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

func linkedSchoolText(_ text: String) -> AttributedString {
  var result = AttributedString(text)
  let range = NSRange(text.startIndex..., in: text)
  for match in linkDetector?.matches(in: text, range: range) ?? [] {
    guard let url = match.url, url.isWebLink, let span = Range(match.range, in: result) else { continue }
    result[span].link = url
    result[span].underlineStyle = .single
  }
  return result
}

struct LinkedSchoolText: View {
  private let content: AttributedString

  init(_ text: String) {
    content = linkedSchoolText(text)
  }

  var body: some View {
    Text(content).tint(.blue).textSelection(.enabled)
  }
}

struct SchoolLink: View {
  let title: String
  let url: URL
  var attachment = false

  var body: some View {
    Link(destination: url) {
      HStack(spacing: 10) {
        if attachment { Image(systemName: "paperclip") }
        VStack(alignment: .leading, spacing: 3) {
          Text(title).fontWeight(.semibold).multilineTextAlignment(.leading)
          if attachment, let host = url.host {
            Text(host).font(.caption).foregroundStyle(Color.secondary)
          }
        }
        Spacer(minLength: 0)
        Image(systemName: "arrow.up.right").font(.footnote.bold()).accessibilityHidden(true)
      }
      .foregroundStyle(Color.blue)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.borderless)
  }
}

struct ClassroomFiles: View {
  let files: [ClassroomAttachment]?

  var body: some View {
    ForEach(files ?? []) { file in
      if let url = file.destination {
        SchoolLink(title: file.title, url: url, attachment: true)
      }
    }
  }
}

struct AddTask: View {
  @Environment(Store.self) var s
  var compact = false
  var body: some View {
    Button {
      s.sheet = .work(nil)
    } label: {
      HStack(spacing: 5) {
        Image(systemName: "plus")
        if !compact { Text("Add task").lineLimit(1).minimumScaleFactor(0.8) }
      }.font(.nextBlock(size: 14, weight: .semibold)).padding(.horizontal, 11)
        .frame(minWidth: 40, minHeight: 40)
        .foregroundStyle(s.look.accent.contrast).tile(s.look.accent, radius: 11)
    }.buttonStyle(Press()).accessibilityLabel("Add task")
  }
}
struct WorkRow: View {
  @Environment(Store.self) var s
  @State private var updating = false
  let item: Work, data: SchoolData
  var body: some View {
    HStack(spacing: 12) {
      Button {
        updating = true
        Task {
          await s.toggle(item)
          updating = false
        }
      } label: {
        Image(
          systemName: item.finished
            ? "checkmark.square.fill" : item.canToggle ? "square" : "book.closed"
        )
        .font(.nextBlock(size: 21)).frame(width: 27, height: 40)
        .contentTransition(.symbolEffect(.replace))
        .opacity(updating ? 0 : 1)
        .overlay { if updating { ProgressView().controlSize(.small) } }
      }.buttonStyle(Press()).disabled(!item.canToggle || updating || s.saving || (s.busy && !item.personal))
        .accessibilityLabel(
          !item.canToggle ? "Assignment" : item.finished ? "Mark incomplete" : "Mark complete")
      Button {
        s.sheet = .work(item)
      } label: {
        HStack {
          VStack(alignment: .leading, spacing: 5) {
            Text(item.title).font(.nextBlock(size: 15, weight: .semibold)).strikethrough(item.finished)
              .lineLimit(2)
            Text(
              [data.subject(item), item.dueText, item.estimate_minutes.map { "\($0) min" }]
                .compactMap { $0 }.joined(separator: " · ")
            )
            .font(.nextBlock(size: 13)).foregroundStyle(.secondary).lineLimit(3)
          }
          Spacer(minLength: 0)
          Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
        }.frame(maxWidth: .infinity, alignment: .leading)
      }.buttonStyle(Press())
    }.padding(.vertical, s.look.compact ? 6 : 12).opacity(item.finished ? 0.6 : 1)
      .animation(.easeOut(duration: 0.18), value: item.finished)
      .transition(.opacity)
  }
}
struct Assignments: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData
  var body: some View {
    @Bindable var store = s
    let items = data.work.filter { w in
      if s.assignmentFilter == "Upcoming" {
        return !w.finished || w.deadline.map(School.key) == School.key(s.date)
      }
      let day = School.add(s.date, s.assignmentFilter == "Today" ? 0 : 1)
      return w.deadline.map(School.key) == School.key(day)
    }.sorted { !$0.finished && $1.finished }
    let left = items.filter { !$0.finished }
    let minutes = left.compactMap(\.estimate_minutes).reduce(0, +)
    VStack(alignment: .leading, spacing: 13) {
      HStack {
        Text("Assignments").font(.nextBlock(size: 23, weight: .semibold)).tracking(-0.7)
        Spacer()
        Text("\(left.count) left").font(.nextBlock(.caption, weight: .bold)).padding(6).tile(
          .secondary.opacity(0.12), radius: 8
        )
        .contentTransition(.numericText(value: Double(left.count)))
      }
      ProgressView(value: Double(items.count - left.count), total: Double(max(1, items.count)))
      Picker("Due", selection: $store.assignmentFilter) {
        Text("Upcoming").tag("Upcoming")
        Text(School.key(s.date) == School.key(.now) ? "Today" : School.format(s.date, "MMM d")).tag(
          "Today")
        Text(
          School.key(s.date) == School.key(.now)
            ? "Tomorrow" : School.format(School.add(s.date, 1), "MMM d")
        ).tag("Tomorrow")
      }.labelsHidden().pickerStyle(.segmented)
      ScrollView {
        LazyVStack(spacing: 0) {
          ForEach(items, id: \.key) { w in
            WorkRow(item: w, data: data)
            Divider()
          }
          if items.isEmpty { Text("All clear").padding().foregroundStyle(.secondary) }
        }
      }.frame(minHeight: 230)
      Divider()
      HStack {
        Text("\(items.count-left.count) done" + (minutes > 0 ? " · \(minutes) min left" : ""))
          .foregroundStyle(.secondary)
        Spacer()
        Button("All work  →") {
          s.assignmentFilter = "Upcoming"
          s.page = .work
        }.buttonStyle(Press())
      }.font(.nextBlock(.callout))
    }.padding(18).tile(s.look.card(scheme), radius: 21)
      .animation(.smooth(duration: 0.22), value: left.count)
      .animation(.easeInOut(duration: 0.18), value: s.assignmentFilter)
  }
}
struct WorkPage: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData
  @State private var filter = "Open"
  var body: some View {
    let rows = data.work.filter { w in
      if filter == "Today" { return w.deadline.map(School.key) == School.key(s.date) }
      return filter == "All" || (w.finished == (filter == "Done"))
    }
    let groups = Dictionary(grouping: rows) { w in
      s.look.byClass ? data.subject(w) : (w.deadline.map(School.key) ?? "No date")
    }
    VStack(spacing: 15) {
      HStack {
        Text("Work").font(s.look.heading(34))
        Spacer()
        Button {
          s.look.byClass.toggle()
        } label: {
          Label(s.look.byClass ? "By class" : "By date", systemImage: "arrow.up.arrow.down")
        }.buttonStyle(.plain)
        AddTask()
      }
      Picker("Filter", selection: $filter) {
        ForEach(["Open", "Today", "Done", "All"], id: \.self) { key in
          Text(key == "Today" ? School.format(s.date, "MMM d") : key).tag(key)
        }
      }
      .pickerStyle(.segmented).labelsHidden()
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 14) {
          ForEach(groups.keys.sorted(), id: \.self) { key in
            Text(
              s.look.byClass
                ? key : School.instant(key).map { School.format($0, "EEEE, MMMM d") } ?? key
            ).font(.nextBlock(.headline))
            VStack(spacing: 0) {
              ForEach(groups[key] ?? [], id: \.key) {
                WorkRow(item: $0, data: data)
                Divider()
              }
            }.padding(.horizontal, 15).tile(s.look.card(scheme))
          }
          if rows.isEmpty { ContentUnavailableView("All clear", systemImage: "checkmark.circle") }
        }
      }
      .animation(.smooth(duration: 0.22), value: rows.map(\.key))
      .animation(.easeOut(duration: 0.18), value: s.look.byClass)
      .refreshable { await s.reload() }
    }.padding().onAppear { if s.assignmentFilter == "Today" { filter = "Today" } }
  }
}
struct WorkEditor: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.colorScheme) private var scheme
  @Environment(Store.self) var s
  let item: Work?
  @State private var title: String
  @State private var notes: String
  @State private var due: Date
  @State private var dated: Bool
  @State private var timed: Bool
  @State private var remind: Bool
  @State private var estimate: String
  @State private var done: Bool
  @State private var confirm = false
  init(item: Work?, day: Date) {
    self.item = item
    _title = State(initialValue: item?.title ?? "")
    _notes = State(initialValue: item?.notes ?? "")
    _due = State(initialValue: item?.deadline ?? School.instant(School.key(day), "16:00") ?? day)
    _dated = State(initialValue: item == nil || item?.deadline != nil)
    _remind = State(initialValue: item?.notify == true)
    _timed = State(initialValue: item?.due_time != nil)
    _estimate = State(initialValue: item?.estimate_minutes.map(String.init) ?? "")
    _done = State(initialValue: item?.finished ?? false)
  }
  var personal: Bool { item?.personal ?? true }
  var valid: Bool {
    Self.isValid(personal: personal, title: title, notes: notes, estimate: estimate)
  }
  static func isValid(personal: Bool, title: String, notes: String, estimate: String) -> Bool {
    (!personal || (title.nonempty != nil && title.count <= 300 && notes.count <= 2000))
      && (estimate.isEmpty || (1...1440).contains(Int(estimate) ?? 0))
  }
  var body: some View {
    ThemedForm {
      if personal {
        if isPhone {
          Section {
            taskTile
              .listRowInsets(EdgeInsets(top: 16, leading: 18, bottom: 16, trailing: 18))
              .listRowBackground(s.look.shade(14, scheme))
          }
        } else {
          Section {
            TextField("Task name", text: $title, axis: .vertical).font(.nextBlock(.title3, weight: .bold))
            TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...8)
          }
        }
        Section("Deadline · Eastern time") {
          deadlineRow("Due date", enabled: $dated, components: .date)
          if dated {
            deadlineRow("Due time", enabled: $timed, components: .hourAndMinute)
            Toggle("Browser reminder", isOn: $remind)
            if remind {
              Text("On the due date, alerts go to browsers where you turned on notifications at nextblock.fyi in Settings → App & notifications.")
                .font(.nextBlock(.footnote)).foregroundStyle(.secondary)
            }
          }
        }
      } else if let item {
        Section {
          if isPhone {
            Label(s.data?.subject(item) ?? "Assignment", systemImage: "book.closed").font(
              .nextBlock(.subheadline, weight: .bold))
          }
          Text(item.title).font(.nextBlock(.title2, weight: .bold))
          Text(item.dueText).foregroundStyle(.secondary)
        }.listRowBackground(isPhone ? s.look.shade(17, scheme) : nil)
          .foregroundStyle(isPhone ? s.look.shade(17, scheme).readableInk : s.look.ink(scheme))
        Section("Instructions") {
          if let detail = item.description?.nonempty { LinkedSchoolText(detail) }
          ClassroomFiles(files: item.attachments)
          if let url = item.url?.secureURL { SchoolLink(title: "Open assignment", url: url) }
          if item.canToggle {
            Button(item.finished ? "Mark incomplete" : "Mark complete") {
              Task {
                await s.saveChanges(
                  item.endpoint + "/completion", "PATCH", ["done": !item.finished])
              }
            }
          }
        }
      }
      Section("Time estimate") {
        VStack(spacing: 12) {
          if isPhone {
            presets
            Divider()
          }
          HStack(spacing: 12) {
            TextField("", text: $estimate)
              .overlay(alignment: .leading) {
                if estimate.isEmpty { hint("Minutes", .primary) }
              }
              #if os(iOS)
                .keyboardType(.numberPad)
              #endif
              .accessibilityLabel("Minutes")
            Text("min").foregroundStyle(.secondary)
            if !estimate.isEmpty {
              Button("Clear") { estimate = "" }.buttonStyle(.borderless)
            }
          }.frame(minHeight: isPhone ? 32 : nil)
          if !estimate.isEmpty && !(1...1440).contains(Int(estimate) ?? 0) {
            Text("Enter 1 to 1440 minutes.").foregroundStyle(.red)
          }
        }.padding(.vertical, isPhone ? 4 : 0)
      }
      if personal { Section { Toggle("Completed", isOn: $done) } }
      if isPhone {
        Section {
          VStack(spacing: 10) {
            Button {
              save()
            } label: {
              Label(item == nil ? "Add task" : "Save changes", systemImage: "checkmark")
                .font(.nextBlock(.headline)).frame(maxWidth: .infinity).padding(.vertical, 15)
                .foregroundStyle(s.look.accent.readableInk)
                .background(s.look.accent, in: Capsule())
            }.disabled(!valid || (s.busy && !personal) || s.saving).buttonStyle(Press())
            if let item, personal { deleteButton(item) }
          }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        }
      } else if let item, personal {
        deleteButton(item)
      }
      if let message = s.message { Text(message).foregroundStyle(.red) }
    }
    .formStyle(.grouped)
    #if os(iOS)
      .listSectionSpacing(isPhone ? .custom(18) : .default)
      .scrollDismissesKeyboard(.interactively)
    #endif
    .animation(.smooth(duration: 0.21), value: dated)
    .animation(.smooth(duration: 0.21), value: timed)
    .navigationTitle(personal ? item == nil ? "Add task" : "Edit task" : "Assignment")
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button {
          save()
        } label: {
          if s.saving { ProgressView().controlSize(.small) } else { Text("Save") }
        }.accessibilityLabel("Save").disabled(!valid || (s.busy && !personal) || s.saving)
      }
    }
  }
  private var taskTile: some View {
    let ink = s.look.shade(14, scheme).readableInk
    return VStack(alignment: .leading, spacing: 13) {
      Label("PERSONAL TASK", systemImage: done ? "checkmark.circle.fill" : "circle")
        .font(.nextBlock(.caption, weight: .bold)).tracking(1)
      TextField("", text: $title, axis: .vertical)
        .accessibilityLabel("Task name")
        .overlay(alignment: .topLeading) {
          if title.isEmpty { hint("Task name", ink) }
        }.font(.nextBlock(.title3, weight: .bold))
      Rectangle().fill(ink.opacity(0.18)).frame(height: 1)
      TextField("", text: $notes, axis: .vertical)
        .accessibilityLabel("Notes").lineLimit(2...8)
        .overlay(alignment: .topLeading) {
          if notes.isEmpty { hint("Notes", ink) }
        }
    }.textFieldStyle(.plain).foregroundStyle(ink).tint(ink)
  }
  private func hint(_ text: String, _ ink: Color) -> some View {
    Text(text).foregroundStyle(ink.opacity(0.82)).allowsHitTesting(false).accessibilityHidden(true)
  }
  private func deadlineRow(
    _ label: String, enabled: Binding<Bool>, components: DatePickerComponents
  ) -> some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 16) {
        Text(label).fixedSize()
        Spacer(minLength: 0)
        if enabled.wrappedValue {
          DatePicker(label, selection: $due, displayedComponents: components).labelsHidden()
            .fixedSize()
        }
        Toggle(label, isOn: enabled).labelsHidden().fixedSize()
      }
      VStack(alignment: .leading, spacing: 10) {
        Toggle(label, isOn: enabled)
        if enabled.wrappedValue {
          DatePicker(label, selection: $due, displayedComponents: components).labelsHidden()
        }
      }
    }
  }
  private var presets: some View {
    LazyVGrid(
      columns: Array(
        repeating: GridItem(.flexible(minimum: 0), spacing: 7),
        count: typeSize >= .xxxLarge ? 3 : 5), spacing: 7
    ) {
      ForEach([10, 15, 20, 30, 45], id: \.self) { value in
        let selected = estimate == String(value)
        let color = selected ? s.look.accent : Color.primary.opacity(0.075)
        Button {
          estimate = String(value)
        } label: {
          Text("\(value)m").font(.nextBlock(.subheadline, weight: .semibold)).lineLimit(1).minimumScaleFactor(
            0.8
          )
          .frame(maxWidth: .infinity, minHeight: 44)
          .foregroundStyle(selected ? s.look.accent.readableInk : Color.primary)
          .tile(color, radius: 13)
        }.buttonStyle(Press()).accessibilityLabel("\(value) minutes")
          .accessibilityAddTraits(selected ? .isSelected : [])
      }
    }
  }
  private func deleteButton(_ item: Work) -> some View {
    Button(role: .destructive) {
      confirm = true
    } label: {
      Label("Delete task", systemImage: "trash").frame(minHeight: 44)
    }.buttonStyle(.borderless).foregroundStyle(.red)
      .confirmationDialog(
        "Delete \(item.title)?", isPresented: $confirm, titleVisibility: .visible
      ) {
        Button("Delete task", role: .destructive) {
          Task { await s.saveChanges(item.endpoint, "DELETE") }
        }
        Button("Keep task", role: .cancel) {}
      }
  }
  static func changes(
    from original: Work?, title: String, notes: String, done: Bool, remind: Bool,
    date: String?, time: String?, estimate: Int?
  ) -> [String: Any] {
    var body: [String: Any] = [:]
    if original?.estimate_minutes != estimate {
      body["estimate_minutes"] = estimate.map { $0 as Any } ?? NSNull()
    }
    guard original?.personal ?? true else { return body }
    if original?.title != title { body["title"] = title.trimmingCharacters(in: .whitespacesAndNewlines) }
    if (original?.notes ?? "") != notes { body["notes"] = notes }
    if (original?.done ?? false) != done { body["done"] = done }
    let notify = date != nil && remind
    if (original?.notify ?? false) != notify { body["notify"] = notify }
    if original?.due_date != date { body["due_date"] = date.map { $0 as Any } ?? NSNull() }
    let dueTime = date == nil ? nil : time
    if original?.due_time != dueTime { body["due_time"] = dueTime.map { $0 as Any } ?? NSNull() }
    return body
  }
  func save() {
    let body = Self.changes(
      from: item, title: title, notes: notes, done: done, remind: remind,
      date: dated ? School.key(due) : nil,
      time: dated && timed ? School.format(due, "HH:mm") : nil, estimate: Int(estimate))
    guard !body.isEmpty else { s.sheet = nil; return }
    let path = (item?.endpoint ?? "tasks") + (personal ? "" : "/estimate")
    Task { await s.saveChanges(path, item == nil ? "POST" : "PATCH", body) }
  }
}

extension Color {
  // Use the tile's luminance even when the system appearance is dark.
  fileprivate var readableInk: Color {
    let rgb = Int(hex, radix: 16) ?? 0
    func linear(_ byte: Int) -> Double {
      let c = Double(byte & 255) / 255
      return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    let l = 0.2126 * linear(rgb >> 16) + 0.7152 * linear(rgb >> 8) + 0.0722 * linear(rgb)
    if l > 0.35 { return Color(rgb: "142C29") }
    return l > 0.179 ? .black : .white
  }
}
