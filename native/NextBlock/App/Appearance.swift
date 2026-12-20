import SwiftUI

struct Theme: Codable, Hashable, Identifiable {
  var name: String
  var codes: [String]
  var id: String { name }
  func saved(in themes: [Theme], replacing original: String) -> [Theme] {
    themes.filter { $0.name != original } + [self]
  }
  static let palettes = [
    Theme(
      name: "Pine",
      codes:
        "214c42 f8f7f2 1e342f 17201f e6b381 8dc1ae a5bfee c5addf e4a7a2 dfc77f 93ccd6 d1d9a2 e8d9b6 c8d1cb c1d7ff d2f492 ffdabb e6d6fc"
        .components(separatedBy: " ")),
    Theme(
      name: "Indigo",
      codes:
        "41448b f3f3fb 202342 18182c aba8fa 85bfd4 b9a1d9 f2aeaf 92a2ea ebc282 9ad2bb c1d199 e3cced c7cae0 c5c5ff aae9dc ffd0bc e2c7f8"
        .components(separatedBy: " ")),
    Theme(
      name: "Cobalt",
      codes:
        "225992 f0f6fc 182f4b 101f31 7ab3eb 76c8cf e7b27f a0b1f3 7ccbb1 e0a7b9 93ccf4 bdd99b c1d9eb b8cbdc a3d5ff a5ede8 ffe29e ccc9ff"
        .components(separatedBy: " ")),
    Theme(
      name: "Plum",
      codes:
        "723f64 fbf4f8 44253e 291d2a dd91b5 bf9add ecb992 a7b1e0 93c5b5 e89b99 c7a0c3 e8cba4 e6cedd d9c9d3 eabedf e3cef9 ffdabe c5dff8"
        .components(separatedBy: " ")),
    Theme(
      name: "Clay",
      codes:
        "934532 fcf5ec 432e26 2b201d dd9177 e6b16b 8fb6ad dab3a6 d1a0ac abc58d e1c292 e7c57d f0cfbc d8cbbf ffbf9d cde1b6 ffdf91 e4c7bb"
        .components(separatedBy: " ")),
    Theme(
      name: "Ink",
      codes:
        "293038 f5f6f7 20262c 16191f a1b8d0 ccc1da 9bbfbb edba99 a4a9bd c6cf9f d89593 dbcfac ced4de c4c8cf c8dbec cde3db f0d6ba d5cee5"
        .components(separatedBy: " ")),
    Theme(
      name: "Lagoon",
      codes:
        "006566 eef8f7 103c3d 0e2428 7ccac1 80bcdf e7bf77 7dcfa0 a49bd4 f1aa92 8ccedc d9df95 bde6ce b6d1cf 92e4d9 ade4ff fce59d c8e2aa"
        .components(separatedBy: " ")),
    Theme(
      name: "Rose",
      codes:
        "983c58 fff4f3 492837 301a24 f194ac f7b37b dca7e3 94c7ac e1b666 92bae6 f3a299 eac196 f3d0ce e2c8d2 ffbcd3 ffc9b2 ffe395 d8c9ff"
        .components(separatedBy: " ")),
    Theme(
      name: "Graphite",
      codes:
        "282829 f3f3f2 232324 121213 99999b cccccc acacac e0dfdd 929292 c2c2c1 a5a5a7 d2d2d4 dbdbdc cccccc d1d1d3 e5e5e5 c0c0c0 dbdbdc"
        .components(separatedBy: " ")),
    Theme(
      name: "vividGraphite",
      codes:
        "282829 f3f3f2 232324 121213 ff9e52 43d7ac 6fa5ff b695ff ff758a f8ce4d 55d8ed b1df61 ffae6b c1c6d1 77a6ff b8ed58 ffab68 c0a0ff"
        .components(separatedBy: " ")),
  ]
  static let labels = [
    "Accent", "Light background", "Text", "Dark background", "A", "B", "C", "D", "E", "F", "G",
    "Lunch", "Flex", "Other", "Up next", "Then", "Lunch tile", "Due today",
  ]
  func color(_ index: Int) -> Color { Color(rgb: codes[index]) }
}
extension Color {
  init(rgb: String) {
    let n = Int(rgb, radix: 16) ?? 0
    self.init(
      red: Double(n >> 16) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
  }
  var hex: String {
    #if os(macOS)
      let c = NSColor(self).usingColorSpace(.sRGB) ?? .black
      let components = [c.redComponent, c.greenComponent, c.blueComponent]
    #else
      var r: CGFloat = 0
      var g: CGFloat = 0
      var b: CGFloat = 0
      var a: CGFloat = 0
      UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
      let components = [r, g, b]
    #endif
    return components.map { String(format: "%02x", Int((min(1, max(0, $0)) * 255).rounded())) }
      .joined()
  }
  var contrast: Color {
    let rgb = Int(hex, radix: 16) ?? 0
    let light = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114 > 138000
    return light ? Color(rgb: "1e342f") : .white
  }
}
struct Look: Codable {
  var theme = Theme.palettes[0]
  var mode = "System", layout = "Tile Kit", style = "Pastel"
  var vivid = false, compact = false, reduce = false
  #if os(iOS)
    var modern = true
  #else
    var modern = false
  #endif
  var showWork = true, showLunch = true, rooms = true, tomorrow = true, earlier = true, next = true
  var weekRows = false, byClass = false, listClasses = false, weekLunch = false
  var live = true
  var phoneStack: Bool?
  var appearance: ColorScheme? { mode == "System" ? nil : mode == "Dark" ? .dark : .light }
  var accent: Color { theme.color(0) }
  func formTint(_ scheme: ColorScheme) -> Color {
    scheme == .dark ? accent.mix(with: .white, by: 0.36) : accent
  }
  func paper(_ scheme: ColorScheme) -> Color { theme.color(scheme == .dark ? 3 : 1) }
  func card(_ scheme: ColorScheme) -> Color {
    paper(scheme).mix(with: .white, by: scheme == .dark ? 0.07 : 0.8)
  }
  func ink(_ scheme: ColorScheme) -> Color { scheme == .dark ? .white : theme.color(2) }
  func shade(_ i: Int, _ scheme: ColorScheme) -> Color {
    let useOverride =
      vivid && theme.name == "Graphite" && theme.codes[i] == Theme.palettes[8].codes[i]
    let color = (useOverride ? Theme.palettes[9] : theme).color(i)
    if vivid { return color }
    if scheme == .dark { return color.mix(with: paper(scheme), by: 0.63) }
    return i >= 14 ? color : color.mix(with: paper(scheme), by: 0.55)
  }
  func block(_ p: Period, _ scheme: ColorScheme) -> Color {
    let k = p.lunch ? "L" : p.block ?? (p.type == "flex" || p.label == "Flex" ? "X" : "H")
    let n = "ABCDEFGLXH".map(String.init).firstIndex(of: k) ?? 9
    return shade(n + 4, scheme)
  }
  func heading(_ size: CGFloat) -> Font {
    if modern { return .nextBlock(size: size, weight: .semibold) }
    return .system(size: size, weight: .medium, design: .serif)
  }
}
extension View {
  @ViewBuilder func glass<S: Shape>(_ shape: S, color: Color? = nil) -> some View {
    if #available(iOS 26, macOS 26, *) {
      self.glassEffect(.regular.tint(color), in: shape)
    } else {
      self.background(.regularMaterial, in: shape).background(color ?? .clear, in: shape)
    }
  }
  func tile(_ color: Color, radius: CGFloat = 18) -> some View {
    self.background(color, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
  }
}
extension EnvironmentValues {
  @Entry var reduceAppMotion = false
}
struct Press: ButtonStyle {
  @Environment(\.reduceAppMotion) var reduce
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.contentShape(Rectangle()).opacity(configuration.isPressed ? 0.82 : 1)
      .scaleEffect(configuration.isPressed && !reduce ? 0.975 : 1)
      .animation(reduce ? nil : .snappy(duration: configuration.isPressed ? 0.12 : 0.24),
                 value: configuration.isPressed)
  }
}
