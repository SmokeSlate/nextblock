import SwiftUI

struct StudyBoard: Decodable {
  struct Course: Decodable, Identifiable { let id, name: String }
  struct Step: Decodable, Identifiable {
    let id, title: String
    let done: Bool
    let date: String?
    let minutes: Int?
  }
  struct Material: Decodable, Identifiable {
    let id, title: String
    let url: String?
  }
  struct Exam: Decodable, Identifiable {
    let id, title, course, kind: String
    let date: String?
    let steps: [Step]
    let materials: [Material]
    let matched: Bool
  }
  let courses: [Course]
  let exams: [Exam]
}

struct StudySection: View {
  @Environment(Store.self) private var store
  @State private var board: StudyBoard?
  @State private var busy = false
  @State private var error = ""
  @State private var adding = false
  @State private var course = ""
  @State private var title = ""
  @State private var kind = "Test"
  @State private var date = Date.now
  @State private var drafts = [String: String]()
  @State private var removing: StudyBoard.Exam?
  let work: [Work]

  func update(_ body: [String: String]? = nil) async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    do {
      board = try await store.study(body)
      error = ""
      if body?["action"] == "add" { adding = false; title = "" }
      if let id = body?["id"], body?["action"] == "step" { drafts[id] = "" }
    } catch { self.error = "Could not update the study plan. Check your connection or try again." }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack {
        Label("Tests & quizzes", systemImage: "book").font(.headline)
        Spacer()
        if busy { ProgressView() }
        Button(adding ? "Cancel" : "Add") { adding.toggle() }
      }
      if !error.isEmpty {
        Text(error).font(.caption)
        Button("Reload") { Task { await update() } }
      }
      if let board {
        if adding {
          if board.courses.isEmpty { Text("Add a class in Settings first.") }
          else {
            Picker("Class", selection: $course) {
              ForEach(board.courses) { Text($0.name).tag($0.id) }
            }.onAppear { if course.isEmpty { course = board.courses.first?.id ?? "" } }
            Picker("Type", selection: $kind) {
              Text("Test").tag("Test")
              Text("Quiz").tag("Quiz")
            }.pickerStyle(.segmented)
            TextField("Topic", text: $title).textFieldStyle(.roundedBorder)
            DatePicker("Date", selection: $date, in: Date.now..., displayedComponents: .date)
              .environment(\.timeZone, TimeZone(identifier: "America/New_York")!)
            Button("Save and plan") {
              Task { await update(["action":"add", "title":title, "course":course,
                                    "kind":kind, "date":School.key(date)]) }
            }.disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || course.isEmpty)
          }
        }
        if board.exams.isEmpty && !adding { Text("No upcoming tests or quizzes.").foregroundStyle(.secondary) }
        ForEach(board.exams) { exam in
          Divider()
          examView(exam)
        }
      }
    }
    .buttonStyle(.borderless).disabled(busy).padding()
    .background(.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 15))
    .task(id: work.map { $0.key + $0.dueText + String($0.finished) }) { await update() }
    .confirmationDialog("Remove this assessment and its plan?", isPresented: Binding(
      get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { exam in
      Button("Remove", role: .destructive) { Task { await update(["action":"remove","id":exam.id]) } }
    }
  }

  func examView(_ exam: StudyBoard.Exam) -> some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: 10) {
        if exam.date == nil {
          DatePicker("Test date", selection: $date, in: Date.now..., displayedComponents: .date)
          Button("Plan studying") { Task { await update(["action":"date","id":exam.id,"date":School.key(date)]) } }
        }
        ForEach(exam.steps) { step in
          Button {
            Task { await update(["action":"check","id":exam.id,"step":step.id,"done":String(!step.done)]) }
          } label: {
            Label {
              VStack(alignment: .leading) {
                Text(step.title).strikethrough(step.done)
                if let day = step.date, let minutes = step.minutes {
                  Text("\(day) · \(minutes) min").font(.caption)
                }
              }
            } icon: { Image(systemName: step.done ? "checkmark.square.fill" : "square") }
          }
        }
        HStack {
          TextField("New subtask", text: Binding(get: { drafts[exam.id] ?? "" }, set: { drafts[exam.id] = $0 })).textFieldStyle(.roundedBorder)
          Button("Add") {
            Task { await update(["action":"step","id":exam.id,"title":drafts[exam.id] ?? ""]) }
          }.disabled(drafts[exam.id, default: ""].isEmpty)
        }
        ForEach(exam.materials) { material in
          if let raw = material.url, let url = URL(string: raw), url.scheme == "https" {
            Link(material.title, destination: url)
          } else { Text(material.title) }
        }
        if exam.matched && exam.materials.isEmpty { Text("No matching posts found.") }
        Text("AI checks synced posts and assignments for this class on the school server.").font(.caption)
        Button(exam.matched ? "Refresh with AI" : "Find materials with AI") {
          Task { await update(["action":"match","id":exam.id]) }
        }
        Button("Remove from study plan", role: .destructive) { removing = exam }
      }.padding(.vertical, 8)
    } label: {
      VStack(alignment: .leading) {
        Text(exam.title).font(.headline)
        Text([exam.kind, exam.course, exam.date ?? "Set date"].joined(separator: " · ")).font(.caption)
        if let next = exam.steps.first(where: { !$0.done }), let day = next.date {
          Text("\(day) · \(next.title)").font(.subheadline)
        }
      }
    }
  }
}
