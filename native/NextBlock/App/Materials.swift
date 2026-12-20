import SwiftUI

struct CourseAttachment: Codable, Identifiable {
  let title, url: String
  let kind: String?
  var id: String { url }
}

private func courseURL(_ value: String) -> URL? {
  guard let url = URL(string: value), let scheme = url.scheme?.lowercased(),
        ["https", "http"].contains(scheme), url.host != nil, url.user == nil,
        url.password == nil else { return nil }
  return url
}

struct CourseText: View {
  let value: String
  init(_ value: String) { self.value = value }

  private static let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
  var body: some View {
    let text = AttributedString(value)
    let matches = Self.detector?.matches(in: value, range: NSRange(value.startIndex..., in: value)) ?? []
    let linked = matches.reduce(into: text) { result, match in
      guard let raw = match.url?.absoluteString, let url = courseURL(raw),
            let range = Range(match.range, in: value),
            let start = AttributedString.Index(range.lowerBound, within: result),
            let end = AttributedString.Index(range.upperBound, within: result) else { return }
      result[start..<end].link = url
    }
    Text(linked).textSelection(.enabled)
  }
}

struct MaterialLinks: View {
  let files: [CourseAttachment]?
  var body: some View {
    ForEach(files ?? []) { file in
      if let url = courseURL(file.url) {
        Link(destination: url) {
          HStack(spacing: 8) {
            Image(systemName: file.kind == "Video" ? "play.rectangle" : "paperclip")
            Text(file.title).multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            Image(systemName: "arrow.up.right").font(.caption)
          }.font(.nextBlock(.subheadline)).padding(.vertical, 6)
        }
      }
    }
  }
}

struct StudyResource: View {
  let material: StudyBoard.Material
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if let raw = material.url, let url = courseURL(raw) {
        Link(destination: url) {
          Label(material.title.components(separatedBy: "\nhttps://").first ?? material.title, systemImage: "doc.text")
            .font(.nextBlock(.subheadline, weight: .semibold))
            .multilineTextAlignment(.leading)
        }
      } else { CourseText(material.title) }
      MaterialLinks(files: material.attachments)
    }
  }
}
