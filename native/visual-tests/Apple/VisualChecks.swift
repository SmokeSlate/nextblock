import SwiftUI
import XCTest
#if os(iOS)
  import UIKit
  import CoreText
#else
  import AppKit
#endif

// Hostless XCTest bundles compile the app views without launching the signed-in app.
final class VisualChecks: XCTestCase {
  @MainActor
  func testScreens() throws {
    #if os(iOS)
      let bundle = Bundle(for: VisualChecks.self)
      for weight in ["Regular", "Medium", "SemiBold", "Bold", "Heavy"] {
        let url = try XCTUnwrap(bundle.url(forResource: "NextBlockDisplay-" + weight, withExtension: "ttf"))
        XCTAssertTrue(CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil))
      }
    #endif
    let now = try XCTUnwrap(School.instant("2026-09-08", "10:00"))
    let key = School.key(now)
    let school = SchoolData(
      person: Person(name: "Alex Sample", email: "sample@example.invalid"), prefs: Preferences(),
      courses: [
        Course(id: "chem", name: "Honors Chemistry", block: "B", room: "Science 112"),
        Course(id: "art", name: "Studio Art", block: "C", room: "Art 212"),
      ],
      days: [Day(date: key, open: true, slots: [
        Period(label: "B", start: "09:20", end: "10:20", type: "class", block: "B"),
        Period(label: "C", start: "10:30", end: "11:20", type: "class", block: "C"),
        Period(label: "Lunch", start: "11:25", end: "12:05", type: "lunch"),
      ])],
      meals: [Meal(date: key, school: "north", items: ["Rice bowl", "Garden salad", "Apple"])],
      work: [Work(id: "lab", title: "Lab reflection on reaction rates and temperature in three experimental conditions",
                  course_id: "chem", due_date: key, due_time: "16:30")], updated: now)
    let store = Store(remember: false)
    store.preview = true
    store.now = now
    store.date = now
    store.data = school
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    XCTAssertEqual(try encoder.encode(store.look), try encoder.encode(Look()), "Use a clean test runner")
    let cases: [(SectionID, ColorScheme)] = [(.day, .light), (.work, .dark), (.classes, .light), (.lunch, .dark)]
    for (page, scheme) in cases {
      store.page = page
      let view = screen(page, school)
        .background(store.look.paper(scheme)).foregroundStyle(store.look.ink(scheme))
        .tint(store.look.accent)
        .environment(store).environment(\.timeZone, School.zone)
        .environment(\.locale, Locale(identifier: "en_US"))
        .environment(\.colorScheme, scheme).environment(\.dynamicTypeSize, .large)
        .environment(\.reduceAppMotion, true).transaction { $0.disablesAnimations = true }
      let png = try render(view)
      XCTAssertGreaterThan(png.count, 5000, "Unexpectedly small render")
      let file = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
      file.name = page.rawValue.lowercased() + (scheme == .light ? "-light.png" : "-dark.png")
      file.lifetime = .keepAlways
      add(file)
    }
  }

  @MainActor @ViewBuilder
  private func screen(_ page: SectionID, _ data: SchoolData) -> some View {
    #if os(iOS)
      PhoneHome(data: data).font(.nextBlock(.body))
    #else
      switch page {
      case .day: Schedule(data: data)
      case .work: WorkPage(data: data)
      case .classes: Classes(data: data)
      case .lunch: Lunch(data: data)
      default: EmptyView()
      }
    #endif
  }

  @MainActor
  private func render(_ view: some View) throws -> Data {
    #if os(iOS)
      let host = UIHostingController(rootView: view)
      host.view.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
      host.view.layoutIfNeeded()
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      let renderer = UIGraphicsImageRenderer(bounds: host.view.bounds, format: format)
      return renderer.pngData { host.view.layer.render(in: $0.cgContext) }
    #else
      let host = NSHostingView(rootView: view)
      host.frame = NSRect(x: 0, y: 0, width: 1120, height: 760)
      host.layoutSubtreeIfNeeded()
      let bitmap = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
      host.cacheDisplay(in: host.bounds, to: bitmap)
      return try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
    #endif
  }
}
