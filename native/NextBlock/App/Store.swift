import SwiftUI

enum SectionID: String, CaseIterable, Identifiable {
  case day = "Day"
  case work = "Work"
  case classes = "Classes"
  case lunch = "Lunch"
  case search = "Search"
  case settings = "Settings"
  var id: String { rawValue }
  var icon: String {
    switch self {
    case .day: "calendar"
    case .work: "list.bullet"
    case .classes: "book.closed"
    case .lunch: "fork.knife"
    case .search: "magnifyingglass"
    case .settings: "gearshape"
    }
  }
}
enum Sheet: Identifiable {
  #if NEXT_BLOCK_PUSH || os(iOS)
    case schoolAlerts
  #endif
  case work(Work?, day: Date? = nil)
  case period(Period, Date)
  case meal(Date)
  case course(Course)
  case calendar, connections, themes, account, profile, search, settings, appearance, widgets, setup
  var id: String {
    switch self {
    case .work(let w, let day): "work" + (w?.key ?? "") + (day.map(School.key) ?? "")
    case .period(let p, _): p.id
    case .meal: "meal"
    case .course(let c): c.id
    case .calendar: "calendar"
    case .connections: "connections"
    case .themes: "themes"
    case .account: "account"
    case .profile: "profile"
    case .search: "search"
    case .settings: "settings"
    case .appearance: "appearance"
    case .widgets: "widgets"
    case .setup: "setup"
    #if NEXT_BLOCK_PUSH || os(iOS)
      case .schoolAlerts: "schoolAlerts"
    #endif
    }
  }
}
struct PhoneRoute: Hashable {
  let id = UUID()
  let item: Sheet

  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
  func hash(into hasher: inout Hasher) { hasher.combine(id) }
}

@Observable @MainActor
final class Store {
  var data: SchoolData?
  var page: SectionID = .day
  var phonePath: [PhoneRoute] = []

  private var pendingProfileDestination: Sheet?

  func showSection(_ section: SectionID) {
    if isPhone, section == .settings || section == .search {
      open(section == .settings ? .settings : .search)
      return
    }
    pendingProfileDestination = nil
    if case .profile? = sheet { sheet = nil }
    phonePath.removeAll()
    page = section
  }

  func open(_ item: Sheet) {
    if isPhone, case .profile? = sheet {
      pendingProfileDestination = item
      sheet = nil
      return
    }
    guard isPhone, sheet == nil else { sheet = item; return }
    phonePath.append(PhoneRoute(item: item))
  }

  func sheetDismissed() {
    guard let destination = pendingProfileDestination else { return }
    pendingProfileDestination = nil
    phonePath.append(PhoneRoute(item: destination))
  }

  var date = Date()
  var now = Date()
  var week = false
  private(set) var sheetID = UUID()
  var sheet: Sheet? { didSet { sheetID = UUID() } }
  func closeSheet(_ owner: UUID) {
    if sheetID == owner { sheet = nil }
  }
  var message: String?
  var busy = false
  var saving = false
  var starting = true
  var preview = false
  var approval: (String, URL, Date)?
  var liveMessage = ""
  var widgetMessage = ""
  var assignmentFilter = "Upcoming"
  var look: Look = read("look", Look()) {
    didSet {
      write("look", look)
      if oldValue.theme != look.theme { publish() }
      if oldValue.live != look.live { Task { await updateLive() } }
    }
  }
  var themes: [Theme] = read("themes", []) { didSet { write("themes", themes) } }
  private var session: SessionAccess?
  private var waitingForKeychain = false
  private var retrySync = false
  private var retryReadAt: Date?
  private var edits: [TaskEdit] = []
  private var editRevision = 0
  private var journal: TaskJournal?
  private var journalAccount: String?
  private let openJournal: (String) throws -> TaskJournal
  private let sendEdit: (TaskEdit, String) async throws -> Void
  private let scheduleFile: URL
  var pendingCount: Int { edits.count }
  private(set) var rejectedTask: Work?
  private let loadSchool: (String, Date) async throws -> SchoolData
  var canResume: Bool { waitingForKeychain || session != nil }
  private(set) var remember: Bool
  init(
    remember: Bool = true,
    scheduleFile: URL = Vault.cache,
    openJournal: @escaping (String) throws -> TaskJournal = TaskJournal.open,
    sendEdit: @escaping (TaskEdit, String) async throws -> Void = { try await $0.send(token: $1) },
    loadSchool: @escaping (String, Date) async throws -> SchoolData = { token, target in
      try await API(token: token).load(target)
    }
  ) {
    self.scheduleFile = scheduleFile
    self.openJournal = openJournal
    self.sendEdit = sendEdit
    self.loadSchool = loadSchool
    self.remember = remember
  }
  private var pending: Task<Void, Never>?
  private var epoch = UUID()
  private var snapshot: WickWidgetSnapshot?
  private static func read<T: Decodable>(_ key: String, _ fallback: T) -> T {
    guard let bytes = UserDefaults.standard.data(forKey: key) else { return fallback }
    return (try? JSONDecoder().decode(T.self, from: bytes)) ?? fallback
  }
  private func write<T: Encodable>(_ key: String, _ value: T) {
    UserDefaults.standard.set(try? JSONEncoder().encode(value), forKey: key)
  }
  func start() async {
    guard starting else { return }
    starting = false
    #if DEBUG
      if ProcessInfo.processInfo.arguments.contains("-sample") {
        preview = true
        data = Sample.school()
        #if os(iOS)
          let args = ProcessInfo.processInfo.arguments
          look.phoneStack = args.contains("-stack")
          if args.contains("-work") { page = .work }
          if args.contains("-lunch") { page = .lunch }
          if args.contains("-classes") { page = .classes }
          if args.contains("-profile") { sheet = .profile }
          if args.contains("-setup") { sheet = .setup }
          if args.contains("-account") { open(.account) }
          if args.contains("-edit") { sheet = .work(data?.work.first(where: { $0.personal })) }
          if args.contains("-block"),
            let p = data?.day(date)?.slots.first(where: { $0.block != nil })
          {
            open(.period(p, date))
          }
        #endif
        publish()
        await updateLive(manual: true)
        return
      }
    #endif
    await restoreLogin()
  }
  func setSession(_ value: Session) {
    session = SessionAccess(value, save: remember ? Vault.save : nil) { token in
      try await API.exchange(["grant_type": "refresh_token", "refresh_token": token])
    }
    #if NEXT_BLOCK_PUSH || os(iOS)
      #if NEXT_BLOCK_PUSH
        SchoolAlerts.shared.connect(remember && value.refresh != nil ? session : nil)
      #else
        SchoolAlerts.shared.connect(remember ? session : nil)
      #endif
    #endif
  }
  private func restoreLogin() async {
    do {
      #if os(iOS)
        guard UIApplication.shared.isProtectedDataAvailable else { throw Failure.unavailable }
        try Vault.retireLegacyStorage()
      #endif
      let saved = try Vault.read()
      waitingForKeychain = false
      message = nil
      guard let saved else {
        publish()
        await updateLive()
        return
      }
      remember = true
      setSession(saved)
      if let cached = Vault.restore(saved.key, from: scheduleFile)
        ?? Vault.restore(saved.key, from: Vault.legacyCache)
      {
        try install(cached)
      }
      if data != nil { publish() }
      await reload()
    } catch {
      waitingForKeychain = true
      message = error.localizedDescription
    }
  }
  func resume() async {
    guard !starting, !busy, !saving, !preview else { return }
    if waitingForKeychain {
      await restoreLogin()
    } else if session != nil && (!edits.isEmpty || retrySync || data == nil || session?.needsSave == true) {
      await reload()
    }
  }
  func login(_ token: String?, remember: Bool) {
    guard !busy else { return }
    if session != nil { logout() }
    busy = true
    message = nil
    self.remember = remember
    if !remember { publish() }
    let id = epoch
    pending = Task {
      do {
        let next: Session
        if let token {
          let value = token.trimmingCharacters(in: .whitespacesAndNewlines)
          guard value.range(of: "^wc_pat_[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil
          else { throw Failure.invalid }
          next = Session(token: value, key: Vault.newKey())
        } else {
          next = try await API.authorize {
            if id == self.epoch { self.approval = ($0, $1, Date().addingTimeInterval(600)) }
          }
        }
        guard id == epoch else { return }
        setSession(next)
        session?.persist()
        approval = nil
        busy = false
        await reload()
        #if os(iOS)
          if id == epoch, data != nil, UIDevice.current.userInterfaceIdiom == .phone,
            look.phoneStack == nil
          {
            sheet = .setup
          }
        #endif
      } catch {
        guard id == epoch else { return }
        approval = nil
        message = error.localizedDescription
        busy = false
      }
    }
  }
  func logout() {
    epoch = UUID()
    waitingForKeychain = false
    retrySync = false
    retryReadAt = nil
    #if NEXT_BLOCK_PUSH || os(iOS)
      SchoolAlerts.shared.signOut()
    #endif
    session?.invalidate()
    pending?.cancel()
    pending = nil
    let old = session?.value
    session = nil
    rejectedTask = nil
    journal = nil
    journalAccount = nil
    edits = []
    data = nil
    preview = false
    busy = false
    saving = false
    approval = nil
    message = nil
    sheet = nil
    pendingProfileDestination = nil
    phonePath.removeAll()
    page = .day
    date = .now
    week = false
    Vault.clear()
    publish()
    Task {
      await updateLive()
      if let refresh = old?.refresh {
        _ = try? await API.form("revoke", ["client_id": "wickcentral-native", "token": refresh])
      }
    }
  }
  func install(_ school: SchoolData) throws {
    var school = school
    if remember, let account = school.person.id?.nonempty {
      if journalAccount != account {
        guard journalAccount == nil else { throw Failure.expired }
        let opened = try openJournal(account)
        edits = try opened.read()
        journal = opened
        journalAccount = account
      }
      for edit in edits { edit.apply(to: &school) }
    } else if journal != nil {
      throw Failure.expired
    }
    data = school
  }

  private func enqueue(_ edit: TaskEdit, journal: TaskJournal, close: Bool) throws {
    let next = edits + [edit]
    try journal.write(next)
    edits = next
    editRevision += 1
    if var school = data {
      edit.apply(to: &school)
      data = school
    }
    if close { sheet = nil }
    publish()
    if !busy && retryReadAt == nil { Task { await reload() } }
  }

  func discardRejected(_ task: Work) async {
    guard !busy, rejectedTask?.id == task.id, let journal else { return }
    do {
      let remaining = edits.filter { $0.task.id != task.id }
      try journal.write(remaining)
      edits = remaining
      rejectedTask = nil
      await reload()
    } catch { message = error.localizedDescription }
  }

  private func flush(_ session: SessionAccess, epoch id: UUID) async throws -> Failure? {
    guard let journal, !edits.isEmpty, let school = data else { return nil }
    // Keep acknowledged changes visible if the subsequent schedule read fails.
    try Vault.store(school, key: session.value.key, to: scheduleFile)
    var blocked = Set<String>()
    var failure: Failure?
    var index = 0
    for edit in edits {
      if blocked.contains(edit.task.id) {
        index += 1
        continue
      }
      do {
        try await session.perform { token in try await sendEdit(edit, token) }
      } catch Failure.server(404) where edit.method == "DELETE" {
        // A prior attempt may have succeeded before the connection broke.
      } catch Failure.server(let code) where [400, 403, 404, 409, 422].contains(code) {
        guard id == epoch else { throw CancellationError() }
        if failure == nil {
          rejectedTask = edit.task
          failure = .server(code)
        }
        blocked.insert(edit.task.id)
        index += 1
        continue
      }
      guard id == epoch else { throw CancellationError() }
      var remaining = edits
      remaining.remove(at: index)
      try journal.write(remaining)
      edits = remaining
      if rejectedTask?.id == edit.task.id { rejectedTask = nil }
    }
    return failure
  }

  func reload() async {
    guard !busy, let session else { return }
    let id = epoch
    busy = true
    let target = date
    var followUp = false
    let revision = editRevision
    if retryReadAt == nil { message = nil }
    defer {
      if id == epoch {
        busy = false
        if followUp || (School.key(date) != School.key(target) && data?.day(date) == nil) {
          Task { await reload() }
        }
      }
    }
    do {
      let rejection = try await flush(session, epoch: id)
      let incoming = try await session.perform { token in
        try await loadSchool(token, target)
      }
      guard id == epoch else { return }
      try install(incoming)
      #if os(iOS) && !NEXT_BLOCK_PUSH
        if remember { SchoolAlerts.shared.sync(incoming) }
      #endif
      message = rejection?.localizedDescription
      retrySync = false
      retryReadAt = nil
      if remember {
        do {
          try Vault.store(incoming, key: session.value.key, to: scheduleFile)
        } catch {
          message = "Couldn’t save the offline schedule. " + error.localizedDescription
        }
        if session.needsSave { message = Failure.keychain.localizedDescription }
      }
      publish()
      await updateLive()
      // Include edits made while syncing and those recovered on a fresh sign-in.
      followUp = revision != editRevision || (rejection == nil && !edits.isEmpty)
    } catch {
      guard id == epoch else { return }
      if case Failure.expired = error {
        logout()
        message = error.localizedDescription
      } else {
        retrySync = true
        // A cancelled foreground refresh must not strand a durable edit.
        switch (error as? URLError)?.code {
        case .notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotConnectToHost,
          .cannotFindHost, .dnsLookupFailed, .dataNotAllowed:
          retryReadAt = Date().addingTimeInterval(20)
        default:
          retryReadAt = nil
        }
        if !edits.isEmpty {
          if case Failure.server(let code) = error, (400..<500).contains(code), code != 429 {
            retryReadAt = nil
          } else {
            retryReadAt = Date().addingTimeInterval(20)
          }
          message = "Task changes are saved on this device. " + error.localizedDescription
        } else {
          message = (data == nil ? "" : "Showing the last sync. ") + error.localizedDescription
        }
      }
    }
  }
  func choose(_ day: Date) {
    date = day
    guard let data, !preview else { return }
    if data.day(School.add(day, 7)) == nil || data.day(School.add(day, -6)) == nil {
      Task { await reload() }
    }
  }
  func tick(at instant: Date = Date(), connected: Bool = true) async {
    let canRefresh = !preview && !saving && !busy
    if canRefresh, connected, let retryReadAt, instant >= retryReadAt {
      await reload()
    }
    guard data != nil else { return }
    let previous = now
    now = instant
    if School.key(previous) != School.key(now), School.key(date) == School.key(previous) {
      choose(now)
    }
    if canRefresh, retryReadAt == nil, let data, now.timeIntervalSince(data.updated) > 300,
      message == nil
    {
      await reload()
    }
    await updateLive()
  }
  func publish(using writeSnapshot: @MainActor (WickWidgetSnapshot?) throws -> Void = WidgetSync.publish) {
    if remember, let data, data.day(.now) == nil { return }
    let theme = look.theme
    snapshot = remember ? data?.snapshot([theme.name, theme.codes[3], theme.codes[14]].joined(separator: "|")) : nil
    do {
      try writeSnapshot(snapshot)
      widgetMessage = snapshot == nil ? "" : "Schedule and assignments updated"
    } catch { widgetMessage = error.localizedDescription }
  }
  func updateLive(manual: Bool = false) async {
    #if os(iOS)
      do {
        liveMessage = try await WidgetSync.update(snapshot, enabled: remember && look.live, manual: manual)
      } catch { liveMessage = error.localizedDescription }
    #endif
  }
  @discardableResult
  func saveChanges(
    _ path: String, _ method: String, _ body: [String: Any]? = nil, close: Bool = true
  )
    async -> Bool
  {
    if remember, !preview, let session, let data, path == "tasks" || path.hasPrefix("tasks/") {
      do {
        guard let journal else {
          message = "Refresh your account once while online to enable offline task editing."
          return false
        }
        guard !session.needsSave else { throw Failure.keychain }
        let edit = try TaskEdit(path: path, method: method, fields: body, in: data)
        try enqueue(edit, journal: journal, close: close)
        return true
      } catch {
        message = "Couldn’t save this task on your device. " + error.localizedDescription
        return false
      }
    }
    guard !saving, !busy else {
      message = "An update is in progress. Try saving again in a moment."
      return false
    }
    if retryReadAt != nil {
      message = "Could not save while disconnected. Refresh and try saving again."
      return false
    }
    if preview {
      message = "Sample data is read-only."
      return false
    }
    let id = epoch
    let owner = sheetID
    saving = true
    defer { if id == epoch { saving = false } }
    do {
      guard let session else { return false }
      _ = try await session.perform { token in
        try await API(token: token).request(path, method, body)
      }
      guard id == epoch else { return false }
      if close { closeSheet(owner) }
      await reload()
      return true
    } catch {
      guard id == epoch else { return false }
      if case Failure.expired = error { logout() }
      message = error.localizedDescription
      return false
    }
  }
  func study(_ body: [String: String]?) async throws -> StudyBoard {
    guard let session else { throw Failure.unavailable }
    return try await session.perform { token in
      let bytes = try await API(token: token).request("study", body == nil ? "GET" : "POST", body)
      return try JSONDecoder().decode(API.Result<StudyBoard>.self, from: bytes).data
    }
  }

  func classroomStream() async throws -> ClassroomStream {
    guard let session else { throw Failure.unavailable }
    return try await session.perform { token in
      try await JSONDecoder().decode(ClassroomStream.self, from: API(token: token).request("stream"))
    }
  }

  func toggle(_ w: Work) async {
    guard w.canToggle else { return }
    await saveChanges(
      w.endpoint + (w.personal ? "" : "/completion"), "PATCH", ["done": !w.finished], close: false
    )
  }
}
