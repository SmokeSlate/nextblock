#if os(iOS)
  import SwiftUI

  struct PhoneOptions: View {
    @Environment(Store.self) private var s
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    private var largeText: Bool { typeSize.isAccessibilitySize }
    let data: SchoolData, item: Sheet
    @State private var confirm = false
    var stack: Bool { s.look.phoneStack == true }
    var body: some View {
      Group {
        switch item {
        case .profile: profile
        case .appearance: appearance
        case .widgets: widgets
        case .setup: setup
        default: settings
        }
      }.confirmationDialog(
        "Sign out of Next Block on this iPhone?", isPresented: $confirm, titleVisibility: .visible
      ) {
        Button("Sign out", role: .destructive) { s.logout() }
      }
    }
    func badge(_ image: String, _ n: Int) -> some View {
      let color = s.look.shade(n, scheme)
      return Image(systemName: image).font(.nextBlock(size: 16, weight: .medium)).frame(
        width: 32, height: 32
      )
      .foregroundStyle(color.contrast).tile(color, radius: 10)
    }
    func row(
      _ name: String, _ image: String, _ index: Int, _ destination: Sheet, _ detail: String = ""
    ) -> some View {
      Button {
        s.open(destination)
      } label: {
        HStack(spacing: 12) {
          badge(image, index)
          if largeText {
            VStack(alignment: .leading, spacing: 2) {
              Text(name)
              if !detail.isEmpty { Text(detail).foregroundStyle(.secondary).font(.nextBlock(.subheadline)) }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
          } else {
            Text(name)
            Spacer()
            if !detail.isEmpty { Text(detail).foregroundStyle(.secondary).font(.nextBlock(.subheadline)) }
          }
          Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
        }.frame(minHeight: 40)
      }.buttonStyle(Press())
    }
    var person: some View {
      let name = data.person.name?.nonempty ?? data.person.email
      let color = s.look.shade(15, scheme)
      return Button {
        s.open(.account)
      } label: {
        HStack(spacing: 13) {
          Text(String(name.prefix(1)).uppercased()).font(.nextBlock(.title2, weight: .bold)).frame(
            width: 48, height: 48
          )
          .foregroundStyle(color.contrast).tile(color, radius: 15)
          VStack(alignment: .leading, spacing: 2) {
            Text(name).font(s.look.heading(22))
            Text(data.person.email).font(.nextBlock(.footnote)).foregroundStyle(.secondary)
              .lineLimit(largeText ? nil : 1)
              .multilineTextAlignment(.leading)
              .fixedSize(horizontal: false, vertical: largeText)
          }
          Spacer()
          Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
        }
      }.buttonStyle(Press()).accessibilityHint("Account settings")
    }
    func quick(_ name: String, _ symbol: String, _ index: Int, _ action: @escaping () -> Void)
      -> some View
    {
      let color = s.look.shade(index, scheme)
      let layout = largeText ? AnyLayout(HStackLayout(spacing: 12)) : AnyLayout(VStackLayout(spacing: 7))
      return Button(action: action) {
        layout {
          Image(systemName: symbol).font(.title3)
          Text(name).font(.nextBlock(.subheadline, weight: .medium))
        }
        .padding(.vertical, largeText ? 8 : 0)
        .frame(maxWidth: .infinity, minHeight: largeText ? 48 : 72)
        .foregroundStyle(color.contrast).tile(color)
      }.buttonStyle(Press())
    }
    var profile: some View {
      let layout = largeText ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout())
      return ScrollView {
        VStack(spacing: 14) {
          person
          layout {
            quick("Search", "magnifyingglass", 14) { s.open(.search) }
            quick("Settings", "gearshape", 17) { s.open(.settings) }
            quick(s.busy ? "Syncing" : "Sync", "arrow.triangle.2.circlepath", 15) {
              Task { await s.reload() }
            }
          }
          VStack {
            row("Connections", "link", 10, .connections)
            Divider()
            row("Appearance", "paintpalette", 16, .appearance, s.look.theme.name)
            Divider()
            row("Notifications & Widgets", "square.grid.2x2", 14, .widgets)
          }.padding(13).tile(s.look.card(scheme))
          layout {
            Button(
              "Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive
            ) { confirm = true }
            if !largeText { Spacer() }
            Text(data.updated, style: .relative).font(.nextBlock(.caption)).foregroundStyle(.secondary)
          }
        }.padding(.horizontal, 18).padding(.bottom, 16)
      }
    }
    private func menu<Content: View>(@ViewBuilder content: () -> Content) -> some View {
      let look = s.look
      let paper = look.paper(scheme)
      let sections = content()
      return ScrollView {
        VStack(alignment: .leading, spacing: 24) {
          ForEach(sections: sections) { section in
            VStack(alignment: .leading, spacing: 8) {
              section.header
                .font(.nextBlock(.subheadline, weight: .semibold))
                .padding(.horizontal, 14)
                .accessibilityAddTraits(.isHeader)
              VStack(alignment: .leading, spacing: 0) {
                ForEach(section.content) { row in
                  if row.id != section.content.first?.id { Divider() }
                  row
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .padding(.vertical, 5)
                }
              }
              .padding(.horizontal, 14).padding(.vertical, 4)
              .tile(look.card(scheme), radius: 22)
            }
          }
        }.padding(18)
      }
      .background(paper.ignoresSafeArea())
      .tint(scheme == .dark ? look.accent.mix(with: .white, by: 0.36) : look.accent)
    }

    var settings: some View {
      @Bindable var store = s
      return menu {
        Section {
          person
          row("Account settings", "person.crop.circle", 15, .account)
        }
        Section("Personalize") {
          row("Appearance", "paintpalette", 14, .appearance, s.look.theme.name)
          row("Day layout", "square.grid.2x2", 17, .appearance, stack ? "Card stack" : "Mosaic")
          row("Notifications & Widgets", "square.stack", 15, .widgets)
        }
        Section("Schedule") {
          Toggle(isOn: $store.look.rooms) {
            Label("Show rooms", systemImage: "door.left.hand.open")
          }
          Toggle(isOn: $store.look.earlier) {
            Label("Earlier periods", systemImage: "clock.arrow.circlepath")
          }
          Toggle(isOn: $store.look.tomorrow) {
            Label("Next school day", systemImage: "calendar.badge.clock")
          }
          Toggle(isOn: $store.look.showWork) { Label("Due work", systemImage: "checklist") }
          Toggle(isOn: $store.look.showLunch) { Label("Lunch menus", systemImage: "fork.knife") }
        }
        Section("Account") {
          row("Connections", "link", 10, .connections)
          Button("Refresh data", systemImage: "arrow.clockwise") { Task { await s.reload() } }
          Button("Sign out", role: .destructive) { confirm = true }
        }
      }.navigationTitle("Settings")
    }
    func miniature(_ isStack: Bool) -> some View {
      let selected = stack == isStack
      return Button {
        withAnimation { s.look.phoneStack = isStack }
      } label: {
        VStack(spacing: 9) {
          if isStack {
            VStack(spacing: -4) {
              ForEach([4, 8, 14, 16], id: \.self) { i in
                let color = s.look.phoneColor(i, scheme)
                HStack {
                  Capsule().fill(color.contrast).frame(width: 36, height: 3)
                  Spacer()
                  if i == 14 {
                    Rosette().frame(width: 29, height: 29).foregroundStyle(color.contrast)
                  }
                }.padding(.horizontal, 9).frame(height: i == 14 ? 43 : 19).tile(color, radius: 7)
              }
            }
          } else {
            VStack(spacing: 4) {
              HStack {
                Capsule().frame(width: 39, height: 4)
                Spacer()
                Rosette().frame(width: 32, height: 32)
              }.padding(7).foregroundStyle(s.look.shade(14, scheme).contrast).tile(
                s.look.shade(14, scheme), radius: 10)
              LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 4) {
                ForEach([4, 10, 15, 17], id: \.self) { i in
                  RoundedRectangle(cornerRadius: 5).fill(s.look.phoneColor(i, scheme)).frame(
                    height: 17)
                }
              }
            }
          }
          HStack {
            Text(isStack ? "Card stack" : "Mosaic").font(.nextBlock(.subheadline, weight: .bold))
            Spacer()
            Image(systemName: selected ? "checkmark.circle.fill" : "circle")
          }
        }.padding(9).tile(s.look.card(scheme)).overlay {
          if selected { RoundedRectangle(cornerRadius: 18).stroke(.primary, lineWidth: 1.6) }
        }
      }.buttonStyle(Press()).accessibilityAddTraits(selected ? .isSelected : [])
    }
    var layouts: some View {
      HStack(spacing: 12) {
        miniature(false)
        miniature(true)
      }
    }
    var appearance: some View {
      @Bindable var store = s
      return menu {
        Section("Day layout") { layouts }
        Section("Appearance") {
          Picker("Mode", selection: $store.look.mode) {
            ForEach(["System", "Light", "Dark"], id: \.self) { Text($0) }
          }.pickerStyle(.segmented)
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 82))], spacing: 12) {
            ForEach(Array(Theme.palettes.prefix(9)) + s.themes) { theme in
              Button {
                s.look.theme = theme
              } label: {
                VStack {
                  HStack(spacing: 3) {
                    ForEach(14...17, id: \.self) { i in
                      RoundedRectangle(cornerRadius: 3).fill(theme.color(i)).frame(height: 24)
                    }
                  }.padding(6).tile(theme.color(0), radius: 9)
                  Text(theme.name).font(.nextBlock(.caption)).lineLimit(1)
                }.padding(5).overlay {
                  if s.look.theme.name == theme.name {
                    RoundedRectangle(cornerRadius: 13).stroke(.primary, lineWidth: 1.6)
                  }
                }
              }.buttonStyle(Press())
            }
          }
          row("Customize and save theme", "paintpalette", 16, .themes)
          Toggle("Vivid colors in dark mode and Graphite", isOn: $store.look.vivid)
          Toggle("Sans serif headings", isOn: $store.look.modern)
          Toggle("Compact spacing", isOn: $store.look.compact)
          Toggle("Reduce motion", isOn: $store.look.reduce)
        }
      }.navigationTitle("Appearance")
    }
    var widgets: some View {
      @Bindable var store = s
      return menu {
        if s.remember {
          SchoolAlertSettings()
          Section("Home Screen") {
            if let p = data.day(s.now)?.slots.first(where: { $0.end > School.format(s.now, "HH:mm") })
            {
              let color = s.look.shade(14, scheme)
              HStack {
                VStack(alignment: .leading) {
                  Text(data.name(p)).font(.nextBlock(.title3, weight: .bold))
                  Text(p.hours).font(.nextBlock(.caption))
                }
                Spacer()
                Rosette().frame(width: 60, height: 60)
              }.padding().foregroundStyle(color.contrast).tile(color)
            }
            Text("Touch and hold the Home Screen, tap Edit, then Add Widget. Search for Next Block.")
            Button("Refresh widgets") { s.publish() }
            Text(s.widgetMessage).font(.nextBlock(.footnote)).foregroundStyle(.secondary)
          }
          Section("Lock Screen & Dynamic Island") {
            Toggle("Live Activities", isOn: $store.look.live)
            if s.look.live {
              Text(s.liveMessage).font(.nextBlock(.callout))
              Button("Show on Lock Screen") { Task { await s.updateLive(manual: true) } }
            }
          }
        } else {
          WidgetSignInNotice()
        }
      }.navigationTitle("Notifications & Widgets")
    }
    var setup: some View {
      @Bindable var store = s
      return ThemedForm {
        Section {
          Text("Choose your day").font(s.look.heading(31))
          Text("Both layouts show your full schedule. Switch anytime in Appearance.")
            .foregroundStyle(.secondary)
          layouts
        }.listRowSeparator(.hidden).listRowBackground(Color.clear).listRowInsets(
          EdgeInsets(top: 6, leading: 3, bottom: 6, trailing: 3))
        Section("School accounts") {
          row(
            "Connections", "link", 10, .connections,
            "\(data.courses.filter { !$0.id.hasPrefix("local-") }.count) classes")
        }
        Section("On your iPhone") {
          if s.remember {
            Toggle("Live Activities", isOn: $store.look.live)
          } else {
            WidgetSignInNotice()
          }
          Toggle("Next school day", isOn: $store.look.tomorrow)
        }
        Button("Open my schedule", systemImage: "arrow.right") {
          s.look.phoneStack = stack
          s.page = .day
          s.sheet = nil
        }.font(.nextBlock(.headline)).foregroundStyle(s.look.accent.contrast).listRowBackground(s.look.accent)
      }.navigationTitle("Set up Next Block")
    }
  }
#endif
