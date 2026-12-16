# Native apps and student tools

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

Next Block already has one responsive web client and one server API. Native packages should preserve that single client rather than create four platform copies. The same change should add a few daily-use tools without expanding the sidebar or storing more student data.

## Usage

The Schedule page lets a student add a personal reminder without leaving the page and share the selected day's readable schedule through the device share sheet or clipboard. Installed apps may badge their icon with the number of unfinished assignments and personal tasks.

Developers use one native shell:

```sh
npm run native:desktop
npm run native:android:init
npm run native:android
npm run native:ios:init
npm run native:ios
```

The desktop command runs on Windows or macOS. Android builds need Android Studio and its SDK. iOS builds need macOS, Xcode, and Apple signing.

## Shape

`public/core/student-tools.js` owns the pure presentation rules:

```js
scheduleShareText({ schoolName, dateLabel, dayLabel, slots, assignmentCount, lunchSummary }) -> string
outstandingWorkCount(assignments, tasks) -> number
```

`public/app.js` supplies already-presented schedule slots and calls browser capabilities. Sharing falls back to the clipboard. Badging is optional and never blocks refresh. `src-tauri` contains a Tauri 2 shell whose frontend is the fixed HTTPS production origin. It grants no JavaScript-facing native commands.

## Synthesis decision

The unified Tauri shell is the base because Tauri supports Windows, macOS, Android, and iOS from one project. The shell stays intentionally thin. Next Block authentication, authorization, storage, and updates use `nextblock.fyi`.

## Tradeoffs accepted

- We accept that the native shell requires a network connection for fresh data in exchange for keeping one client and one security boundary.
- We accept platform-specific SDK and signing requirements in exchange for native installers and store-ready project files.
- We keep the existing PWA as the easiest installation path until signed native releases exist.

## Alternatives considered

Electron plus Capacitor was rejected because it exposes two packaging systems and duplicates navigation, update, and security policy. Fully native Swift, Kotlin, and Windows clients were rejected because four UIs would drift from the web product.

## Open questions and risks

- Will Apple approve a hosted-web-content shell for App Store distribution, or will a later release need more native capability?
- Which signing identities and store accounts should own release builds?
- South Campus sign-in needs a South-scoped Apps Script deployment URL because the current production script is North-scoped.

## Next implementation step

Add failing checks for the domain policy, student tools, and native configuration, then implement each unit until it passes.
