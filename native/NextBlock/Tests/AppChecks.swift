import Foundation
@testable import NextBlock

@main
struct AppChecks {
  @MainActor
  static func main() async throws {
    let original = Theme(name: "Morning", codes: Theme.palettes[0].codes)
    let renamed = Theme(name: "Afternoon", codes: original.codes)
    let other = Theme(name: "Night", codes: Theme.palettes[1].codes)
    precondition(renamed.saved(in: [original, other], replacing: original.name) == [other, renamed])

    let longTitle = String(repeating: "x", count: 301)
    precondition(WorkEditor.isValid(personal: false, title: longTitle, notes: "", estimate: "15"))
    precondition(!WorkEditor.isValid(personal: true, title: longTitle, notes: "", estimate: "15"))
    precondition(!WorkEditor.isValid(personal: false, title: longTitle, notes: "", estimate: "0"))

    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: url) }
    let store = Store(remember: false)
    store.data = Sample.school()
    try Data("previous widget".utf8).write(to: url)
    store.publish { snapshot in
      precondition(snapshot == nil)
      try WidgetSync.write(snapshot, to: url)
    }
    precondition(!FileManager.default.fileExists(atPath: url.path))
    store.busy = true
    let saved = await store.saveChanges("settings", "PATCH")
    precondition(!saved && !store.saving && store.message?.contains("Try saving again") == true)
    print("Theme, work editor, widget privacy and busy save checks passed.")
  }
}
