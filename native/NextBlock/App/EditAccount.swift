import SwiftUI

struct EditAccount: View {
  @Environment(Store.self) private var s
  let data: SchoolData
  @State private var original: Preferences
  @State private var originalName: String
  @State private var name: String
  @State private var grade: String
  @State private var lunch: String
  @State private var discoverable: Bool

  init(data: SchoolData) {
    self.data = data
    _original = State(initialValue: data.prefs)
    _originalName = State(initialValue: data.person.name ?? "")
    _name = State(initialValue: data.person.name ?? "")
    _grade = State(initialValue: data.prefs.grade ?? "")
    _lunch = State(initialValue: data.prefs.lunchVariant ?? "")
    _discoverable = State(initialValue: data.prefs.discoverable ?? false)
  }
  var body: some View {
    Form {
      Section("Profile") {
        Text(data.person.email).foregroundStyle(.secondary).textSelection(.enabled)
        TextField("Display name", text: $name)
        Picker("Grade", selection: $grade) {
          Text("Unspecified").tag("")
          ForEach(["9", "10", "11", "12"], id: \.self) { Text("Grade " + $0).tag($0) }
        }
        Picker("Lunch period", selection: $lunch) {
          Text("Use school schedule").tag("")
          Text("Later · Grades 9–10").tag("variant1")
          Text("Earlier · Grades 11–12").tag("variant2")
        }
        if data.person.studentVerified == true || data.prefs.discoverable == true {
          Toggle("Visible to verified classmates", isOn: $discoverable)
        }
      }
      Section {
        Button(s.saving ? "Saving…" : "Save changes") {
          var fields: [String: Any] = [:]
          if grade != (original.grade ?? "") { fields["grade"] = grade }
          if lunch != (original.lunchVariant ?? "") { fields["lunchVariant"] = lunch }
          let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
          if trimmed != originalName { fields["displayName"] = trimmed }
          if discoverable != (original.discoverable ?? false) {
            fields["discoverable"] = discoverable
          }
          guard !fields.isEmpty else { s.sheet = nil; return }
          Task { await s.saveChanges("settings", "PATCH", fields) }
        }.disabled(name.nonempty == nil || name.count > 80 || s.saving || s.busy)
        if let message = s.message { Text(message).font(.nextBlock(.footnote)).foregroundStyle(.red) }
      } footer: {
        Text("Account changes sync across devices. Appearance stays on this device.")
      }
      Section("App access") {
        Link("Access tokens and OAuth apps", destination: URL(string: API.origin + "#settings/access")!)
        Button("Connections") { s.sheet = .connections }
      }
    }.disabled(s.saving).formStyle(.grouped).navigationTitle("Account settings")
  }
}
