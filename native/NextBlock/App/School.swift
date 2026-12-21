import Foundation

enum School {
  static let blocks = "ABCDEFG".map(String.init)
  static func validBlock(_ value: String?) -> String? {
    guard let value, blocks.contains(value) else { return nil }
    return value
  }
  static let zone = TimeZone(identifier: "America/New_York")!
  static let calendar: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = zone
    return c
  }()
  private static let formatters = NSCache<NSString, DateFormatter>()
  static func format(_ date: Date, _ pattern: String) -> String {
    if let cached = formatters.object(forKey: pattern as NSString) { return cached.string(from: date) }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = zone
    f.dateFormat = pattern
    formatters.setObject(f, forKey: pattern as NSString)
    return f.string(from: date)
  }
  static func dueLabel(_ day: Date, now: Date) -> String {
    key(day) == key(now) ? "Due today" : "Due " + format(day, "MMM d")
  }
  static func key(_ date: Date) -> String { format(date, "yyyy-MM-dd") }
  static func add(_ date: Date, _ n: Int) -> Date {
    calendar.date(byAdding: .day, value: n, to: date)!
  }
  static func week(_ date: Date) -> [Date] {
    let first = add(date, 1 - calendar.component(.weekday, from: date))
    return (0..<7).map { add(first, $0) }
  }
  static func instant(_ day: String, _ time: String? = nil) -> Date? {
    let parts = day.split(separator: "-", omittingEmptySubsequences: false)
    let hm = (time ?? "12:00").split(separator: ":", omittingEmptySubsequences: false)
    guard parts.count == 3, hm.count == 2,
      let year = Int(parts[0]), (1...9999).contains(year),
      let month = Int(parts[1]), (1...12).contains(month),
      let date = Int(parts[2]), (1...31).contains(date),
      let hour = Int(hm[0]), (0...23).contains(hour),
      let minute = Int(hm[1]), (0...59).contains(minute)
    else { return nil }
    // Calendar silently rolls invalid dates into the following month.
    let values = DateComponents(year: year, month: month, day: date, hour: hour, minute: minute)
    guard let result = calendar.date(from: values),
      date <= 28 || calendar.component(.day, from: result) == date else { return nil }
    return result
  }
  static func due(_ value: String?) -> Date? {
    guard let value else { return nil }
    return (try? Date(value, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
      ?? (try? Date(value, strategy: .iso8601))
  }
  static func label(_ time: String, suffix: Bool = false) -> String {
    guard let t = instant("2026-01-01", time) else { return time }
    return format(t, suffix ? "h:mm a" : "h:mm")
  }
}
struct Person: Codable {
  var id: String?
  var name: String?
  var email: String
  var studentVerified: Bool?
  var bridgeState: String?
  var syncError: String?
}
struct Preferences: Codable {
  var grade, lunchVariant: String?
  var lunchOrderDays: [String: String]?
  var blockNames: [String: String]?
  var rooms: [String: String]?
  var courseBlocks: [String: String]?
  var manualClasses: [ManualClass]?

  func blockChanges(_ block: String, name: String, room: String, from oldID: String, to newID: String)
    -> [String: [String: String]]
  {
    guard School.validBlock(block) != nil else { return [:] }
    var changes: [String: [String: String]] = [:]
    if name != (blockNames?[block] ?? "") { changes["blockNames"] = [block: name] }
    if room != (rooms?[block] ?? "") { changes["rooms"] = [block: room] }
    if oldID != newID {
      var links: [String: String] = [:]
      if !oldID.isEmpty { links[oldID] = "" }
      if !newID.isEmpty { links[newID] = block }
      changes["courseBlocks"] = links
    }
    return changes
  }
}
struct ManualClass: Codable {
  var id, name, block, room: String
}
struct Course: Codable, Identifiable {
  var id, name: String
  var block, room, section, visibility, source, url: String?
}
struct Period: Codable, Identifiable {
  var label, start, end, type: String
  var block: String?
  var containsLunch: Bool?
  var transition: String?
  var id: String { start + label }
  var lunch: Bool { containsLunch == true || type == "lunch" }
  var symbol: String {
    if label == "Morning Meeting" { return "person.3.fill" }
    return WickThemePalette.symbolName(for: type, containsLunch: lunch)
  }
  var hours: String { School.label(start) + " – " + School.label(end) }
}
struct Midterm: Codable {
  let label, time: String
}

struct Day: Codable, Identifiable {
  struct ExceptionInfo: Codable {
    let midterms: [Midterm]?
  }
  var exception: ExceptionInfo?
  var exams: [Midterm] { exception?.midterms ?? [] }

  var date: String
  var open: Bool
  var reason: String?
  var rotationIndex: Int?
  var fixedLunchOrder: Bool?
  var slots: [Period]
  var id: String { date }
}
struct Meal: Codable {
  var date, school: String
  var items: [String]
}
enum ClassWorkFilter: String, CaseIterable {
  case open = "Open", today = "Today", tomorrow = "Tomorrow", overdue = "Overdue"
  case done = "Done", all = "All", undated = "No date"

  func items(in work: [Work], courseID: String, query: String, now: Date) -> [Work] {
    let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let today = School.calendar.startOfDay(for: now)
    let tomorrow = School.add(today, 1)
    let afterTomorrow = School.add(today, 2)
    return work.filter { item in
      guard item.course_id == courseID else { return false }
      guard search.isEmpty || [item.title, item.description, item.notes].contains(where: {
        $0?.localizedCaseInsensitiveContains(search) == true
      }) else { return false }
      switch self {
      case .all: return true
      case .done: return item.finished
      case .open: return !item.finished
      case .undated: return !item.finished && item.deadline == nil
      case .today, .tomorrow, .overdue:
        guard !item.finished, let due = item.deadline else { return false }
        if self == .overdue { return item.hasDueTime ? due < now : due < today }
        return self == .today ? (today..<tomorrow).contains(due) : (tomorrow..<afterTomorrow).contains(due)
      }
    }
  }
}

struct ClassroomAttachment: Codable, Identifiable {
  let title, url: String
  var id: String { url }
  var destination: URL? {
    guard let value = URL(string: url), value.isWebLink else { return nil }
    return value
  }
}

extension URL {
  var isWebLink: Bool {
    ["http", "https"].contains(scheme?.lowercased() ?? "") && host?.isEmpty == false
      && user == nil && password == nil
  }
}

struct ClassroomStream: Decodable {
  struct Post: Decodable, Identifiable {
    let id, courseId, kind, title, body, postedAt: String
    let attachments: [ClassroomAttachment]?
    let url: String?
  }
  struct Feed: Decodable {
    let courseId, kind: String
  }
  let data: [Post]
  let feeds: [Feed]

  func posts(for courseID: String) -> [Post] {
    data.filter { $0.courseId == courseID }
  }
  func complete(for courseID: String) -> Bool {
    let kinds = Set(feeds.filter { $0.courseId == courseID }.map(\.kind))
    return kinds.isSuperset(of: ["announcement", "material", "assignment"])
  }
}

struct Work: Codable, Identifiable {
  var id, title: String
  var course_id, state, due_at, due_date, due_time, notes, description, url: String?
  var attachments: [ClassroomAttachment]?
  var estimate_minutes: Int?
  var manual_completion_allowed, done, notify: Bool?
  var key: String { (course_id ?? "task") + "/" + id }
  var personal: Bool { course_id == nil }
  var canToggle: Bool { personal || manual_completion_allowed == true }
  var finished: Bool {
    done == true
      || ["TURNED_IN", "RETURNED", "EXCUSED", "MANUALLY_COMPLETED"].contains(state ?? "")
  }
  var hasDueTime: Bool {
    if due_date != nil { return due_time != nil }
    return (due_at?.count ?? 0) > 10
  }
  var deadline: Date? {
    if let due_date { return School.instant(due_date, due_time ?? "23:59") }
    if let due_at, !hasDueTime {
      // Sort date-only assignments alongside untimed tasks at the end of the school day.
      guard let end = School.instant(due_at, "23:59"), School.key(end) == due_at else { return nil }
      return end
    }
    return School.due(due_at)
  }
  var dueText: String {
    guard let deadline else { return "No date" }
    return School.format(
      deadline, hasDueTime ? "EEE, MMM d · h:mm a" : "EEE, MMM d")
  }
  var endpoint: String {
    if let course_id { return "assignments/\(course_id.pathComponent)/\(id.pathComponent)" }
    return "tasks/\(id.pathComponent)"
  }
}
extension String {
  var pathComponent: String { addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }
  var nonempty: String? { trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : self }
  var secureURL: URL? {
    guard let u = URL(string: self), u.scheme == "https" else { return nil }
    return u
  }
}
struct SchoolData: Codable {
  var person: Person
  var prefs: Preferences
  var courses: [Course]
  var days: [Day]
  var meals: [Meal]
  var work: [Work] {
    didSet { workIndex = WorkIndex() }
  }
  var updated = Date()

  enum CodingKeys: String, CodingKey {
    case person, prefs, courses, days, meals, work, updated
  }

  // Copies share the derived groups until a write replaces this snapshot's index.
  // Build lazily so background refresh and batches of offline edits pay no indexing cost.
  final class WorkIndex {
    private let lock = NSLock()
    private var groups: [String: [Work]]?
    func read(_ rows: [Work]) -> [String: [Work]] {
      lock.withLock {
        if let groups { return groups }
        let result = Dictionary(grouping: rows) { $0.deadline.map(School.key) ?? "~" }
        groups = result
        return result
      }
    }
  }
  private(set) var workIndex = WorkIndex()
  var workByDay: [String: [Work]] { workIndex.read(work) }
  func due(_ date: Date) -> [Work] { workByDay[School.key(date)] ?? [] }

  mutating func addSchedule(_ current: (days: [Day], meals: [Meal])) {
    let loaded = Set(days.map(\.date))
    days.append(contentsOf: current.days.filter { !loaded.contains($0.date) })
    days.sort { $0.date < $1.date }
    meals.append(contentsOf: current.meals.filter { !loaded.contains($0.date) })
  }
  func day(_ date: Date) -> Day? {
    let key = School.key(date)
    return days.first { $0.date == key }
  }
  func coversUpcomingSchedule(at now: Date) -> Bool {
    day(now) != nil && day(School.add(now, 21)) != nil
  }

  struct Meeting: Identifiable {
    let start: Date
    let period: Period
    var id: Date { start }
  }
  func nextClass(at now: Date) -> Meeting? {
    let today = School.key(now)
    for day in days where day.date >= today && day.open {
      for period in day.slots where School.validBlock(period.block) != nil {
        if let start = School.instant(day.date, period.start), start > now {
          return Meeting(start: start, period: period)
        }
      }
    }
    return nil
  }
  func upcomingMeetings(_ block: String?, at now: Date) -> [Meeting] {
    guard let block = School.validBlock(block) else { return [] }
    let today = School.key(now)
    var meetings: [Meeting] = []
    for day in days where day.date >= today && day.open {
      for period in day.slots where period.block == block {
        guard let end = School.instant(day.date, period.end), end > now,
          let start = School.instant(day.date, period.start) else { continue }
        meetings.append(Meeting(start: start, period: period))
        if meetings.count == 3 { return meetings }
      }
    }
    return meetings
  }
  func next(_ date: Date) -> Day? {
    let key = School.key(date)
    return days.first { $0.date > key && (!$0.slots.isEmpty || !$0.exams.isEmpty) }
  }
  func menu(_ date: Date, _ school: String) -> [String] {
    let key = School.key(date)
    return meals.first { $0.date == key && $0.school == school }?.items ?? []
  }
  func name(_ period: Period) -> String {
    guard let block = period.block?.nonempty else { return period.label }
    return prefs.blockNames?[block]?.nonempty ?? course(block)?.name ?? "Block \(block)"
  }
  func room(_ period: Period) -> String {
    guard let block = period.block else { return "" }
    return prefs.rooms?[block]?.nonempty ?? course(block)?.room ?? ""
  }
  func course(_ block: String) -> Course? {
    var match: Course?
    for course in courses where course.block == block {
      if match != nil { return nil }
      match = course
    }
    return match
  }
  func subject(_ item: Work) -> String {
    courses.first { $0.id == item.course_id }?.name ?? "Personal task"
  }
  mutating func prepare() {
    courses.removeAll { $0.visibility == "hidden" || $0.visibility == "removed" }
    for i in courses.indices {
      courses[i].block = School.validBlock(prefs.courseBlocks?[courses[i].id] ?? courses[i].block)
    }
    let ids = Set(courses.map(\.id))
    work.removeAll { $0.course_id.map { !ids.contains($0) } ?? false }
    // Parse each deadline once, keeping equal deadlines in API order.
    work = work.map { (item: $0, due: $0.deadline ?? .distantFuture) }
      .sorted { $0.due < $1.due }
      .map(\.item)
    for block in School.blocks where !courses.contains(where: { $0.block == block }) {
      courses.append(
        Course(
          id: "local-" + block, name: prefs.blockNames?[block]?.nonempty ?? "Block " + block,
          block: block, room: prefs.rooms?[block], section: "No linked course"))
    }
  }
  func snapshot(_ theme: String) -> WickWidgetSnapshot {
    let days = days.map { day in
      let slots: [WickWidgetSlot] = day.slots.compactMap { p in
        guard let start = School.instant(day.date, p.start),
          let end = School.instant(day.date, p.end)
        else { return nil }
        return WickWidgetSlot(
          name: name(p), room: room(p), block: p.block, type: p.type, containsLunch: p.lunch,
          transitionLabel: p.transition.map { School.label($0, suffix: true) },
          startEpoch: start.timeIntervalSince1970, endEpoch: end.timeIntervalSince1970,
          startLabel: School.format(start, "h:mm a"),
          endLabel: School.format(end, "h:mm a"))
      }
      return WickWidgetDay(
        date: day.date, open: day.open, reason: day.reason, rotationIndex: day.rotationIndex,
        slots: slots)
    }
    let now = Date()
    let tasks = work.lazy.compactMap { w -> WickWidgetAssignment? in
      guard !w.finished, let due = w.deadline, due > now else { return nil }
      return WickWidgetAssignment(
        title: w.title, courseName: self.subject(w), dueLabel: w.dueText,
        dueEpoch: due.timeIntervalSince1970)
    }
    return WickWidgetSnapshot(
      generatedAt: updated.timeIntervalSince1970, theme: theme, days: days,
      upcomingAssignments: Array(tasks.prefix(12)))
  }
}
