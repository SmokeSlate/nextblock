import CryptoKit
import Foundation
import Security

struct TaskEdit: Codable {
  let method: String
  let task: Work
  let payload: Data?

  init(path: String, method: String, fields: [String: Any]?, in school: SchoolData) throws {
    var fields = fields ?? [:]
    var item: Work
    if method == "POST", path == "tasks", let title = fields["title"] as? String {
      let id = UUID().uuidString.lowercased()
      fields["client_id"] = id
      item = Work(id: id, title: title)
    } else if method == "PATCH" || method == "DELETE",
      let current = school.work.first(where: { $0.personal && $0.endpoint == path })
    {
      item = current
    } else {
      throw Failure.invalid
    }
    task = Self.updating(item, with: fields)
    self.method = method
    payload = method == "DELETE" ? nil : try JSONSerialization.data(withJSONObject: fields)
  }

  // Match WorkEditor.changes. An explicit null clears an optional value.
  private static func updating(_ original: Work, with fields: [String: Any]) -> Work {
    var item = original
    if let title = fields["title"] as? String { item.title = title }
    if let notes = fields["notes"] { item.notes = notes as? String }
    if let done = fields["done"] { item.done = done as? Bool }
    if let notify = fields["notify"] { item.notify = notify as? Bool }
    if let date = fields["due_date"] { item.due_date = date as? String }
    if let time = fields["due_time"] { item.due_time = time as? String }
    if let estimate = fields["estimate_minutes"] { item.estimate_minutes = estimate as? Int }
    return item
  }

  func apply(to school: inout SchoolData) {
    var task = self.task
    if let index = school.work.firstIndex(where: { $0.personal && $0.id == task.id }) {
      let current = school.work[index]
      if method == "PATCH", let payload,
        let fields = try? JSONSerialization.jsonObject(with: payload) as? [String: Any]
      {
        task = Self.updating(current, with: fields)
      }
      if method != "DELETE", current.due_date == task.due_date,
        current.due_time == task.due_time, current.due_at == task.due_at {
        school.work[index] = task
        return
      }
      school.work.remove(at: index)
    }
    guard method != "DELETE" else { return }
    // The loaded list is already sorted. Insert after other equal deadlines.
    let due = task.deadline ?? .distantFuture
    var lower = 0
    var upper = school.work.count
    while lower < upper {
      let mid = (lower + upper) / 2
      if (school.work[mid].deadline ?? .distantFuture) <= due { lower = mid + 1 }
      else { upper = mid }
    }
    school.work.insert(task, at: lower)
  }

  func send(token: String) async throws {
    let body = try payload.flatMap { try JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    let path = method == "POST" ? "tasks" : task.endpoint
    let result = try await API(token: token).request(path, method, body)
    if method == "POST" {
      let created = try JSONDecoder().decode(API.Result<Work>.self, from: result)
      guard created.data.id == task.id else { throw Failure.server(409) }
    }
  }
}

// A sign-in key is destroyed on logout. Keep unsent changes under a separate
// device-only key so the same account can recover them after reauthorization.
struct TaskJournal {
  let file: URL
  let key: Data

  static func open(account: String) throws -> TaskJournal {
    let name = SHA256.hash(data: Data(account.utf8)).map { String(format: "%02x", $0) }.joined()
    let file = Vault.directory.appending(path: name + ".tasks")
    var query = Vault.query
    query[kSecAttrAccount as String] = "tasks." + name
    var read = query
    read[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(read as CFDictionary, &result)
    if status == errSecSuccess, let key = result as? Data { return TaskJournal(file: file, key: key) }
    guard status == errSecItemNotFound, !FileManager.default.fileExists(atPath: file.path)
    else { throw Failure.unavailable }
    let key = Vault.newKey()
    query[kSecValueData as String] = key
    query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { throw Failure.keychain }
    return TaskJournal(file: file, key: key)
  }

  func read() throws -> [TaskEdit] {
    let bytes: Data
    do { bytes = try Data(contentsOf: file) }
    catch CocoaError.fileReadNoSuchFile { return [] }
    let box = try AES.GCM.SealedBox(combined: bytes)
    let raw = try AES.GCM.open(box, using: SymmetricKey(data: key))
    return try JSONDecoder().decode([TaskEdit].self, from: raw)
  }

  func write(_ changes: [TaskEdit]) throws {
    if changes.isEmpty {
      try FileManager.default.removeItem(at: file)
      return
    }
    let bytes = try JSONEncoder().encode(changes)
    let sealed = try AES.GCM.seal(bytes, using: SymmetricKey(data: key))
    guard let combined = sealed.combined else { throw Failure.unavailable }
    try Vault.writePrivate(combined, to: file)
  }
}
