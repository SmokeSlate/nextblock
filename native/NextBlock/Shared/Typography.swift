import SwiftUI

extension Font {
  static func nextBlockFace(_ weight: Weight) -> String {
    switch weight {
    case .heavy, .black: return "NextBlockDisplay-Heavy"
    case .bold: return "NextBlockDisplay-Bold"
    case .semibold: return "NextBlockDisplay-SemiBold"
    case .medium: return "NextBlockDisplay-Medium"
    default: return "NextBlockDisplay-Regular"
    }
  }

  // Match the default iOS size for each style and let Dynamic Type scale from there.
  static func nextBlock(_ style: TextStyle, weight: Weight? = nil) -> Font {
    #if os(iOS)
      let size: CGFloat
      switch style {
      case .largeTitle: size = 34
      case .title: size = 28
      case .title2: size = 22
      case .title3: size = 20
      case .callout: size = 16
      case .subheadline: size = 15
      case .footnote: size = 13
      case .caption: size = 12
      case .caption2: size = 11
      default: size = 17
      }
      let face = nextBlockFace(weight ?? (style == .headline ? .semibold : .regular))
      return .custom(face, size: size, relativeTo: style)
    #else
      return .system(style, design: .default, weight: weight)
    #endif
  }

  // Fixed-size labels in tiles, widgets and Live Activities keep their original bounds.
  static func nextBlock(size: CGFloat, weight: Weight = .regular, design: Design = .default) -> Font {
    #if os(iOS)
      .custom(nextBlockFace(weight), fixedSize: size)
    #else
      .system(size: size, weight: weight, design: design)
    #endif
  }
}
