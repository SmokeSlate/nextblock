#if os(iOS)
  import SwiftUI

  struct PhoneClass: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    let data: SchoolData
    let course: Course?
    var period: Period?
    var day: Date?
    var openCourse: ((Course) -> Void)? = nil
    @Environment(\.reduceAppMotion) private var reduceMotion
    @State private var arrived = false
    @State private var edit = false
    var block: String? { period?.block ?? course?.block }
    var title: String {
      if let period { return data.name(period) }
      return block.flatMap { data.prefs.blockNames?[$0]?.nonempty } ?? course?.name ?? "Class"
    }
    var room: String {
      block.flatMap { data.prefs.rooms?[$0]?.nonempty } ?? course?.room ?? ""
    }
    var meetings: [Day] {
      guard let block else { return [] }
      return Array(
        data.days.filter { day in
          day.date >= School.key(s.date)
            && day.slots.contains {
              $0.block == block && (School.instant(day.date, $0.end) ?? .distantPast) > s.now
            }
        }.prefix(3))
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
              if let course, let openCourse {
                action("Open class", "book.closed", 14) { openCourse(course) }
              }
              action("Add task", "plus", 15) { s.sheet = .work(nil) }
              if block != nil {
                action(course?.source == "manual" ? "Edit class" : "Edit block", "pencil", 16) { edit = true }
              }
            }
          } else if let course {
            classDetail(course)
          }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(16)
      }
      .offset(y: arrived || reduceMotion ? 0 : 80)
      .onAppear {
        guard !arrived else { return }
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.4)) { arrived = true }
      }
      .navigationTitle(period == nil ? "Class" : "")
      .presentationBackground(.ultraThinMaterial)
      .sheet(isPresented: $edit) {
        if let course, course.source == "manual" {
          ManualClassSettings(course: course)
        } else if let block { BlockSettings(data: data, block: block) }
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
          edit = true
        }
      }
      Text("Work").font(.nextBlock(.headline))
      let tasks = data.work.filter { $0.course_id == c.id }
      if !tasks.isEmpty { PhoneRows(data: data, tasks: tasks) }
      Button("Add task", systemImage: "plus") { s.sheet = .work(nil) }
      if !meetings.isEmpty {
        Text("Next meetings").font(.nextBlock(.headline))
        VStack(spacing: 0) {
          ForEach(meetings) { day in
            if let d = School.instant(day.date),
              let p = day.slots.first(where: { $0.block == block })
            {
              Button {
                s.choose(d)
                s.page = .day
                s.sheet = nil
              } label: {
                HStack {
                  Label(School.format(d, "EEE, MMM d"), systemImage: "calendar")
                  Spacer()
                  Text(p.hours).foregroundStyle(.secondary)
                }.font(.nextBlock(.subheadline)).padding(14)
              }.buttonStyle(Press())
            }
          }
        }.tile(s.look.card(scheme))
      }
      if let url = c.url?.secureURL { Link("Open class", destination: url) }
    }
  }

  struct ManualClassSettings: View {
    @Environment(Store.self) private var s
    @Environment(\.dismiss) private var dismiss
    let course: Course
    @State private var name = ""
    @State private var room = ""
    @State private var block = ""

    var body: some View {
      NavigationStack {
        Form {
          TextField("Class name", text: $name)
          TextField("Room", text: $room)
          Picker("Block", selection: $block) {
            Text("Outside schedule").tag("")
            ForEach("ABCDEFG".map(String.init), id: \.self) { Text($0).tag($0) }
          }
          if let message = s.message { Text(message).foregroundStyle(.red) }
        }
        .navigationTitle("Edit class").navigationBarTitleDisplayMode(.inline)
        .onAppear {
          name = course.name
          room = course.room ?? ""
          block = course.block ?? ""
        }
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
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
      let updated = classes.map { c in
        c.id == course.id
          ? ["id": c.id, "name": name, "room": room, "block": block]
          : ["id": c.id, "name": c.name, "room": c.room, "block": c.block]
      }
      Task {
        if await s.saveChanges("settings", "PATCH", ["manualClasses": updated], close: false) {
          dismiss()
          s.sheet = nil
        }
      }
    }
  }

  struct BlockSettings: View {
    @Environment(Store.self) private var s
    @Environment(\.dismiss) private var dismiss
    let data: SchoolData, block: String
    @State private var name = ""
    @State private var room = ""
    @State private var courseID = ""
    @State private var original = ""
    var body: some View {
      NavigationStack {
        Form {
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
        .navigationTitle("Edit block").navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Save") { save() }.disabled(
              s.busy || s.saving || room.count > 100 || name.count > 100)
          }
        }
        .onAppear {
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
      var fields: [String: Any] = [:]
      var rooms = data.prefs.rooms ?? [:]
      var names = data.prefs.blockNames ?? [:]
      rooms[block] = room
      names[block] = name
      fields["rooms"] = rooms
      fields["blockNames"] = names
      if original != courseID {
        var links = data.prefs.courseBlocks ?? [:]
        if !original.isEmpty { links[original] = "" }
        if !courseID.isEmpty { links[courseID] = block }
        fields["courseBlocks"] = links
      }
      Task {
        if await s.saveChanges("settings", "PATCH", fields, close: false) {
          dismiss()
          s.sheet = nil
        }
      }
    }
  }
#endif
