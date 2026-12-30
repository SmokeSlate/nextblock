import Foundation

@main
struct SchoolTests {
  static func main() throws {
    let bytes = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
    var data = try JSONDecoder().decode(SchoolData.self, from: bytes)
    data.prepare()
    let task = data.work.first { $0.title == "Native deadline" }!
    precondition(task.estimate_minutes == 25 && task.personal && !task.finished)
    precondition(School.format(task.deadline!, "yyyy-MM-dd HH:mm") == "2026-09-09 16:05")
    var personal = task
    personal.due_date = "2026-02-29"
    precondition(personal.deadline == nil)
    personal.due_date = "2028-02-29"
    precondition(personal.deadline.map(School.key) == "2028-02-29")
    personal.due_time = "24:30"
    precondition(personal.deadline == nil)
    personal.due_time = "09:60"
    precondition(personal.deadline == nil)
    precondition(task.endpoint.hasPrefix("tasks/"))
    precondition(School.due("2026-09-09T20:05:00.000Z") == task.deadline)
    precondition(School.due("2026-09-09T20:05:00Z") == task.deadline)
    precondition(data.days.count == 14)
    precondition(
      Set("ABCDEFG".map(String.init)).isSubset(of: Set(data.courses.compactMap(\.block))))
    let snap = data.snapshot("Pine")
    if CommandLine.arguments.contains("--parity") {
      // The demo API returns zero-based indices. Check both paths seen on the lock screen.
      guard let first = snap.days.first(where: { $0.rotationIndex == 0 && !$0.slots.isEmpty }),
        let start = first.slots.first?.startDate else { throw Failure.invalid }
      let current = WickScheduleResolver.resolve(snapshot: snap, at: start)
      let preview = WickScheduleResolver.resolve(
        snapshot: snap, at: School.calendar.startOfDay(for: start).addingTimeInterval(-1))
      print("Rotation index 0, current '\(current.dayLabel)', preview '\(preview.dayLabel)'")
      guard current.dayLabel == "Day 1", preview.mode == .nextDay,
        preview.dayLabel.hasSuffix("Day 1") else { exit(1) }
    }
    let record = snap.days.first { !$0.slots.isEmpty }!
    let slot = record.slots.first!
    precondition(slot.startLabel == School.format(slot.startDate, "h:mm a"))
    precondition(slot.endLabel == School.format(slot.endDate, "h:mm a"))
    let atStart = WickScheduleResolver.resolve(snapshot: snap, at: slot.startDate)
    precondition(atStart.mode == .current && atStart.activeSlot == slot)
    let atEnd = WickScheduleResolver.resolve(snapshot: snap, at: slot.endDate)
    precondition(atEnd.activeSlot != slot)
    let weekend = School.instant("2026-09-12")!
    precondition(WickScheduleResolver.resolve(snapshot: snap, at: weekend).mode == .nextDay)
    precondition(
      School.format(School.add(School.instant("2026-11-01", "00:10")!, 1), "yyyy-MM-dd HH:mm")
        == "2026-11-02 00:10")
    print(
      "Passed Swift API, schedule, deadline, DST and widget tests for \(data.days.count) days, \(data.meals.count) menus and \(data.work.count) items."
    )
  }
}
