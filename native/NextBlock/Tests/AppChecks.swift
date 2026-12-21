import Foundation
import Security
import SwiftUI
@testable import NextBlock

final class TestAlerts: AccountAlerts {
  var pending = ["Old assignment"]
  var delivered = ["Old course"]
  func removeAllPendingNotificationRequests() { pending.removeAll() }
  func removeAllDeliveredNotifications() { delivered.removeAll() }
}

@main
struct AppChecks {
  static func checkDayGestures() {
    func swipe(_ x: CGFloat, _ y: CGFloat) -> DayGesture? {
      DayGesture.swipe(CGSize(width: x, height: y))
    }
    precondition(swipe(-40, 0) == .previous)
    precondition(swipe(40, -10) == .next)
    precondition(swipe(-39, 0) == nil)
    precondition(swipe(0, 120) == nil)
    precondition(swipe(-60, 55) == nil)
    precondition(swipe(80, -120) == nil)

    let today = School.instant("2026-09-14")!
    for (before, after) in [
      ("2026-03-07", "2026-03-08"), ("2026-11-01", "2026-11-02"),
      ("2026-12-31", "2027-01-01"), ("2028-02-28", "2028-02-29"),
    ] {
      let first = School.instant(before)!, second = School.instant(after)!
      precondition(DayGesture.previous.destination(from: second, today: today) == first)
      precondition(DayGesture.next.destination(from: first, today: today) == second)
      precondition(DayGesture.today.destination(from: first, today: today) == today)
    }
    precondition(DayGesture.today.destination(from: today, today: today) == today)
  }

  static func checkClassActivity() throws {
    let now = School.instant("2026-09-22", "17:00")!
    let work = [
      Work(id: "late", title: "Read", course_id: "lit", due_at: "2026-09-22T20:00:00Z"),
      Work(id: "today", title: "Essay", course_id: "lit", due_at: "2026-09-23T01:00:00Z"),
      Work(id: "next", title: "Quiz", course_id: "lit", due_date: "2026-09-23", description: "Poetry"),
      Work(id: "done", title: "Read", course_id: "lit", state: "TURNED_IN", due_date: "2026-09-23"),
      Work(id: "none", title: "Review", course_id: "lit", notes: "Poetry"),
      Work(id: "other", title: "Poetry", course_id: "other", due_date: "2026-09-23"),
      Work(id: "personal", title: "Poetry"),
    ]
    func ids(_ filter: ClassWorkFilter, _ search: String = "") -> [String] {
      filter.items(in: work, courseID: "lit", query: search, now: now).map(\.id)
    }
    precondition(ids(.open) == ["late", "today", "next", "none"])
    precondition(ids(.today) == ["late", "today"])
    precondition(ids(.tomorrow, " POETRY ") == ["next"])
    precondition(ids(.undated) == ["none"])
    precondition(ids(.overdue) == ["late"])
    precondition(ids(.done) == ["done"])
    precondition(ids(.all, "read") == ["late", "done"])
    precondition(ids(.all, "poetry") == ["next", "none"])

    let response = """
      {"data":[
        {"id":"1","courseId":"lit","kind":"announcement","postedAt":"2026-09-22T12:00:00Z",
         "title":"","body":"Class update","attachments":[{"title":"Read","url":"https://example.org/read"}],"url":null,"dismissed":true},
        {"id":"2","courseId":"other","kind":"material","postedAt":"2026-09-21T12:00:00Z",
         "title":"Book","body":""}],
       "feeds":[{"courseId":"lit","kind":"announcement"},{"courseId":"lit","kind":"material"},
                {"courseId":"lit","kind":"assignment"},{"courseId":"other","kind":"material"}]}
      """
    let stream = try JSONDecoder().decode(ClassroomStream.self, from: Data(response.utf8))
    precondition(stream.posts(for: "lit").map(\.id) == ["1"])
    precondition(stream.data.first?.attachments?.first?.destination?.path == "/read")
    precondition(stream.complete(for: "lit") && !stream.complete(for: "other"))
  }

  @MainActor
  static func main() async throws {
    checkDayGestures()
    let linked = linkedSchoolText("Read 📚 https://example.org/notes. Then https://example.org/quiz")
    precondition(linked.runs.compactMap { $0.link?.path } == ["/notes", "/quiz"])
    precondition(linked.runs.allSatisfy { ($0.link != nil) == ($0.underlineStyle == .single) })
    let json = #"{"id":"1","title":"Quiz","attachments":[{"title":"Read","url":"https://example.org/file"}]}"#
    let quiz = try JSONDecoder().decode(Work.self, from: Data(json.utf8))
    precondition(quiz.attachments?.first?.destination?.path == "/file")
    precondition(ClassroomAttachment(title: "Bad", url: "javascript:alert(1)").destination == nil)
    try checkClassActivity()
    let original = Theme(name: "Morning", codes: Theme.palettes[0].codes)
    let renamed = Theme(name: "Afternoon", codes: original.codes)
    let other = Theme(name: "Night", codes: Theme.palettes[1].codes)
    precondition(renamed.saved(in: [original, other], replacing: original.name) == [other, renamed])

    let longTitle = String(repeating: "x", count: 301)
    precondition(WorkEditor.isValid(personal: false, title: longTitle, notes: "", estimate: "15"))
    precondition(!WorkEditor.isValid(personal: true, title: longTitle, notes: "", estimate: "15"))
    precondition(!WorkEditor.isValid(personal: false, title: longTitle, notes: "", estimate: "0"))

    let reading = WickWidgetAssignment(title: "Read", courseName: "English", dueLabel: "Today", dueEpoch: 2000)
    let lab = WickWidgetAssignment(title: "Lab", courseName: "Chemistry", dueLabel: "Today", dueEpoch: 3000)
    let deadlines = WickWidgetSnapshot(
      generatedAt: 1000, theme: "Pine", days: [], upcomingAssignments: [reading, lab])
    func nextTitle(at epoch: Double) -> String? {
      WickScheduleResolver.resolve(snapshot: deadlines, at: Date(timeIntervalSince1970: epoch))
        .nextAssignment?.title
    }
    precondition(nextTitle(at: 1999) == "Read")
    precondition(nextTitle(at: 2000) == "Lab")
    precondition(nextTitle(at: 3000) == nil)
    precondition(nextTitle(at: 3001) == nil)

    var assignment = Work(id: "book", title: "Read", course_id: "lit", due_at: "2026-09-22")
    precondition(assignment.deadline.map(School.key) == "2026-09-22")
    precondition(!assignment.hasDueTime && assignment.dueText == "Tue, Sep 22")
    assignment.due_at = "2026-09-23T01:00:00Z"
    precondition(assignment.hasDueTime && assignment.dueText == "Tue, Sep 22 · 9:00 PM")
    assignment.due_at = "2026-02-30"
    precondition(assignment.deadline == nil && assignment.dueText == "No date")
    let untimed = Work(id: "untimed", title: "Read", due_date: "2026-09-22")
    precondition(!untimed.hasDueTime && untimed.dueText == "Tue, Sep 22")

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
    var reminders = calendar
    reminders.days = [Day(date: "2027-01-15", open: true, slots: [])]
    reminders.meals = [Meal(date: "2027-01-15", school: "north", items: ["Soup"])]
    reminders.work = [
      Work(id: "one", title: "Read", due_date: "2027-01-16", due_time: "15:00"),
      Work(id: "two", title: "Finished", due_date: "2027-01-16", done: true),
      Work(id: "three", title: "No deadline"),
      Work(id: "four", title: "Read", course_id: "lit", due_at: "2027-01-16"),
    ]
    let reminderMorning = School.instant("2027-01-15", "09:00")!
    let planned = LocalReminder.plan(reminders, now: reminderMorning)
    precondition(planned.map(\.body) == ["Soup", "Read"])
    precondition(planned[0].date == School.instant("2027-01-15", "10:00"))
    precondition(planned[1].date == School.instant("2027-01-15", "15:00"))
    precondition(LocalReminder.plan(reminders, now: planned[1].date).isEmpty)
    let suite = "timing-tests-" + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    precondition(ReminderTiming.load(defaults).leadMinutes == 1440)
    ReminderTiming(leadMinutes: 30, lunchTime: "11:35").save(defaults)
    let custom = LocalReminder.plan(reminders, now: reminderMorning, timing: .load(defaults))
    precondition(custom.map(\.id) == planned.map(\.id))
    precondition(custom[0].date == School.instant("2027-01-15", "11:35"))
    precondition(custom[1].date == School.instant("2027-01-16", "14:30"))
    precondition(custom[1].title == "Due in 30 minutes")
    precondition(ReminderTiming(leadMinutes: 60).leadLabel == "1 hour")
    reminders.work[0].done = true
    reminders.days[0].open = false
    precondition(LocalReminder.plan(reminders, now: reminderMorning).isEmpty)
    let examJSON = """
      {"date":"2027-01-15","open":true,"slots":[],"exception":{"midterms":[
        {"label":"Science","time":"9:00 AM"},{"label":"Conflicts","time":"1:00–3:00 PM"}
      ]}}
      """
    let examDay = try JSONDecoder().decode(Day.self, from: Data(examJSON.utf8))
    var examCalendar = calendar
    examCalendar.days = [examDay]
    let nextExams = examCalendar.next(School.instant("2027-01-14")!)?.exams
    precondition(nextExams?.map(\.label) == ["Science", "Conflicts"])
    precondition(nextExams?.last?.time == "1:00–3:00 PM")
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
    let deviceKey = Vault.newKey()
    try Vault.store(Sample.school(), key: deviceKey, to: url)
    precondition(Vault.restore(Vault.newKey(), from: url) == nil)
    let cached = Vault.restore(deviceKey, from: url)!
    precondition(!cached.work.isEmpty && cached.day(today) != nil)
    try Data("damaged".utf8).write(to: url)
    precondition(Vault.restore(deviceKey, from: url) == nil)

    for initial in [cached, nil] {
      var attempts = 0
      let offline = Store(remember: false, loadSchool: { _, _ in
        attempts += 1
        if attempts == 1 { throw URLError(.notConnectedToInternet) }
        var fresh = cached
        fresh.person.name = "Online"
        return fresh
      })
      offline.setSession(Session(token: "fixture", key: deviceKey))
      offline.data = initial
      await offline.reload()
      precondition(offline.data?.person.name == initial?.person.name && offline.message != nil)
      let accepted = await offline.saveChanges("tasks", "POST")
      precondition(!accepted && offline.message?.contains("disconnected") == true)
      await offline.tick()
      await offline.tick(at: Date().addingTimeInterval(21), connected: false)
      precondition(attempts == 1)
      await offline.tick(at: Date().addingTimeInterval(21))
      precondition(attempts == 2 && offline.data?.person.name == "Online" && offline.message == nil)
      await offline.tick(at: Date().addingTimeInterval(42))
      precondition(attempts == 2)
    }

    try await checkTaskJournal(cached, directory: cache)
    var sortedWork = cached
    sortedWork.work = [Work(id: "missing", title: "No date")] + (0..<20).map {
      Work(id: String($0), title: "Task", due_date: "2099-01-15")
    } + [Work(id: "first", title: "Early", due_date: "2099-01-14")]
    sortedWork.prepare()
    precondition(sortedWork.work.map(\.id) == ["first"] + (0..<20).map(String.init) + ["missing"])
    precondition(sortedWork.snapshot("Test").upcomingAssignments.count == 12)
    let jan14 = School.instant("2099-01-14")!
    let jan15 = School.add(jan14, 1)
    precondition(sortedWork.due(jan15).map(\.id) == (0..<20).map(String.init))
    precondition(sortedWork.workByDay["~"]?.first?.id == "missing")
    var copy = sortedWork
    copy.work[0].due_date = "2099-01-15"
    precondition(copy.due(jan14).isEmpty && sortedWork.due(jan14).count == 1)
    copy.work[0].done = true
    precondition(copy.due(jan15).first?.finished == true)
    copy.work.removeFirst()
    precondition(copy.due(jan15).count == 20)
    copy.work.append(Work(id: "zone", title: "Time zone", due_at: "2099-01-15T02:00:00Z"))
    let encoded = try JSONEncoder().encode(copy)
    precondition(!String(decoding: encoded, as: UTF8.self).contains("workIndex"))
    let decoded = try JSONDecoder().decode(SchoolData.self, from: encoded)
    precondition(decoded.due(jan14).map(\.id) == ["zone"])
    print("Encrypted cache, offline retry, rejected edits and deadline order passed.")

    let store = Store(remember: false)
    store.page = .classes
    store.phonePath = [PhoneRoute(item: .settings), PhoneRoute(item: .appearance)]
    store.showSection(.day)
    precondition(store.page == .day && store.phonePath.isEmpty)
    store.phonePath = [PhoneRoute(item: .course(Course(id: "lit", name: "Literature")))]
    store.showSection(.day)
    precondition(store.phonePath.isEmpty)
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

extension AppChecks {
  @MainActor
  static func checkTaskJournal(_ cached: SchoolData, directory: URL) async throws {
    var server = cached
    server.person.id = "alice"
    let key = Vault.newKey()
    let file = directory.appending(path: "schedule")
    let journal = TaskJournal(file: directory.appending(path: "alice.tasks"), key: key)
    let session = Session(token: "fixture", key: Vault.newKey())
    var online = false
    var creates: [String] = []
    var reject = false
    func makeStore() -> Store {
      let store = Store(scheduleFile: file, openJournal: { account in
        TaskJournal(file: directory.appending(path: account + ".tasks"), key: key)
      }, sendEdit: { edit, token in
        precondition(token == session.token)
        if edit.method == "POST" {
          let fields = try JSONSerialization.jsonObject(with: edit.payload!) as! [String: Any]
          let id = fields["client_id"] as! String
          precondition(UUID(uuidString: id) != nil && id == edit.task.id)
          creates.append(id)
          if reject { throw Failure.server(409) }
          if !server.work.contains(where: { $0.id == id }) { edit.apply(to: &server) }
          if creates.count == 1 { throw URLError(.networkConnectionLost) }
        } else {
          edit.apply(to: &server)
          if edit.method == "DELETE" { throw Failure.server(404) }
        }
      }, loadSchool: { _, _ in
        guard online else { throw URLError(.notConnectedToInternet) }
        return server
      })
      store.setSession(session)
      return store
    }
    let first = makeStore()
    try first.install(server)
    await first.reload()
    let created = await first.saveChanges("tasks", "POST", ["title": "Private draft", "estimate_minutes": 15])
    precondition(created)
    let item = first.data!.work.first { $0.title == "Private draft" }!
    let changed = await first.saveChanges(item.endpoint, "PATCH", ["title": "Edited", "estimate_minutes": NSNull()])
    await first.toggle(item)
    let old = server.work.first { $0.personal }!
    var refreshed = server
    let index = refreshed.work.firstIndex { $0.id == old.id }!
    let patch = try TaskEdit(path: old.endpoint, method: "PATCH",
      fields: ["done": true, "estimate_minutes": NSNull()], in: server)
    refreshed.work[index].title = "Updated on another device"
    refreshed.work[index].estimate_minutes = 42
    patch.apply(to: &refreshed)
    precondition(refreshed.work[index].title == "Updated on another device")
    precondition(refreshed.work[index].finished && refreshed.work[index].estimate_minutes == nil)
    let deleted = await first.saveChanges(old.endpoint, "DELETE")
    precondition(changed && deleted && first.pendingCount == 4 && creates.isEmpty)
    let bytes = try Data(contentsOf: journal.file)
    precondition(bytes.range(of: Data("Private draft".utf8)) == nil)
    precondition((try? TaskJournal(file: journal.file, key: Vault.newKey()).read()) == nil)
    var other = server
    other.person.id = "bob"
    let second = makeStore()
    try second.install(other)
    precondition(second.pendingCount == 0 && !second.data!.work.contains { $0.id == item.id })
    online = true
    await first.tick(at: Date().addingTimeInterval(25))
    precondition(first.pendingCount == 4 && creates == [item.id])
    let restored = makeStore()
    try restored.install(Vault.restore(session.key, from: file)!)
    let local = restored.data!.work.first { $0.id == item.id }!
    precondition(local.finished && local.title == "Edited" && local.estimate_minutes == nil)
    precondition(!restored.data!.work.contains { $0.id == old.id })
    await restored.reload()
    precondition(creates == [item.id, item.id] && restored.pendingCount == 0)
    precondition(server.work.filter { $0.id == item.id }.count == 1)
    precondition(server.work.first { $0.id == item.id }!.finished)
    precondition(!FileManager.default.fileExists(atPath: journal.file.path))
    reject = true
    restored.busy = true
    await restored.saveChanges("tasks", "POST", ["title": "Conflict"])
    await restored.toggle(local)
    restored.busy = false
    await restored.reload()
    precondition(restored.pendingCount == 1 && restored.rejectedTask?.title == "Conflict")
    precondition(!server.work.first { $0.id == item.id }!.finished)
    await restored.discardRejected(restored.rejectedTask!)
    precondition(restored.pendingCount == 0 && !restored.data!.work.contains { $0.title == "Conflict" })
    let broken = makeStore()
    try broken.install(server)
    try FileManager.default.createDirectory(at: journal.file, withIntermediateDirectories: false)
    broken.sheet = .work(nil)
    let refused = await broken.saveChanges("tasks", "POST", ["title": "Disk failure"])
    precondition(!refused && broken.pendingCount == 0 && broken.sheet != nil)
    precondition(!broken.data!.work.contains { $0.title == "Disk failure" })
    print("Encrypted task edits, restart, isolated accounts, lost response and conflict recovery passed.")
  }
}
