# Native clients

`native/WickCentral.App` is a .NET MAUI application. Windows uses WinUI, macOS uses Mac Catalyst, iOS uses UIKit controls, and Android uses native Android controls. The pages request schedule, coursework, tasks, lunch, notices, profile, and reminder preferences from `/api/v1`. They do not load the hosted web app in a WebView. `native/WickCentral.Core` owns the typed API client.

The native Settings page offers system, light, and dark appearance plus Evergreen, Rose & Sage, and Dusk & Gold palettes. Choices are saved on each device. The sign-in screen and the five main pages use the same theme colors and card layout.

The layout follows the available window width. Narrow screens use bottom tabs and one content column. At wider widths the app shows a persistent navigation sidebar like the web site, then adds a second content column when there is room. This covers resized Mac and Windows windows, iPad, and the wider iPhone Duo display. Evergreen's light palette matches the web site's background, cards, and green.

Classes lists the account's imported Google Classroom and Canvas courses. Assign a course to a schedule block in that screen to show its name and room on Today. Custom block names and rooms set on the web app also appear on Today. If the account has no imported classes, the app links to WickCentral's school connection setup.

## Connect an account

Tap **Continue with Google** or **Continue with Canvas** in the native app. Sign in in your system browser, check that the short code matches the app, and allow access. The app picks up approval over HTTPS and uses S256 PKCE to exchange the authorization code for WickCentral tokens. Its access tokens last 15 minutes. **Disconnect this device** in Settings clears local credentials and requests revocation. Use **Manage school connections** to link Google or Canvas to an existing account in the browser.

The Tauri web wrapper also sends sign-in to the system browser. It redeems its approved code for a browser session inside the wrapper.

The app targets the production origin `https://wc.smke.gg`. School data stays on the server. Opening an assignment or class link uses the system browser.

## Build

Install .NET 8 for Windows and Android, or .NET 10 for macOS and iOS, with the appropriate MAUI workload. These commands compile unsigned development builds:

| Platform | Host and workload | Command |
| --- | --- | --- |
| Windows | Windows, `dotnet workload install maui-windows` | `npm run native:windows:app` |
| macOS | Apple silicon Mac with Xcode, `dotnet workload install maui-maccatalyst --version 10.0.402.1` | `npm run native:macos:app` |
| Android | Android SDK and `dotnet workload install maui-android` | `npm run native:android:app` |
| iOS simulator | Apple silicon Mac with Xcode and an iOS simulator runtime, `dotnet workload install maui-ios --version 10.0.402.1` | `npm run native:ios:app` |

On a Mac, select the installed Xcode with `export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` before building. The Apple commands build for arm64 with local ad hoc signing. They disable Xcode's version check because the laptop's Xcode 27.2 is newer than the installed .NET 10 Apple workload, which supports Xcode 27.1. Both builds and launches were checked with that combination. A physical iPhone build needs an Apple development team and provisioning profile.

Native clients have an Alerts page for upcoming assignments, current school notices, and the next lunch menus. Settings has a separate device-alert switch. With permission, the app schedules assignment reminders 24 hours before the due time and lunch reminders at 10 a.m. Eastern for menus it has already fetched. The app refreshes these schedules when a signed-in session starts, resumes, or preferences change. Opening the app again is needed to learn about changed assignments or new menus. A newly posted school notice cannot alert a closed native app until APNs, FCM, and Windows push registration are configured; web push for the site remains separate.

Mac Catalyst Keychain access needs an Apple development certificate and provisioning profile with the app's Keychain access group. An ad hoc build opens, but MAUI SecureStorage reports `Error adding record: MissingEntitlement`. Once a profile for `gg.smke.wickcentral` is installed, build with `-p:CodesignKey="Apple Development: NAME (TEAMID)" -p:CodesignProvision=PROFILE_NAME`. The project then uses `Entitlements.Signed.plist`, which includes `$(AppIdentifierPrefix)gg.smke.wickcentral`. On the laptop, Xcode created an Apple Development identity and a Mac Catalyst team provisioning profile for `gg.smke.wickcentral`. That development build passed a real SecureStorage write/read probe. Xcode renewed the free team profile on November 17, 2026; it expires November 24, 2026.

An unsigned Mac distribution uses an ad hoc signature and stores its OAuth credentials in owner-only files in the app's private container. The login survives quitting and reopening. This storage is not encrypted by Keychain, so protect the Mac account and disk accordingly. All native platforms use the same browser approval and HTTPS polling flow. See [Native app updates](NATIVE_UPDATES.md) for the unsigned package and its Gatekeeper steps.

The iOS 27.2 simulator build launched and passed a direct Keychain write probe. A real iPhone still needs its own signing and device test.

The Windows project builds unpackaged. The signed Inno Setup installer, notarized Mac package, and release-signed Android APK can use the in-app updater described in [Native app updates](NATIVE_UPDATES.md). Test sign-in, secure storage, external links, and each screen on physical devices before publishing. The native app does not yet register a native push endpoint; the reminder switches configure server preferences only. Web Push remains available in the installed PWA.

Run `npm run native:app:smoke` to check the API client's request and response mapping. The older Tauri commands in `package.json` still build the hosted web wrapper and are separate from this client.
