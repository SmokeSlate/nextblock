# Native builds

WickCentral uses a small Tauri 2 shell for Windows, macOS, Android, and iOS. The shell loads the production app from `https://wc.smke.gg`, so it does not duplicate the web client or contain school data. It exposes no Tauri commands to page JavaScript.

The existing PWA remains the supported install path until native packages are signed and tested.

## Windows

Install Rust with the MSVC toolchain, Visual Studio C++ Build Tools, Node 22 or newer, and WebView2. Then run:

```powershell
npm ci
npm run native:desktop -- --bundles nsis
```

The installer is written below `src-tauri/target/release/bundle/nsis`.

## macOS

Install Xcode command-line tools, Rust, and Node 22 or newer on a Mac. Then run:

```sh
npm ci
npm run native:desktop -- --bundles app,dmg
```

Public distribution requires an Apple Developer certificate and notarization. The manual GitHub workflow builds both Windows and macOS artifacts, but production releases should add signing secrets first.

## Android

Install Android Studio, the Android SDK, NDK, Java 17, Rust, and Node. Initialize the generated Android project once, then build it:

```sh
npm ci
npm run native:android:init
npm run native:android
```

Do not publish the result until the package has a release keystore, notification behavior has been tested on a real device, and Google Play privacy disclosures match the web privacy notice.

## iOS

iOS initialization and builds must run on macOS with Xcode and an Apple Developer team:

```sh
npm ci
npm run native:ios:init
npm run native:ios
```

Before release, configure signing, associated domains, notification entitlements, and App Store privacy details. A hosted web shell may also need more native functionality to satisfy App Review.
