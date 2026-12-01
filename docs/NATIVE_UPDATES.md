# Native app updates

Windows, macOS, and Android check `https://wc.smke.gg/native-releases/stable.json` when the app starts, at most once every 12 hours. Settings also has a manual check. A newer version shows release notes and downloads an installer. The app verifies the release feed with a pinned ECDSA P-256 key, then checks the installer's size and SHA-256 hash before opening the system installer. The OS asks the user to finish installation. iOS updates still use the App Store or TestFlight.

The feed is absent until a release is ready. The manual check says so; startup checks stay quiet. Do not publish a feed with development builds. A Mac Apple Development profile expires and is unsuitable for distribution. The unsigned Mac build uses an ad hoc signature and stores credentials in owner-only files in its app container because Mac Catalyst Keychain access fails without its signed entitlement. An Android debug APK cannot update an installation signed with a release key.

## Release requirements

Use one monotonically increasing `ApplicationVersion` build number and a dotted `ApplicationDisplayVersion` for every platform in a release. Keep the application ID `gg.smke.wickcentral` and the Android release keystore unchanged across releases. A Developer ID signed and notarized Mac package is the normal distribution path. The unsigned package below works with a manual Gatekeeper override and stores its login in the user's private app container without Keychain encryption. Windows installers should be Authenticode signed. Store certificates, passwords, and the Android keystore outside the repository.

The feed signing key was created at `%USERPROFILE%\.wickcentral\native-update-signing-key.pem` on the standby PC. Back it up securely. Its public half is pinned in `native/WickCentral.Core/Updates.cs`. Never commit the private key or put it in a build log. If the key is lost, existing clients need a new build to trust a replacement.

## Build installers

Set `VERSION` to a version such as `1.0.1` and `BUILD` to an integer greater than the previous release. Use those values in every `dotnet publish` call.

On Windows, publish a self-contained unpackaged app, then compile `native/release/windows.iss` with Inno Setup:

```powershell
dotnet publish native/WickCentral.App/WickCentral.App.csproj -f net8.0-windows10.0.19041.0 -c Release -p:TargetFrameworksOverride=net8.0-windows10.0.19041.0 -p:RuntimeIdentifierOverride=win10-x64 -p:WindowsPackageType=None -p:WindowsAppSDKSelfContained=true -p:SelfContained=true -p:ApplicationDisplayVersion=$VERSION -p:ApplicationVersion=$BUILD
$iscc = Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe'
$output = Join-Path $env:TEMP 'WickCentralRelease'
New-Item -ItemType Directory -Path $output -Force | Out-Null
& $iscc "/DPublishDir=$((Resolve-Path native/WickCentral.App/bin/Release/net8.0-windows10.0.19041.0/win10-x64/publish).Path)" "/DAppVersion=$VERSION" "/O$output" native/release/windows.iss
```

Sign the resulting `WickCentral-Setup.exe` with the release Authenticode certificate and verify its signature. The installer closes a running copy, replaces the app in the user's local Programs directory, and can reopen it.

On macOS, install the DMG builder once on the Apple silicon Mac:

```sh
python3 -m venv ~/.wickcentral-dmg-tools
~/.wickcentral-dmg-tools/bin/python -m pip install dmgbuild==1.5.2
```

Run `native/release/build-unsigned-mac.sh VERSION BUILD OUTPUT_DIRECTORY`. It creates a branded `.dmg` for the initial drag-to-Applications install, a `.pkg` for the updater, and a `.zip` backup. The script adds the shared app icon to the Mac bundle and signs it ad hoc after that change. The app has no Developer ID or Keychain group. macOS may block the downloaded app or package at first; users can approve it in System Settings > Privacy & Security > Open Anyway. A school-managed Mac may disallow this override. The app retains its login across launches in owner-only files. If a Developer ID becomes available, follow the [.NET MAUI Developer ID packaging guide](https://learn.microsoft.com/en-us/dotnet/maui/mac-catalyst/deployment/publish-outside-app-store?view=net-maui-10.0) for signed packaging and notarization instead.

On Android, publish a signed APK with the stable release keystore. Set `AndroidPackageFormats=apk`, `AndroidKeyStore=true`, `AndroidSigningKeyStore`, `AndroidSigningKeyAlias`, `AndroidSigningKeyPass`, and `AndroidSigningStorePass`. Verify the APK with `apksigner verify --print-certs`. A device that has the debug-signed app needs one manual uninstall before it can accept the release-signed app. Future APKs update in place. Devices on Android 8 or later must allow WickCentral to install unknown apps when prompted. Google Play builds should use Play in-app updates instead of this sideload path.

## Stage and publish

Place the verified installers on one machine. Set `WICKCENTRAL_UPDATE_SIGNING_KEY` to the private PEM path. A Mac-only release can be staged as follows:

```powershell
node scripts/stage-native-update.mjs 1.0.1 2 release-notes.txt native-releases macos=path/to/WickCentral-1.0.1.pkg
dotnet run --project native/WickCentral.Core.Smoke/WickCentral.Core.Smoke.csproj -- --verify-feed native-releases/stable.json macos
```

The script copies content-addressed installers and writes a signed `stable.json` last. It accepts one or more platforms. Copy the staged files to the production host's `native-releases` directory, then replace `stable.json` last there too. `compose.mb1.yml` and `compose.production.yml` mount that directory read-only into the app. Create the host directory before recreating the container. The current mb-1 primary, `wc-sqlite-primary`, was launched outside those Compose files and has only a `/data` mount. Its replacement container needs the same read-only release mount. Check `HEAD /native-releases/stable.json`, download each artifact, and compare its SHA-256 to the signed feed before announcing a release.

The GitHub repository is private. Its release downloads cannot serve as public updater assets. Keep `native-releases` out of Git; it is ignored. Do not publish an installer until the target platform has completed an update from the previous signed release without losing its WickCentral session.
