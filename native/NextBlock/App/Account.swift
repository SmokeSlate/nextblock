import CryptoKit
import Foundation
import Security
#if os(iOS)
  import UserNotifications
  extension UNUserNotificationCenter: AccountAlerts {}
#endif

protocol AccountAlerts {
  func removeAllPendingNotificationRequests()
  func removeAllDeliveredNotifications()
}

enum Vault {
  static var query: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "gg.smke.wickcentral.beta.swift",
      kSecAttrAccount as String: "account",
    ]
  }
  // Reusing the iOS bundle keeps the old MAUI sandbox. Never adopt its credentials.
  static func retireLegacyStorage(
    bundleID: String, directory: URL, delete: ([String: Any]) -> OSStatus
  ) throws {
    let manager = FileManager.default
    let entries = try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.isRegularFileKey])
    for file in entries {
      let name = file.lastPathComponent
      guard name.hasPrefix("wc_v1_"), name.hasSuffix(".json") || name.hasSuffix(".json.tmp"),
        try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { continue }
      try manager.removeItem(at: file)
    }
    for key in ["apiToken", "oauthAccess", "oauthRefresh", "oauthExpiresAt"] {
      let status = delete([
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: bundleID + ".microsoft.maui.essentials.preferences",
        kSecAttrAccount as String: "wickcentral." + key,
      ])
      guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.unavailable }
    }
  }
  static func clearAlerts(_ alerts: AccountAlerts) {
    alerts.removeAllPendingNotificationRequests()
    alerts.removeAllDeliveredNotifications()
  }
  #if os(iOS)
    static func retireLegacyStorage(signingOut: Bool = false) throws {
      // Retire the old app's queue once, then preserve local reminders until sign-out.
      let key = "nextblock.retiredMAUIAlerts"
      if signingOut || !UserDefaults.standard.bool(forKey: key) {
        clearAlerts(UNUserNotificationCenter.current())
        UserDefaults.standard.set(true, forKey: key)
      }
      guard let id = Bundle.main.bundleIdentifier else { throw Failure.unavailable }
      let directory = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      try retireLegacyStorage(bundleID: id, directory: directory) { SecItemDelete($0 as CFDictionary) }
    }
  #endif
  static func newKey() -> Data {
    SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
  }
  static func read() throws -> Session? {
    var q = query
    q[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(q as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else { throw Failure.unavailable }
    return try JSONDecoder().decode(Session.self, from: data)
  }
  static func save(_ value: Session) throws {
    var q = query
    let data = try JSONEncoder().encode(value)
    let update = [kSecValueData as String: data]
    let status = SecItemUpdate(q as CFDictionary, update as CFDictionary)
    if status == errSecSuccess { return }
    guard status == errSecItemNotFound else { throw Failure.keychain }
    q[kSecValueData as String] = data
    q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { throw Failure.keychain }
  }
  static let directory = URL.applicationSupportDirectory.appending(path: "NextBlock")
  static let cache = directory.appending(path: "school.sealed")
  static let legacyCache = URL.cachesDirectory.appending(path: "school.sealed")

  static func writePrivate(_ bytes: Data, to url: URL) throws {
    var folder = url.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    if folder.standardizedFileURL.path == directory.standardizedFileURL.path {
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try folder.setResourceValues(values)
    }
    try bytes.write(to: url, options: .atomic)
  }
  static func clear() {
    #if os(iOS)
      try? retireLegacyStorage(signingOut: true)
    #endif
    SecItemDelete(query as CFDictionary)
    try? FileManager.default.removeItem(at: cache)
    try? FileManager.default.removeItem(at: legacyCache)
  }
  static func store(_ value: SchoolData, key: Data, to cache: URL = Vault.cache) throws {
    let bytes = try JSONEncoder().encode(value)
    let sealed = try AES.GCM.seal(bytes, using: SymmetricKey(data: key))
    guard let bytes = sealed.combined else { throw Failure.unavailable }
    try writePrivate(bytes, to: cache)
  }
  static func restore(_ key: Data, from cache: URL = Vault.cache) -> SchoolData? {
    guard let bytes = try? Data(contentsOf: cache),
      let box = try? AES.GCM.SealedBox(combined: bytes),
      let raw = try? AES.GCM.open(box, using: SymmetricKey(data: key))
    else { return nil }
    return try? JSONDecoder().decode(SchoolData.self, from: raw)
  }
}
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
struct API {
  static let host = "nextblock.fyi"
  static let origin = "https://" + host + "/"
  static let client = URLSession(
    configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
  let token: String
  struct Result<T: Decodable>: Decodable {
    let data: T
    let meta: Meta?
  }
  struct Meta: Decodable { let count: Int? }

  static func send(_ req: URLRequest, refreshing: Bool = false) async throws -> Data {
    let (bytes, response) = try await client.data(for: req)
    let code = (response as? HTTPURLResponse)?.statusCode ?? 0
    if refreshing && code == 400 {
      struct OAuthError: Decodable { let error: String }
      if (try? JSONDecoder().decode(OAuthError.self, from: bytes))?.error == "invalid_grant" {
        throw Failure.expired
      }
    }
    if code == 401 { throw Failure.unauthorized }
    guard (200...299).contains(code) else { throw Failure.server(code) }
    return bytes
  }
  static func form(_ path: String, _ fields: [String: String]) async throws -> Data {
    var req = URLRequest(url: URL(string: origin + "oauth/" + path)!, timeoutInterval: 25)
    req.httpMethod = "POST"
    req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    req.httpBody = Data(
      fields.map { $0.key + "=" + $0.value.pathComponent }.joined(separator: "&").utf8)
    return try await send(req, refreshing: fields["grant_type"] == "refresh_token")
  }
  static func exchange(_ fields: [String: String]) async throws -> Session {
    struct Tokens: Decodable {
      let access_token, refresh_token: String
      let expires_in: Double
    }
    var fields = fields
    fields["client_id"] = "wickcentral-native"
    let value = try await JSONDecoder().decode(Tokens.self, from: form("token", fields))
    return Session(
      token: value.access_token, refresh: value.refresh_token,
      expiry: Date().addingTimeInterval(value.expires_in), key: Vault.newKey())
  }
  static func authorize(show: @MainActor (String, URL) -> Void) async throws -> Session {
    struct Start: Decodable { let id, poll_token, display_code, browser_url: String }
    struct Poll: Decodable {
      let status: String
      let code, state: String?
    }
    func base64(_ bytes: Data) -> String {
      bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(
        of: "/", with: "_"
      ).replacingOccurrences(of: "=", with: "")
    }
    func nonce() -> String { base64(Data((0..<32).map { _ in UInt8.random(in: 0...255) })) }
    let verifier = nonce()
    let state = nonce()
    let challenge = base64(Data(SHA256.hash(data: Data(verifier.utf8))))
    let start = try await JSONDecoder().decode(
      Start.self, from: form("native/start", ["code_challenge": challenge, "state": state]))
    guard let url = start.browser_url.secureURL, url.host == host, url.user == nil,
      url.port == nil,
      url.path == "/oauth/native/connect"
    else { throw Failure.invalid }
    try Task.checkCancellation()
    await show(start.display_code, url)
    let until = Date().addingTimeInterval(600)
    while Date() < until {
      try await Task.sleep(for: .seconds(2))
      let poll: Poll
      do {
        poll = try await JSONDecoder().decode(
          Poll.self, from: form("native/poll", ["id": start.id, "poll_token": start.poll_token]))
      } catch let error as URLError
        where [.timedOut, .networkConnectionLost, .notConnectedToInternet].contains(error.code)
      {
        try await Task.sleep(for: .seconds(3))
        continue
      } catch Failure.server(404) { throw Failure.denied }
      if poll.status == "pending" { continue }
      guard poll.status == "approved", poll.state == state, let code = poll.code else {
        throw Failure.denied
      }
      return try await exchange([
        "grant_type": "authorization_code", "code": code, "code_verifier": verifier,
        "redirect_uri": "gg.smke.wickcentral:/oauth2redirect",
      ])
    }
    throw Failure.denied
  }
  func request(_ route: String, _ method: String = "GET", _ body: [String: Any]? = nil) async throws
    -> Data
  {
    let studyBeta = Bundle.main.bundleIdentifier == "fyi.nextblock.studybeta" && route == "study"
    let origin = studyBeta ? "https://beta.nextblock.fyi/" : Self.origin
    guard let url = URL(string: origin + "api/v1/" + route) else { throw Failure.invalid }
    var req = URLRequest(url: url, timeoutInterval: route == "study" ? 100 : 30)
    req.httpMethod = method
    req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    if let body {
      req.httpBody = try JSONSerialization.data(withJSONObject: body)
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    return try await Self.send(req)
  }
  func get<T: Decodable>(_ route: String) async throws -> T {
    try await JSONDecoder().decode(Result<T>.self, from: request(route)).data
  }
  func list<T: Decodable>(_ route: String) async throws -> [T] {
    var rows = [T]()
    let path = route + (route.contains("?") ? "&" : "?") + "limit=500&offset="
    while rows.count <= 10000 {
      let page = try await JSONDecoder().decode(
        Result<[T]>.self, from: request(path + String(rows.count)))
      rows += page.data
      if page.data.isEmpty || rows.count >= (page.meta?.count ?? 0) { break }
    }
    return rows
  }
  func schedule(_ date: Date) async throws -> (days: [Day], meals: [Meal]) {
    let start = School.key(School.add(School.week(date)[0], -14))
    let range = "?start=" + start + "&days=49"
    async let days: [Day] = get("schedule" + range)
    async let meals: [Meal] = list("lunch" + range)
    return try await (days, meals)
  }
  func load(_ date: Date) async throws -> SchoolData {
    async let person: Person = get("me")
    async let prefs: Preferences = get("settings")
    async let courses: [Course] = list("courses")
    async let calendar = schedule(date)
    async let assignments: [Work] = list("assignments?status=all")
    async let tasks: [Work] = list("tasks")
    var data = try await SchoolData(
      person: person, prefs: prefs, courses: courses, days: calendar.days, meals: calendar.meals,
      work: assignments + tasks)
    let today = Date()
    if !data.coversUpcomingSchedule(at: today) {
      data.addSchedule(try await schedule(today))
    }
    data.prepare()
    return data
  }
}
