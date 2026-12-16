import Foundation
import Security
@testable import NextBlock

final class TestAlerts: AccountAlerts {
  var pending = ["Old assignment"]
  var delivered = ["Old course"]
  func removeAllPendingNotificationRequests() { pending.removeAll() }
  func removeAllDeliveredNotifications() { delivered.removeAll() }
}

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

    let task = Work(id: "a", title: "Study", due_date: "2026-11-10", due_time: "16:30", notes: "", estimate_minutes: 15)
    let estimateOnly = WorkEditor.changes(from: task, title: task.title, notes: "", done: false,
      remind: false, date: task.due_date, time: task.due_time, estimate: 30)
    precondition(estimateOnly.count == 1 && estimateOnly["estimate_minutes"] as? Int == 30)
    var latest: [String: Any] = ["done": true, "notify": true, "notes": "Added elsewhere"]
    latest.merge(estimateOnly) { _, new in new }
    precondition(latest["notes"] as? String == "Added elsewhere" && latest["done"] as? Bool == true && latest["notify"] as? Bool == true)
    let cleared = WorkEditor.changes(from: task, title: task.title, notes: "", done: false,
      remind: false, date: nil, time: nil, estimate: nil)
    precondition(cleared["due_date"] is NSNull && cleared["due_time"] is NSNull && cleared["estimate_minutes"] is NSNull)
    let prefs = Preferences(blockNames: ["A": "Latin"], rooms: ["A": "101", "B": "202"])
    precondition(prefs.blockChanges("A", name: "Latin", room: "101", from: "a", to: "b")
      == ["courseBlocks": ["a": "", "b": "A"]])
    precondition(prefs.blockChanges("A", name: "Latin", room: "", from: "a", to: "a")
      == ["rooms": ["A": ""]])
    let alerts = TestAlerts()
    Vault.clearAlerts(alerts)
    precondition(alerts.pending.isEmpty && alerts.delivered.isEmpty)
    let today = Date()
    let key = School.key(today)
    var calendar = Sample.school()
    calendar.days.removeAll { $0.date == key }
    calendar.meals.removeAll { $0.date == key }
    let day = Day(date: key, open: true, slots: [])
    let menus = ["north", "south"].map { Meal(date: key, school: $0, items: ["Soup"]) }
    for _ in 0..<2 { calendar.addSchedule(([day], menus)) }
    precondition(calendar.day(today) != nil && calendar.menu(today, "north") == ["Soup"])
    precondition(calendar.meals.filter { $0.date == key }.count == 2)
    calendar.courses = [Course(id: "first", name: "First", block: "A"), Course(id: "other", name: "Other", block: "B")]
    calendar.prefs.courseBlocks = ["first": ""]
    calendar.prepare()
    precondition(calendar.courses[0].block == nil && calendar.courses[1].block == "B")
    for invalid in ["", "AB", "H"] {
      precondition(prefs.blockChanges(invalid, name: "", room: "", from: "first", to: "other").isEmpty)
    }

    let friday = School.instant("2026-12-11", "15:00")!
    let morning = Period(label: "Study", start: "08:00", end: "09:00", type: "class", block: "B")
    let afternoon = Period(label: "Class", start: "14:00", end: "15:00", type: "class", block: "B")
    calendar.days = [
      Day(date: "2026-12-10", open: true, slots: [morning]),
      Day(date: "2026-12-11", open: true, slots: [morning, afternoon]),
      Day(date: "2026-12-12", open: false, slots: [])
    ]
    precondition(!calendar.coversUpcomingSchedule(at: friday))
    let next = (0...21).map { offset in
      Day(date: School.key(School.add(friday, offset)), open: offset == 3, slots: offset == 3 ? [morning] : [])
    }
    calendar.addSchedule((next, []))
    precondition(calendar.coversUpcomingSchedule(at: friday))
    precondition(calendar.upcomingMeetings("B", at: friday.addingTimeInterval(-60)).first?.period.id == afternoon.id)
    let monday = School.instant("2026-12-14", "08:00")!
    precondition(calendar.upcomingMeetings("B", at: friday).first?.start == monday)
    precondition(calendar.nextClass(at: friday)?.start == monday)
    precondition(calendar.nextClass(at: friday.addingTimeInterval(-3600))?.start == monday)
    precondition(calendar.nextClass(at: friday.addingTimeInterval(-3660))?.period.id == afternoon.id)
    calendar.prefs.blockNames = ["B": "Science"]
    precondition(calendar.course("B")?.name == "Other" && calendar.name(morning) == "Science")
    precondition(School.dueLabel(friday, now: friday) == "Due today")
    precondition(School.dueLabel(monday, now: friday) == "Due Dec 14")
    precondition(Sheet.work(nil, day: monday).id != Sheet.work(nil, day: friday).id)
    let preview = WickScheduleResolver.resolve(snapshot: calendar.snapshot("Evergreen"), at: friday)
    precondition(preview.mode == .nextDay && preview.activeSlot?.startDate == monday)
    let cache = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: cache) }
    for name in ["wc_v1_tasks.json", "wc_v1_courses.json.tmp", "other.json", "school.sealed"] {
      try Data("fixture".utf8).write(to: cache.appendingPathComponent(name))
    }
    var keys = Set<String>()
    for pass in 1...2 {
      try Vault.retireLegacyStorage(bundleID: "test.bundle", directory: cache) { query in
        precondition(query[kSecAttrService as String] as? String == "test.bundle.microsoft.maui.essentials.preferences")
        keys.insert(query[kSecAttrAccount as String] as! String)
        return pass == 1 ? errSecSuccess : errSecItemNotFound
      }
    }
    precondition(keys == ["wickcentral.apiToken","wickcentral.oauthAccess","wickcentral.oauthRefresh","wickcentral.oauthExpiresAt"])
    let remaining = try FileManager.default.contentsOfDirectory(atPath: cache.path).sorted()
    precondition(remaining == ["other.json","school.sealed"])

    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: url) }
    let store = Store(remember: false)
    store.sheet = .work(nil)
    let oldDraft = store.sheetID
    store.sheet = nil
    store.sheet = .work(nil)
    store.closeSheet(oldDraft)
    precondition(store.sheet != nil && store.sheetID != oldDraft)
    store.closeSheet(store.sheetID)
    precondition(store.sheet == nil)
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
    print("Theme, concurrent work edits, upgrade cleanup, widget privacy and busy save checks passed.")
  }
}
