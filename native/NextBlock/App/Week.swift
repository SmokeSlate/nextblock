import SwiftUI

struct ExamCards: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let exams: [Midterm]

  var body: some View {
    ForEach(exams.indices, id: \.self) { i in
      let fill = s.look.shade(4 + i % 2, scheme)
      VStack(alignment: .leading, spacing: 6) {
        Text(i == 0 ? "Midterms · Morning" : "Midterms · Afternoon")
          .font(.nextBlock(.caption, weight: .bold))
        Text(exams[i].label).font(.nextBlock(.headline))
        Text(exams[i].time).font(.nextBlock(.subheadline))
      }.frame(maxWidth: .infinity, alignment: .leading).padding(14)
        .foregroundStyle(fill.contrast).tile(fill)
    }
  }
}

struct ExamSummary: View {
  let exams: [Midterm]
  var body: some View {
    Text(exams.map { $0.label + " · " + $0.time }.joined(separator: "   "))
      .font(.nextBlock(.caption, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
  }
}

struct PreviewDay: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let day: Day, data: SchoolData
  @State private var expanded: String?
  var body: some View {
    let date = School.instant(day.date) ?? .now
    VStack(alignment: .leading, spacing: 6) {
      Button {
        s.choose(date)
      } label: {
        HStack {
          Text("Next school day").foregroundStyle(.secondary)
          Text(School.format(date, "EEE, MMM d")).font(.nextBlock(.caption, weight: .bold))
          Spacer()
          if let first = day.slots.first, let last = day.slots.last {
            Text(School.label(first.start) + " – " + School.label(last.end))
          }
          Image(systemName: "arrow.right")
        }.font(.nextBlock(.caption))
      }.buttonStyle(Press())
      HStack(spacing: 4) {
        if !day.exams.isEmpty { ExamSummary(exams: day.exams) }
        ForEach(day.slots) { p in
          let active = p.id == expanded
          let color = s.look.block(p, scheme)
          Button {
            expanded = active ? nil : p.id
          } label: {
            HStack(spacing: 3) {
              if let block = p.block?.nonempty {
                Text(block).font(.nextBlock(.caption, weight: .bold))
              } else {
                Image(systemName: p.symbol)
              }
              if active {
                VStack(alignment: .leading, spacing: 0) {
                  Text(data.name(p)).font(.nextBlock(.caption2, weight: .bold))
                  Text(p.hours)
                }.font(.nextBlock(.caption2)).lineLimit(1).minimumScaleFactor(0.7)
                  .transition(.opacity.animation(.easeOut(duration: 0.14)))
              }
            }
            .font(.nextBlock(.caption)).frame(minWidth: active ? 118 : 12, maxWidth: .infinity, minHeight: 36)
            .foregroundStyle(color.contrast).tile(color, radius: 8)
          }.buttonStyle(Press())
            .accessibilityLabel(data.name(p) + " " + p.hours)
            .onHover { inside in
              if inside { expanded = p.id } else if active { expanded = nil }
            }
        }
      }.animation(.smooth(duration: 0.28), value: expanded)
    }.padding(10).tile(s.look.card(scheme), radius: 15).onChange(of: day.date) { expanded = nil }
  }
}
struct PeriodList: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let slots: [Period], data: SchoolData, day: Date
  var body: some View {
    VStack(spacing: 6) {
      ForEach(slots) { p in
        Button {
          s.sheet = .period(p, day)
        } label: {
          HStack(spacing: 10) {
            if s.look.layout != "Ledger" {
              Badge(p: p).padding(6).tile(s.look.block(p, scheme), radius: 10)
            }
            VStack(alignment: .leading, spacing: 3) {
              Text(data.name(p)).font(.nextBlock(.headline))
              if s.look.rooms, !data.room(p).isEmpty {
                Text(data.room(p)).font(.nextBlock(.caption)).foregroundStyle(.secondary)
              }
            }
            Spacer()
            Text(p.hours).font(.nextBlock(.callout).monospacedDigit()).foregroundStyle(.secondary)
            Image(systemName: "chevron.right").font(.caption2)
          }.padding(s.look.compact || s.look.layout == "Ledger" ? 8 : 13).tile(
            s.look.card(scheme), radius: 13)
        }.buttonStyle(Press())
      }
    }
  }
}
struct Week: View {
  @Environment(Store.self) var s
  @Environment(\.colorScheme) var scheme
  let data: SchoolData
  var body: some View {
    let days = Array(School.week(s.date).dropFirst().prefix(5))
    GeometryReader { geo in
      if s.look.weekRows {
        ScrollView([.horizontal, .vertical]) {
          let maxCount = max(1, days.map { max(data.day($0)?.slots.count ?? 0, data.day($0)?.exams.count ?? 0) }.max() ?? 1)
          VStack(spacing: 10) {
            ForEach(days, id: \.self) { d in
              HStack(spacing: 7) {
                dayButton(d).frame(width: 83)
                if let day = data.day(d), !day.exams.isEmpty {
                  ExamCards(exams: day.exams)
                }
                ForEach(data.day(d)?.slots ?? []) { p in
                  PeriodCard(p: p, day: d, data: data).frame(
                    width: max(142, (geo.size.width - 90) / CGFloat(maxCount) - 7))
                }
              }.padding(7).frame(
                width: max(geo.size.width, CGFloat(maxCount) * 149 + 108),
                height: max(125, (geo.size.height - 40) / 5), alignment: .leading
              ).tile(s.look.card(scheme))
            }
          }
        }
      } else {
        let width = max(162, (geo.size.width - 40) / 5)
        let count = days.compactMap { data.day($0)?.slots.count }.max() ?? 1
        let height = max(geo.size.height, CGFloat(count) * 92 + 68)
        ScrollView([.horizontal, .vertical]) {
          HStack(spacing: 10) {
            ForEach(days, id: \.self) { d in
              let slots = data.day(d)?.slots ?? []
              VStack(spacing: 7) {
                dayButton(d).frame(height: 36)
                if let day = data.day(d), !day.exams.isEmpty {
                  ExamCards(exams: day.exams)
                } else if slots.isEmpty {
                  Text(data.day(d)?.reason ?? "No classes").font(.nextBlock(.callout))
                  Spacer()
                } else {
                  ForEach(slots) { p in
                    PeriodCard(p: p, day: d, data: data)
                      .frame(height: (height - 46) / CGFloat(slots.count) - 7)
                  }
                }
              }.frame(width: width, height: height, alignment: .top)
            }
          }
        }
      }
    }
  }
  func dayButton(_ d: Date) -> some View {
    Button {
      s.choose(d)
      s.week = false
    } label: {
      Text(School.format(d, "EEE d")).font(.nextBlock(.headline)).frame(
        maxWidth: .infinity, maxHeight: .infinity
      )
      .tile(s.look.card(scheme), radius: 11)
    }.buttonStyle(Press())
  }
}
