# Next Block native clients

Use `https://nextblock.fyi` for sign-in and API access. Keep bundle IDs and app groups stable for updates to the same app. Moving from the former MAUI iOS app to SwiftUI requires a fresh sign-in.

## Next Block for iPhone, iPad and Mac

The app and widgets share native SwiftUI code under `native/NextBlock`. Use [Next Block](https://nextblock.fyi) as the desktop reference. Keep the iPhone layout focused on one day. Both Apple apps call Next Block directly. The first launch selects Tile Kit. Settings includes Home Base, the other day layouts, color controls and saved themes.

Choose **Sign in with Next Block**, open the approval page and verify the matching code. Return to the app after approving. You can also connect with a personal token. Each app stores its own credentials in Keychain and keeps an encrypted copy of the last sync for offline reading. Sign out to clear that copy, widget data and any running Live Activity.

The WidgetKit extension reads a shared snapshot of the schedule and upcoming work. Add Next Block Schedule from the widget gallery. On iPhone, enable Live Activities in Settings. Opening Next Block during the school day or up to an hour before classes starts the activity. After school, choose **Settings → Notifications & Widgets → Show on Lock Screen** to preview the next school day. Countdown text uses the system clock. Class changes refresh while the app is open and on return. iOS decides when background refreshes run.

### Build and test Apple targets

Install Xcode and XcodeGen on an Apple silicon Mac. Run `brew install xcodegen` or point `XCODEGEN` to the binary. The build script generates the Xcode project and asset catalog. Set `VERSION` and `BUILD` to override the default release numbers. Use `CONFIGURATION=Debug` for development. Only Debug builds accept the read-only `-sample` launch argument.

For an iPhone installation with widgets, provision both the app and widget extension for the `group.gg.smke.wickcentral.beta` app group and run `DEVELOPMENT_TEAM=YOUR_TEAM bash native/NextBlock/build.sh signed`. The `device` option creates an unsigned app for packaging. Sharing and Live Activities require the correct entitlements in the installed app and extension.

On iOS, the first unlocked launch removes the former MAUI app’s four Keychain entries and its unencrypted `wc_v1_*.json` cache files, including unfinished writes. It also clears pending and delivered notifications from the old installation. Sign-out clears the notification queue again. It leaves Next Block’s Swift Keychain entry and encrypted cache intact. Before replacing the old app, confirm that your latest work has synced. After signing in, verify the account, schedule and widgets.

For an in-place Next Block upgrade, set `NEXTBLOCK_ID` to the installed bundle ID, including any team suffix. Set `DEVELOPMENT_TEAM` to the original team and `DEVICE_UDID` to the paired iPhone. With a device selected, the signed build asks Xcode to register the device and update both profiles. The extension uses `$NEXTBLOCK_ID.widget` and both targets use `group.$NEXTBLOCK_ID`. Override `NEXTBLOCK_GROUP` only if the existing group has a different name.

```sh
xcrun devicectl device info apps --device "$DEVICE_UDID" --filter "bundleIdentifier CONTAINS 'wickcentral'"
NEXTBLOCK_ID="$NEXTBLOCK_ID" DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" DEVICE_UDID="$DEVICE_UDID" bash native/NextBlock/build.sh signed
app="native/NextBlock/build/signed/Build/Products/Release-iphoneos/Next Block.app"
codesign --verify --deep --strict "$app"
xcrun devicectl device install app --device "$DEVICE_UDID" "$app"
xcrun devicectl device process launch --device "$DEVICE_UDID" "$NEXTBLOCK_ID"
```

Set `MAC_SIGN_IDENTITY` and `MAC_TEAM_ID` together for a Mac build with a team-prefixed shared container. An ad hoc Mac build can run the desktop app but may lack permission to share data with widgets.

### Renew Next Block with JAS

JAS appends the signing team to the app ID and updates the widget ID. For an existing JAS installation, build the IPA with the original base ID and the full shared group. Supply the team ID in `DEVELOPMENT_TEAM`.

```sh
NEXTBLOCK_ID=gg.smke.wickcentral NEXTBLOCK_GROUP="group.gg.smke.wickcentral.${DEVELOPMENT_TEAM:?}" bash native/NextBlock/build.sh device
staging=$(mktemp -d)
mkdir "$staging/Payload"
ditto "native/NextBlock/build/device/Build/Products/Release-iphoneos/Next Block.app" "$staging/Payload/Next Block.app"
ditto -c -k --keepParent "$staging/Payload" "$staging/NextBlock-JAS.ipa"
echo "$staging/NextBlock-JAS.ipa"
```

Install the IPA through JAS with storage and auto-refresh enabled. The installed JAS version refreshes only the main profile on its fast path. The server runs `nextblock-jas.timer` every ten minutes to check for a completed app-only refresh at least three days after installation. When due, it asks JAS to sign and reinstall the stored app and widget together. A full JAS install resets that clock. Turning off auto-refresh for Next Block also stops the widget renewal.

The helper and systemd units live in `native/release/jas`. The server keeps `JAS_DEVICE`, `JAS_TEAM`, and `JAS_INSTALL_ROUTE` in `/etc/nextblock-jas.conf`. Check the generated `install_ipa` route after upgrading JAS. Use `journalctl -u nextblock-jas.service` and the JAS queue to check results. To disable the extra widget renewal alone, run `systemctl disable --now nextblock-jas.timer`.

Run these checks from the repository root on macOS with Node 22 or newer.

```sh
node native/NextBlock/Tests/fixture.mjs "$TMPDIR/nextblock-fixture.json"
cd native/NextBlock
bash Tests/check.sh
swiftc App/Session.swift Tests/SessionTests.swift -o "$TMPDIR/nextblock-session-tests"
"$TMPDIR/nextblock-session-tests"
swiftc App/School.swift App/Account.swift App/Session.swift Shared/*.swift Tests/SchoolTests.swift -o "$TMPDIR/nextblock-tests"
"$TMPDIR/nextblock-tests" "$TMPDIR/nextblock-fixture.json"
```

## Windows and Android

These targets use the .NET MAUI screens in `native/WickCentral.App` and the typed API client in `native/WickCentral.Core`.

The native Settings page offers system, light, and dark appearance plus Evergreen, Rose & Sage, and Dusk & Gold palettes. Choices are saved on each device. The sign-in screen and the five main pages use the same theme colors and card layout.

The layout follows the available window width. Narrow screens use bottom tabs and one content column. At wider widths the app shows a persistent navigation sidebar like the web site, then adds a second content column when there is room. This covers desktop resizing and Android tablets. Evergreen's light palette matches the web site's background, cards, and green.

Classes lists the account's imported Google Classroom and Canvas courses. Assign a course to a schedule block in that screen to show its name and room on Today. Custom block names and rooms set on the web app also appear on Today. If the account has no imported classes, the app links to Next Block's school connection setup.

### Connect an account

Tap **Continue with Google** or **Continue with Canvas** in the native app. Sign in in your system browser, check that the short code matches the app, and allow access. The app picks up approval over HTTPS and uses S256 PKCE to exchange the authorization code for Next Block tokens. Its access tokens last 15 minutes. **Disconnect this device** in Settings clears local credentials and requests revocation. Use **Manage school connections** to link Google or Canvas to an existing account in the browser.

The Tauri web wrapper also sends sign-in to the system browser. It redeems its approved code for a browser session inside the wrapper.

The app targets the production origin `https://nextblock.fyi`. School data stays on the server. Opening an assignment or class link uses the system browser.

## Build

Install .NET 8 for Windows and Android. Apple builds use Xcode and XcodeGen.

| Platform | Host and workload | Command |
| --- | --- | --- |
| Windows | Windows, `dotnet workload install maui-windows` | `npm run native:windows:app` |
| macOS | Apple silicon, Xcode, XcodeGen | `npm run native:macos:app` |
| Android | Android SDK and `dotnet workload install maui-android` | `npm run native:android:app` |
| iOS simulator | Apple silicon, Xcode with iOS Simulator, XcodeGen | `npm run native:ios:app` |

The beta targets iOS 18 and macOS 15 or newer.

Windows and Android have an Alerts page for upcoming assignments, current school notices, and the next lunch menus. Settings has a separate device-alert switch. With permission, the app schedules assignment reminders 24 hours before the due time and lunch reminders at 10 a.m. Eastern for menus it has already fetched. The app refreshes these schedules when a signed-in session starts, resumes, or preferences change. Opening the app again is needed to learn about changed assignments or new menus. A newly posted school notice cannot alert a closed native app until APNs, FCM, and Windows push registration are configured; web push for the site remains separate.

See [Native app updates](NATIVE_UPDATES.md) for packaging.

The Windows project builds unpackaged. The signed Inno Setup installer and release-signed Android APK can use the in-app updater described in [Native app updates](NATIVE_UPDATES.md). Test sign-in, secure storage, external links, and each screen on physical devices before publishing. The native app does not yet register a native push endpoint; the reminder switches configure server preferences only. Web Push remains available in the installed PWA.

Run `npm run native:app:smoke` to check the API client's request and response mapping. The older Tauri commands in `package.json` still build the hosted web wrapper and are separate from this client.
