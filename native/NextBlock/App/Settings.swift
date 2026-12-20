import SwiftUI

struct Options: View {
  @Environment(Store.self) var s
  let data: SchoolData
  var body: some View {
    @Bindable var store = s
    Form {
      Section("Account") {
        HStack {
          VStack(alignment: .leading, spacing: 4) {
            Text(data.person.name ?? "Account").font(.nextBlock(.headline))
            Text(data.person.email).font(.nextBlock(.callout)).foregroundStyle(.secondary)
          }
          Spacer()
          Button("Edit account") { s.sheet = .account }
          Button("Connections") { s.sheet = .connections }
        }
      }
      Section("Appearance") {
        Picker("Mode", selection: $store.look.mode) {
          ForEach(["System", "Light", "Dark"], id: \.self) { Text($0) }
        }.pickerStyle(.segmented)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 91))], spacing: 10) {
          ForEach(Array(Theme.palettes.prefix(9)) + s.themes) { theme in
            Button {
              s.look.theme = theme
            } label: {
              VStack(spacing: 5) {
                HStack(spacing: 3) {
                  ForEach(14...17, id: \.self) { i in
                    RoundedRectangle(cornerRadius: 4).fill(theme.color(i)).frame(height: 23)
                  }
                }.padding(6).tile(theme.color(0), radius: 9)
                Text(theme.name).font(
                  .nextBlock(.caption, weight: s.look.theme.name == theme.name ? .heavy : .regular)
                ).lineLimit(1)
              }.padding(5).overlay {
                if s.look.theme.name == theme.name {
                  RoundedRectangle(cornerRadius: 13).stroke(.primary, lineWidth: 1.6)
                }
              }
            }.buttonStyle(Press())
          }
        }.padding(.vertical, 6)
        Button("Customize and save theme", systemImage: "paintpalette") { s.sheet = .themes }
        Toggle("Keep colors vivid in dark mode and Graphite", isOn: $store.look.vivid)
        Picker("Blocks", selection: $store.look.style) {
          ForEach(["Pastel", "Subtle", "Stripe"], id: \.self) { Text($0) }
        }
        Toggle("Sans serif headings", isOn: $store.look.modern)
        Toggle("Compact spacing", isOn: $store.look.compact)
        Toggle("Reduce motion", isOn: $store.look.reduce)
      }
      Section("Layout") {
        Picker("Day", selection: $store.look.layout) {
          ForEach(
            ["Tile Kit", "Home Base", "Timeline", "Daybook", "Focus", "Planner", "Ledger"],
            id: \.self
          ) { Text($0) }
        }
        Toggle("Show rooms", isOn: $store.look.rooms)
        Toggle("Include earlier periods", isOn: $store.look.earlier)
        Toggle("Next school day", isOn: $store.look.tomorrow)
        Toggle("Show assignments", isOn: $store.look.showWork)
        Toggle("Show lunch", isOn: $store.look.showLunch)
        Toggle("Show next period", isOn: $store.look.next)
        Toggle("Week in rows", isOn: $store.look.weekRows)
        Toggle("Group work by class", isOn: $store.look.byClass)
        Toggle("Classes as list", isOn: $store.look.listClasses)
        Toggle("Weekly lunch menus", isOn: $store.look.weekLunch)
      }
      #if NEXT_BLOCK_PUSH || os(iOS)
        SchoolAlertSettings()
      #endif
      Section("Widgets") {
        if s.remember {
          Text("Add Next Block from the widget gallery for class times and your next assignment.")
          Text(s.widgetMessage).foregroundStyle(.secondary).font(.nextBlock(.caption))
          Button("Refresh widgets") { s.publish() }
          #if os(iOS)
            Toggle("Live Activities", isOn: $store.look.live)
            if s.look.live {
              Text(s.liveMessage).font(.nextBlock(.callout))
              Button("Show on Lock Screen", systemImage: "iphone") {
                Task { await s.updateLive(manual: true) }
              }
            }
          #endif
        } else {
          WidgetSignInNotice()
        }
      }
      Button("Sign out", role: .destructive) { s.logout() }
    }.formStyle(.grouped)
  }
}
struct ThemeEditor: View {
  @Environment(Store.self) var s
  @Environment(\.dismiss) var dismiss
  @State private var theme = Theme.palettes[0]
  @State private var remove = false
  @State private var original = ""
  var body: some View {
    ThemedForm {
      TextField("Theme name", text: $theme.name)
      HStack {
        ForEach(14...17, id: \.self) { i in
          Text(["Now", "Then", "Lunch", "Due"][i - 14]).font(.nextBlock(.caption, weight: .bold))
            .frame(maxWidth: .infinity, minHeight: 53).foregroundStyle(theme.color(i).contrast)
            .tile(theme.color(i), radius: 12)
        }
      }
      ForEach(Theme.labels.indices, id: \.self) { i in
        ColorPicker(
          Theme.labels[i],
          selection: Binding(get: { theme.color(i) }, set: { theme.codes[i] = $0.hex }),
          supportsOpacity: false)
      }
      if s.themes.contains(where: { $0.name == original }) {
        Button("Delete theme", role: .destructive) { remove = true }
          .confirmationDialog(
            "Delete \(original)?", isPresented: $remove, titleVisibility: .visible
          ) {
            Button("Delete theme", role: .destructive) {
              s.themes.removeAll { $0.name == original }
              if s.look.theme.name == original { s.look.theme = Theme.palettes[0] }
              dismiss()
            }
          }
      }
    }.formStyle(.grouped).navigationTitle("Custom theme")
      .onAppear {
        original = s.look.theme.name
        theme = s.look.theme
        if !s.themes.contains(where: { $0.name == original }) { theme.name = "" }
      }
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Save") {
            theme.name = theme.name.trimmingCharacters(in: .whitespacesAndNewlines)
            s.themes = theme.saved(in: s.themes, replacing: original)
            s.look.theme = theme
            dismiss()
          }.disabled(!valid)
        }
      }
  }
  var valid: Bool {
    let name = theme.name.trimmingCharacters(in: .whitespacesAndNewlines)
    return !name.isEmpty && name.count <= 40
      && !Theme.palettes.contains { $0.name.lowercased() == name.lowercased() }
      && !s.themes.contains { $0.name.lowercased() == name.lowercased() && $0.name != original }
  }
}

struct WidgetSignInNotice: View {
  var body: some View {
    #if os(iOS)
      Text("To use widgets and Live Activities, sign in again with “Stay signed in” turned on.")
    #else
      Text("To use widgets, sign in again with “Stay signed in” turned on.")
    #endif
  }
}
