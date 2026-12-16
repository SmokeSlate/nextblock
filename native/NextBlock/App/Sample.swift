#if DEBUG
  import Foundation

  enum Sample {
    static func school() -> SchoolData {
      let names = [
        "English IX", "Spanish II", "Computer Science", "Accelerated Geometry", "History", "Music",
        "Hon Biology",
      ]
      let courses = names.enumerated().map { i, name in
        Course(
          id: "\(i)", name: name, block: "ABCDEFG".map(String.init)[i],
          room: ["B-50", "A-131", "B-107", "B-L208", "A-52", "B-30", "B-S010"][i])
      }
      var days: [Day] = []
      var meals: [Meal] = []
      let clock = School.calendar.dateComponents([.hour, .minute], from: .now)
      let minutes = min(1375, max(400, (clock.hour ?? 11) * 60 + (clock.minute ?? 0)))
      func stamp(_ n: Int) -> String { String(format: "%02d:%02d", n / 60, n % 60) }
      for offset in -14...35 {
        let d = School.add(.now, offset)
        let key = School.key(d)
        let open = offset == 0 || !School.calendar.isDateInWeekend(d)
        var slots = [
          Period(label: "Morning Meeting", start: "07:45", end: "08:00", type: "meeting"),
          Period(label: "G", start: "08:10", end: "09:10", type: "class", block: "G"),
          Period(label: "A", start: "09:20", end: "10:20", type: "class", block: "A"),
          Period(label: "Flex", start: "10:30", end: "10:55", type: "flex"),
          Period(label: "B", start: "11:05", end: "11:55", type: "class", block: "B"),
          Period(label: "Lunch", start: "12:05", end: "13:30", type: "lunch"),
          Period(label: "D", start: "13:40", end: "14:40", type: "class", block: "D"),
        ]
        if offset == 0 && minutes >= 895 {
          slots.append(
            Period(
              label: "C", start: stamp(minutes - 15), end: stamp(minutes + 40), type: "class",
              block: "C"))
        }
        days.append(
          Day(date: key, open: open, reason: open ? nil : "Weekend", slots: open ? slots : []))
        if open {
          meals.append(
            Meal(
              date: key, school: "north",
              items: ["Crispy chicken", "Pasta primavera", "Caesar salad", "Fresh fruit"]))
          meals.append(
            Meal(
              date: key, school: "south",
              items: ["Coconut chicken curry", "Brown rice", "Vegetable stir fry"]))
        }
      }
      let work = [
        "Unit 5 Test", "Read chapter 4", "Lab report", "Practice vocabulary", "Problem set 12",
        "Meet with advisor", "Finish sketch",
      ].enumerated().map { i, title in
        Work(
          id: String(i), title: title, course_id: i % 2 == 0 ? String(i % 7) : nil,
          due_date: School.key(School.add(.now, i / 2)), due_time: "16:30",
          estimate_minutes: 15 + i * 5, done: i == 6)
      }
      return SchoolData(
        person: Person(name: "Alex Sample", email: "sample@example.invalid"), prefs: Preferences(),
        courses: courses, days: days, meals: meals, work: work)
    }
  }
#endif
