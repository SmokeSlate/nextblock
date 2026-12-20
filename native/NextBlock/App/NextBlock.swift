import Network
import SwiftUI
#if os(iOS)
  import UIKit
#endif

@main
struct NextBlockApp: App {
  @State private var store = Store()
  #if NEXT_BLOCK_PUSH || os(iOS)
    #if os(iOS)
      @UIApplicationDelegateAdaptor(SchoolAlertDelegate.self) private var schoolAlerts
    #else
      @NSApplicationDelegateAdaptor(SchoolAlertDelegate.self) private var schoolAlerts
    #endif
  #endif

  #if os(iOS)
    init() {
      // System bars and segmented pickers don't inherit the SwiftUI font environment.
      guard let face = UIFont(name: Font.nextBlockFace(.semibold), size: 17),
        let large = UIFont(name: Font.nextBlockFace(.bold), size: 34),
        let filter = UIFont(name: Font.nextBlockFace(.medium), size: 13)
      else {
        assertionFailure("Next Block Display is missing from the app bundle")
        return
      }
      let navigation = UINavigationBar.appearance()
      navigation.titleTextAttributes = [.font: face]
      navigation.largeTitleTextAttributes = [.font: large]
      for state in [UIControl.State.normal, .selected] {
        UITabBarItem.appearance().setTitleTextAttributes([.font: face.withSize(10)], for: state)
        UISegmentedControl.appearance().setTitleTextAttributes([.font: state == .selected ? face.withSize(13) : filter], for: state)
      }
    }
  #endif

  var body: some Scene {
    WindowGroup("Next Block") {
      Root().environment(store)
        #if os(iOS)
          .font(.nextBlock(.body))
        #endif
        .environment(\.timeZone, School.zone)
        .preferredColorScheme(store.look.appearance)
        .tint(store.look.accent)
        .task { await store.start() }
        .onOpenURL { url in
          if url.scheme == "nextblock" {
            store.showSection(.day)
            store.choose(.now)
          }
        }
        #if os(macOS)
          .frame(minWidth: 740, minHeight: 540)
        #endif
    }
    #if os(iOS)
      .backgroundTask(.appRefresh(WidgetSync.identifier)) {
        await WidgetSync.backgroundRefresh()
        #if !NEXT_BLOCK_PUSH
          await store.refreshAlerts()
        #endif
      }
    #endif
    #if os(macOS)
      .defaultSize(width: 1280, height: 820)
      .windowStyle(.hiddenTitleBar)
    #endif
    .commands {
      CommandGroup(replacing: .newItem) {
        Button("Add task") { store.sheet = .work(nil) }.keyboardShortcut("n")
          .disabled(store.data == nil)
      }
      CommandMenu("Schedule") {
        Button("Today") {
          store.showSection(.day)
          store.choose(.now)
        }.keyboardShortcut("t")
        Button("Refresh") { Task { await store.reload() } }.keyboardShortcut("r")
        ForEach(SectionID.allCases.indices, id: \.self) { i in
          Button(SectionID.allCases[i].rawValue) { store.showSection(SectionID.allCases[i]) }
            .keyboardShortcut(KeyEquivalent(Character(String(i + 1))))
        }
      }
    }
  }
}
var isPhone: Bool {
  #if os(iOS)
    return UIDevice.current.userInterfaceIdiom == .phone
  #else
    return false
  #endif
}
struct Root: View {
  @Environment(Store.self) var store
  @Environment(\.colorScheme) var scheme
  @Environment(\.scenePhase) var phase
  @Environment(\.accessibilityReduceMotion) var reduce
  var body: some View {
    @Bindable var s = store
    ZStack {
      store.look.paper(scheme).ignoresSafeArea()
      if let data = store.data {
        Group {
          #if os(iOS)
            if isPhone { PhoneHome(data: data) } else { desktop(data) }
          #else
            desktop(data)
          #endif
        }
        #if NEXT_BLOCK_PUSH || os(iOS)
          .onChange(of: SchoolAlerts.shared.openInbox && store.sheet == nil, initial: true) { _, open in
            guard open, SchoolAlerts.shared.available else { return }
            SchoolAlerts.shared.openInbox = false
            store.sheet = .schoolAlerts
          }
        #endif
        .safeAreaInset(edge: .top) {
          if store.pendingCount > 0 {
            TaskSyncStatus().environment(store)
          }
        }
        .sheet(item: $s.sheet, onDismiss: { store.sheetDismissed() }) { item in
          Detail(item: item, data: data).environment(store).environment(\.timeZone, School.zone)
        }
      } else if store.starting || (store.busy && store.approval == nil && store.message == nil) {
        VStack(spacing: 20) {
          Brand().font(.nextBlock(.title, weight: .semibold))
          ProgressView()
          if !store.canResume && !store.starting {
            Button("Cancel") { store.logout() }.buttonStyle(.plain)
          }
        }
      } else if store.canResume {
        VStack(spacing: 18) {
          Brand().font(.nextBlock(.title, weight: .semibold))
          Text(store.message ?? "Connecting to Next Block…")
            .multilineTextAlignment(.center).foregroundStyle(.secondary)
          Button("Retry") { Task { await store.resume() } }.buttonStyle(.borderedProminent)
          Button("Sign out", role: .destructive) { store.logout() }
        }.padding(24)
      } else {
        Login()
      }
    }
    .foregroundStyle(store.look.ink(scheme))
    .animation(.easeOut(duration: 0.22), value: store.data != nil)
    .animation(.easeInOut(duration: 0.22), value: store.look.theme.codes)
    .transaction { if store.look.reduce || reduce { $0.disablesAnimations = true } }
    .environment(\.reduceAppMotion, reduce || store.look.reduce)
    #if os(iOS)
      .onReceive(NotificationCenter.default.publisher(for: UIApplication.protectedDataDidBecomeAvailableNotification)) { _ in
        Task { await store.resume() }
      }
    #endif
    .task(id: phase) {
      #if os(iOS)
        if phase == .background { WidgetSync.scheduleRefresh() }
      #endif
      guard phase == .active else { return }
      let monitor = NWPathMonitor()
      monitor.start(queue: .global(qos: .utility))
      defer { monitor.cancel() }
      await store.resume()
      while !Task.isCancelled {
        await store.tick(connected: monitor.currentPath.status != .unsatisfied)
        do { try await Task.sleep(for: .seconds(20)) } catch { return }
      }
    }
  }
  func desktop(_ data: SchoolData) -> some View {
    GeometryReader { geo in
      let wide = geo.size.width >= 810
      HStack(spacing: 0) {
        if wide { Rail(vertical: true) }
        VStack(spacing: 0) {
          if store.preview {
            Text("Sample schedule").font(.nextBlock(.caption)).foregroundStyle(.secondary)
          }
          if let message = store.message {
            HStack {
              Text(message).font(.nextBlock(.callout))
              Button("Retry") { Task { await store.reload() } }
              Button("Dismiss", systemImage: "xmark") { store.message = nil }.labelStyle(
                .iconOnly)
            }.padding(10)
          }
          Group {
            switch store.page {
            case .day: Schedule(data: data)
            case .work: WorkPage(data: data)
            case .classes: Classes(data: data)
            case .lunch: Lunch(data: data)
            case .search: Search(data: data)
            case .settings: Options(data: data)
            }
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .transition(.opacity)
          if !wide { Rail(vertical: false) }
        }
        #if os(macOS)
          .padding(.top, 14)
        #endif
      }
      .animation(
        reduce || store.look.reduce ? nil : .easeInOut(duration: 0.16), value: store.page)
    }
  }
}
struct Brand: View {
  var body: some View {
    HStack(spacing: 8) {
      Mark().frame(width: 28, height: 30)
      Text("Next Block").tracking(-0.8)
    }
  }
}
struct Mark: View {
  var body: some View {
    VStack(spacing: 2) {
      Capsule().frame(width: 8, height: 5)
      Capsule().frame(width: 18, height: 5)
      Capsule().frame(width: 25, height: 5)
      Capsule().frame(width: 5, height: 6)
    }
    .accessibilityHidden(true)
  }
}
struct Login: View {
  @Environment(Store.self) var s
  @Environment(\.reduceAppMotion) private var reduce
  @State private var appeared = false
  @State private var token = ""
  @State private var show = false
  @State private var remember = true
  @Environment(\.openURL) var openURL
  var body: some View {
    GeometryReader { g in
      let wide = g.size.width > 800
      ScrollView {
        let layout =
          wide ? AnyLayout(HStackLayout(spacing: 46)) : AnyLayout(VStackLayout(spacing: 26))
        layout {
          ZStack(alignment: .bottomTrailing) {
            Image("Campus").resizable().scaledToFit().frame(maxWidth: wide ? 510 : 345)
              .offset(y: appeared || reduce ? 0 : 16)
              .opacity(appeared || reduce ? 1 : 0)
              .animation(reduce ? nil : .smooth(duration: 0.44), value: appeared)
              .accessibilityHidden(true)
            VStack(alignment: .leading) {
              HStack(spacing: 12) {
                Brand().font(.nextBlock(size: wide ? 28 : 22, weight: .semibold))
              }
              Spacer()
              if wide {
                Text("Your school day,\nin one place.").font(
                  s.look.heading(46)
                ).tracking(-1.6)
                Text("Classes, assignments, and both lunch menus.").font(.nextBlock(.title3))
                Spacer()
              }
            }.padding(wide ? 38 : 20).frame(maxWidth: .infinity, alignment: .leading)
          }.frame(height: wide ? max(510, g.size.height - 74) : 230)
            .foregroundStyle(.white).tile(s.look.accent, radius: wide ? 32 : 22)
            .clipShape(RoundedRectangle(cornerRadius: wide ? 32 : 22, style: .continuous))
          VStack(alignment: .leading, spacing: 18) {
            Text(wide ? "Sign in" : "Your school day").font(s.look.heading(wide ? 37 : 32))
              .tracking(-1)
            Text(
              wide
                ? "Use your existing Next Block account."
                : "See what’s next, plan your work, and check lunch at both schools."
            )
            .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            #if os(iOS)
              if isPhone && s.approval == nil && !show { LoginTiles() }
            #endif
            if let approval = s.approval {
              VStack(alignment: .leading, spacing: 8) {
                Text("Your sign-in code").font(.nextBlock(.footnote, weight: .semibold))
                Text(approval.0).font(.nextBlock(.title, weight: .bold)).tracking(3)
                Text(
                  "Only approve a matching code in Next Block. Return here to finish signing in."
                ).font(.nextBlock(.callout))
                HStack {
                  ProgressView().controlSize(.small)
                  Text("Waiting for approval").font(.nextBlock(.caption))
                  Spacer()
                  Text(
                    timerInterval: approval.2.addingTimeInterval(-600)...approval.2,
                    countsDown: true
                  )
                  .font(.nextBlock(.caption).monospacedDigit()).frame(width: 52)
                }
              }.padding().background(.thinMaterial, in: RoundedRectangle(cornerRadius: 18))
              primary("Open Next Block") { openURL(approval.1) }
              Button("Cancel") { s.logout() }
            } else {
              primary("Sign in with Next Block") { s.login(nil, remember: true) }
              if let message = s.message { Text(message).foregroundStyle(.red).font(.nextBlock(.callout)) }
              Divider()
              DisclosureGroup("Use a personal token instead", isExpanded: $show) {
                VStack(alignment: .leading, spacing: 14) {
                  SecureField("wc_pat_…", text: $token).textFieldStyle(.roundedBorder)
                  Toggle("Stay signed in", isOn: $remember)
                  primary("Connect with token") {
                    s.login(token, remember: remember)
                    token = ""
                  }
                  Link(
                    "Create a token in Next Block",
                    destination: URL(string: API.origin + "#settings/access")!)
                }.padding(.top, 10)
              }.font(.nextBlock(.body, weight: .medium))
              Divider()
              Label("Your saved sign-in is protected by Keychain.", systemImage: "checkmark.shield")
                .font(.nextBlock(.callout)).foregroundStyle(.secondary)
            }
          }.padding(.horizontal, wide ? 24 : 12).frame(
            maxWidth: wide ? min(g.size.width * 0.4, 485) : .infinity, alignment: .leading)
        }.padding(wide ? 36 : 14).frame(maxWidth: 1500, minHeight: g.size.height)
          .onAppear { appeared = true }
      }
    }
  }
  func primary(_ title: String, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label(title, systemImage: "arrow.right").font(.nextBlock(.headline)).frame(maxWidth: .infinity).padding(
        .vertical, 15
      )
      .foregroundStyle(s.look.accent.contrast).tile(s.look.accent, radius: 28)
    }.buttonStyle(Press())
  }
}
struct Rail: View {
  @Environment(Store.self) var s
  @Environment(\.reduceAppMotion) private var reduce
  @Namespace private var selection
  let vertical: Bool
  var body: some View {
    let layout =
      vertical ? AnyLayout(VStackLayout(spacing: 14)) : AnyLayout(HStackLayout(spacing: 1))
    layout {
      if vertical {
        Mark().padding(.bottom, 12)
      }
      ForEach(SectionID.allCases) { page in
        if vertical && page == .search {
          Spacer()
          Button {
            Task { await s.reload() }
          } label: {
            Image(systemName: "arrow.triangle.2.circlepath").frame(width: 44, height: 44)
              .symbolEffect(.rotate, isActive: s.busy && !reduce)
          }.help("Refresh")
        }
        Button {
          s.page = page
        } label: {
          VStack(spacing: 4) {
            Image(systemName: page.icon).font(.system(size: vertical ? 19 : 17))
            if !vertical {
              Text(page.rawValue).font(.nextBlock(size: 10, weight: .medium)).lineLimit(1)
                .minimumScaleFactor(0.75)
            }
          }
          .frame(maxWidth: vertical ? 44 : .infinity, minHeight: vertical ? 44 : 49)
          .foregroundStyle(s.page == page ? s.look.accent : Color.white)
          .background {
            if s.page == page {
              RoundedRectangle(cornerRadius: 13).fill(.white)
                .matchedGeometryEffect(id: "page", in: selection)
            }
          }
        }.accessibilityLabel(page.rawValue).help(page.rawValue)
          .accessibilityAddTraits(s.page == page ? .isSelected : [])
      }
      Menu {
        Button("Connections", systemImage: "link") { s.sheet = .connections }
        Button("Appearance", systemImage: "paintpalette") { s.page = .settings }
        Button("Refresh", systemImage: "arrow.clockwise") { Task { await s.reload() } }
        Divider()
        Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
          s.logout()
        }
      } label: {
        Text(
          String((s.data?.person.name?.nonempty ?? s.data?.person.email ?? "N").prefix(1))
            .uppercased()
        )
        .font(.nextBlock(.caption, weight: .bold)).foregroundStyle(s.look.accent).frame(width: 31, height: 31)
        .background(.white, in: Circle())
      }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().accessibilityLabel(
        "Account")
    }
    .buttonStyle(Press()).foregroundStyle(Color.white)
    .animation(reduce ? nil : .snappy(duration: 0.26, extraBounce: 0.02), value: s.page)
    .padding(vertical ? 10 : 6).padding(.vertical, vertical ? 14 : 0)
    .glass(RoundedRectangle(cornerRadius: vertical ? 22 : 21), color: s.look.accent.opacity(0.92))
    .padding(vertical ? 9 : 6)
  }
}

private struct TaskSyncStatus: View {
  @Environment(Store.self) var store
  @State private var discard: Work?
  var body: some View {
    HStack {
      Text(store.pendingCount == 1 ? "1 pending task change" : "\(store.pendingCount) pending task changes")
      Button("Sync") { Task { await store.reload() } }
      if let task = store.rejectedTask {
        Button("Review") { discard = task }
      }
    }.font(.nextBlock(.footnote)).padding(6).disabled(store.busy)
      .alert("Couldn’t sync \(discard?.title ?? "task")", isPresented: Binding(
        get: { discard != nil }, set: { if !$0 { discard = nil } }
      ), presenting: discard) { task in
        Button("Keep changes", role: .cancel) {}
        Button("Discard changes", role: .destructive) { Task { await store.discardRejected(task) } }
      } message: { _ in
        Text("Discard all pending changes for this task and reload the server copy?")
      }
  }
}
