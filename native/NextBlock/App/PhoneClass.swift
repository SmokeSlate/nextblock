#if os(iOS)
  import SwiftUI

  struct PhoneClass: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    let course: Course?
    var period: Period?
    var day: Date?
    private struct Editor: Identifiable { let id = UUID() }
    @State private var edit: Editor?
    var block: String? { School.validBlock(period?.block ?? course?.block) }
    var title: String {
      if let period { return data.name(period) }
      return course?.name ?? "Class"
    }
    var room: String {
      block.flatMap { data.prefs.rooms?[$0]?.nonempty } ?? course?.room ?? ""
    }
    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: 15) {
          if let period, let day {
            Text(title).font(s.look.heading(30))
            let fill = s.look.phoneColor(period, scheme)
            HStack {
              PhoneBadge(period: period)
              Text([room, period.hours].filter { !$0.isEmpty }.joined(separator: "  ·  ")).font(
                .nextBlock(.subheadline, weight: .bold))
              Spacer()
              if let start = School.instant(School.key(day), period.start),
                let end = School.instant(School.key(day), period.end), start <= s.now && end > s.now
              {
                Text("\(Int(ceil(end.timeIntervalSince(s.now)/60)))m left").font(.nextBlock(.caption, weight: .bold))
              }
            }.padding(13).foregroundStyle(fill.contrast).tile(fill)
            if period.lunch { MenuPair(data: data, date: day) }
            let tasks = data.due(day).filter {
              !$0.finished && (course == nil || $0.course_id == course?.id)
            }
            Text(
              "Due "
                + (School.key(day) == School.key(s.now) ? "today" : School.format(day, "MMM d"))
            ).font(.nextBlock(.headline))
            if tasks.isEmpty {
              Text("Nothing due").foregroundStyle(.secondary)
            } else {
              PhoneRows(data: data, tasks: tasks)
            }
            HStack {
              if let course {
                action("Open class", "book.closed", 14) { s.open(.course(course)) }
              }
              action("Add task", "plus", 15) { s.sheet = .work(nil, day: day) }
              if block != nil {
                action(course?.source == "manual" ? "Edit class" : "Edit block", "pencil", 16) { edit = Editor() }
              }
            }
          } else if let course {
            classDetail(course)
          }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(16)
      }
      .navigationTitle(period == nil ? "Class" : "")
      .sheet(item: $edit) { editor in
        let finish: (UUID?) -> Void = { owner in
          guard edit?.id == editor.id, owner == nil || owner == s.sheetID else { return }
          edit = nil
        }
        if let course, course.source == "manual" {
          ManualClassSettings(course: course, finish: finish)
        } else if let block { BlockSettings(data: data, block: block, finish: finish) }
      }
    }
    func action(_ title: String, _ icon: String, _ i: Int, _ perform: @escaping () -> Void)
      -> some View
    {
      let color = s.look.shade(i, scheme)
      return Button(action: perform) {
        VStack(spacing: 8) {
          Image(systemName: icon).font(.title3)
          Text(title).font(.nextBlock(.caption, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.75)
        }.frame(maxWidth: .infinity, minHeight: 74).foregroundStyle(color.contrast).tile(color)
      }.buttonStyle(Press())
    }
    @ViewBuilder func classDetail(_ c: Course) -> some View {
      let fill = s.look.phoneColor(
        ("ABCDEFG".map(String.init).firstIndex(of: block ?? "") ?? 9) + 4, scheme)
      HStack {
        VStack(alignment: .leading, spacing: 12) {
          Text(block.map { $0 + " BLOCK" } ?? "CLASS").font(.nextBlock(.caption, weight: .bold)).tracking(1.3)
          Text(title).font(.nextBlock(.title, weight: .bold)).tracking(-1)
          if !room.isEmpty { Label(room, systemImage: "mappin") }
        }
        Spacer()
        Rosette().frame(width: 85, height: 85)
      }.padding(18).foregroundStyle(fill.contrast).tile(fill, radius: 24)
      if block != nil || c.source == "manual" {
        let action = c.source == "manual" ? "Edit class" : (c.id.hasPrefix("local-") ? "Link a class" : "Edit block")
        Button(action, systemImage: "pencil") {
          edit = Editor()
        }
      }
      ClassActivity(course: c, data: data)
      let meetings = data.upcomingMeetings(block, at: s.now)
      if !meetings.isEmpty {
        Text("Next meetings").font(.nextBlock(.headline))
        VStack(spacing: 0) {
          ForEach(meetings) { meeting in
            Button {
              s.choose(meeting.start)
              s.showSection(.day)
            } label: {
              HStack {
                Label(School.format(meeting.start, "EEE, MMM d"), systemImage: "calendar")
                Spacer()
                Text(meeting.period.hours).foregroundStyle(.secondary)
              }.font(.nextBlock(.subheadline)).padding(14)
            }.buttonStyle(Press())
          }
        }.tile(s.look.card(scheme))
      }
      if let url = c.url?.secureURL { SchoolLink(title: "Open class", url: url) }
    }
  }

  private struct ClassActivity: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let course: Course
    let data: SchoolData
    @State private var showStream = false
    @State private var query = ""
    @State private var filter = ClassWorkFilter.open

    var body: some View {
      if course.source == "classroom" {
        Picker("Class activity", selection: $showStream) {
          Text("Work").tag(false)
          Text("Stream").tag(true)
        }.pickerStyle(.segmented)
      }
      if showStream {
        ClassStream(courseID: course.id)
      } else {
        work
      }
    }

    @ViewBuilder private var work: some View {
      let matches = filter.items(in: data.work, courseID: course.id, query: query, now: s.now)
      let groups = matches.dueGroups(now: s.now)
      HStack {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
        TextField("Search classwork", text: $query)
          .autocorrectionDisabled().submitLabel(.search)
        if !query.isEmpty {
          Button("Clear search", systemImage: "xmark.circle.fill") { query = "" }
            .labelStyle(.iconOnly).foregroundStyle(.secondary)
        }
      }.padding(12).tile(s.look.card(scheme))
      ScrollView(.horizontal) {
        HStack(spacing: 7) {
          ForEach(ClassWorkFilter.allCases, id: \.self) { choice in
            let selected = choice == filter
            Button {
              filter = choice
            } label: {
              Text(choice.rawValue).font(.nextBlock(.subheadline, weight: .semibold))
                .padding(.horizontal, 14).padding(.vertical, 10)
                .foregroundStyle(selected ? s.look.accent.contrast : s.look.ink(scheme))
                .background(selected ? s.look.accent : s.look.card(scheme), in: Capsule())
            }.buttonStyle(Press()).accessibilityAddTraits(selected ? .isSelected : [])
          }
        }
      }.scrollIndicators(.hidden)
      HStack {
        Text(matches.count == 1 ? "1 item" : "\(matches.count) items")
          .font(.nextBlock(.subheadline)).foregroundStyle(.secondary)
        Spacer()
        Button("Add task", systemImage: "plus") { s.sheet = .work(nil) }
      }
      if matches.isEmpty {
        VStack(spacing: 10) {
          Text(query.isEmpty ? "No work in this filter" : "No matching work")
            .foregroundStyle(.secondary)
          if filter != .all || !query.isEmpty {
            Button("Show all work") { query = ""; filter = .all }
          }
        }.frame(maxWidth: .infinity).padding(.vertical, 18).tile(s.look.card(scheme))
      }
      LazyVStack(alignment: .leading, spacing: 10) {
        ForEach(groups.indices, id: \.self) { index in
          Text(groups[index].0).font(.nextBlock(.headline))
          PhoneRows(data: data, tasks: groups[index].1)
        }
      }
    }
  }

  private struct ClassStream: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let courseID: String
    @State private var stream: ClassroomStream?
    @State private var error: String?
    @State private var revision = 0
    @State private var loading = false

    var body: some View {
      LazyVStack(alignment: .leading, spacing: 12) {
        HStack {
          Text("Classroom stream").font(.nextBlock(.headline))
          Spacer()
          if loading {
            ProgressView()
          } else {
            Button("Refresh stream", systemImage: "arrow.clockwise") { revision += 1 }
              .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
          }
        }
        if let error {
          Text(error).font(.nextBlock(.subheadline)).foregroundStyle(.secondary)
        }
        if let stream {
          let posts = stream.posts(for: courseID)
          if !stream.complete(for: courseID) {
            Text(posts.isEmpty ? "This class hasn't synced its stream yet." : "Some posts may be out of date.")
              .foregroundStyle(.secondary)
          } else if posts.isEmpty {
            Text("No posts yet").foregroundStyle(.secondary)
          }
          ForEach(posts) { post in
            VStack(alignment: .leading, spacing: 9) {
              Label(post.kind.capitalized, systemImage: icon(post.kind))
                .font(.nextBlock(.subheadline, weight: .semibold))
              if let date = School.due(post.postedAt) {
                Text(School.format(date, "MMM d, yyyy · h:mm a"))
                  .font(.nextBlock(.caption)).foregroundStyle(.secondary)
              }
              if !post.title.isEmpty { Text(post.title).font(.nextBlock(.headline)) }
              if !post.body.isEmpty { Text(linkedSchoolText(post.body)).tint(.blue).textSelection(.enabled) }
              ClassroomFiles(files: post.attachments)
              if let url = post.url?.secureURL, url.host == "classroom.google.com" {
                SchoolLink(title: "Open in Classroom", url: url).font(.nextBlock(.subheadline))
              }
            }.frame(maxWidth: .infinity, alignment: .leading).padding(15).tile(s.look.card(scheme))
          }
        }
      }
      .task(id: revision) {
        loading = true
        error = nil
        defer { loading = false }
        do {
          let result = try await s.classroomStream()
          try Task.checkCancellation()
          stream = result
        } catch Failure.server(403) {
          error = "Sign in again or use a token with Classroom stream access."
        } catch {
          if !Task.isCancelled { self.error = "Couldn't refresh the stream. Tap refresh to retry." }
        }
      }
    }

    private func icon(_ kind: String) -> String {
      switch kind {
      case "material": "doc.text"
      case "assignment": "checklist"
      default: "megaphone"
      }
    }
  }

  struct ManualClassSettings: View {
    @Environment(Store.self) private var s
    let course: Course
    let finish: (UUID?) -> Void
    @State private var name = ""
    @State private var room = ""
    @State private var block = ""

    var body: some View {
      NavigationStack {
        ThemedForm {
          TextField("Class name", text: $name)
          TextField("Room", text: $room)
          Picker("Block", selection: $block) {
            Text("Outside schedule").tag("")
            ForEach("ABCDEFG".map(String.init), id: \.self) { Text($0).tag($0) }
          }
          if let message = s.message { Text(message).foregroundStyle(.red) }
        }
        .modifier(PhoneBackground())
        .disabled(s.saving)
        .navigationTitle("Edit class").navigationBarTitleDisplayMode(.inline)
        .onAppear {
          name = course.name
          room = course.room ?? ""
          block = course.block ?? ""
        }
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { finish(nil) } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Save") { save() }.disabled(
              s.busy || s.saving || name.nonempty == nil || name.count > 100 || room.count > 100)
          }
        }
      }
    }

    func save() {
      guard let classes = s.data?.prefs.manualClasses, classes.contains(where: { $0.id == course.id }) else {
        s.message = "Refresh your classes and try again."
        return
      }
      var changes = ["id": course.id]
      if name != course.name { changes["name"] = name }
      if room != (course.room ?? "") { changes["room"] = room }
      if block != (course.block ?? "") { changes["block"] = block }
      guard changes.count > 1 else { finish(nil); return }
      let owner = s.sheetID
      Task {
        if await s.saveChanges("settings", "PATCH", ["manualClassEdits": [changes]], close: false) {
          finish(owner)
        }
      }
    }
  }

  struct BlockSettings: View {
    @Environment(Store.self) private var s
    let data: SchoolData, block: String
    let finish: (UUID?) -> Void
    @State private var name = ""
    @State private var room = ""
    @State private var courseID = ""
    @State private var original = ""
    @State private var initialPrefs: Preferences?
    var body: some View {
      NavigationStack {
        ThemedForm {
          Section("Block " + block) {
            TextField("Name", text: $name)
            TextField("Room", text: $room)
            if data.course(block)?.source != "manual", data.courses.filter({ $0.block == block }).count <= 1 {
              Picker("Linked class", selection: $courseID) {
                Text("None").tag("")
                ForEach(data.courses.filter { !$0.id.hasPrefix("local-") && $0.source != "manual" }) { c in
                  Text(c.name + (c.block?.nonempty.map { " · " + $0 } ?? "")).tag(c.id)
                }
              }
            }
          }
          if let message = s.message { Text(message).foregroundStyle(.red) }
        }
        .modifier(PhoneBackground())
        .disabled(s.saving)
        .navigationTitle("Edit block").navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { finish(nil) } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Save") { save() }.disabled(
              s.busy || s.saving || room.count > 100 || name.count > 100)
          }
        }
        .onAppear {
          guard initialPrefs == nil else { return }
          initialPrefs = data.prefs
          name = data.prefs.blockNames?[block] ?? ""
          room = data.prefs.rooms?[block] ?? ""
          if let c = data.course(block), !c.id.hasPrefix("local-"), c.source != "manual" {
            courseID = c.id
            original = c.id
          }
        }
      }
    }
    func save() {
      guard let initialPrefs else { return }
      let fields = initialPrefs.blockChanges(block, name: name, room: room, from: original, to: courseID)
      guard !fields.isEmpty else { finish(nil); return }
      let owner = s.sheetID
      Task {
        if await s.saveChanges("settings", "PATCH", fields, close: false) {
          finish(owner)
        }
      }
    }
  }
#endif
