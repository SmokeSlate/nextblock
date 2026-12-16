# Native app updates

For Apple builds and JAS renewal, use [native builds](NATIVE_BUILDS.md). The identifiers in installer commands and signing paths are required for updates to existing installations.

Windows and Android check `https://nextblock.fyi/native-releases/stable.json` when the app starts, at most once every 12 hours. Settings also has a manual check. A newer version shows release notes and downloads an installer. The app verifies the release feed with a pinned ECDSA P-256 key, then checks the installer's size and SHA-256 hash before opening the system installer. The OS asks the user to finish installation. For a sideloaded iPhone build, renew the app through JAS.

The feed is absent until a release is ready. The manual check says so; startup checks stay quiet. Do not publish a feed with development builds. A Mac Apple Development profile expires and is unsuitable for distribution. The Next Block Apple apps use SwiftUI and Keychain. Install a new build to update the interface. An Android debug APK cannot update an installation signed with a release key.

## Release requirements

Use one monotonically increasing `ApplicationVersion` build number and a dotted `ApplicationDisplayVersion` for every platform in a release. Keep the application ID `gg.smke.wickcentral` and the Android release keystore unchanged across releases. A Developer ID signed and notarized Mac package is the normal distribution path. The Apple beta uses the separate identifier `gg.smke.wickcentral.beta`. Windows installers should be Authenticode signed. Store certificates, passwords, and the Android keystore outside the repository.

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

Sign the resulting `Next Block-Setup.exe` with the release Authenticode certificate and verify its signature. The installer closes a running copy, replaces the app in the user's local Programs directory, and can reopen it.

On macOS, install the DMG builder once on the Apple silicon Mac:

```sh
python3 -m venv ~/.wickcentral-dmg-tools
~/.wickcentral-dmg-tools/bin/python -m pip install dmgbuild==1.5.2
```

Run `zsh native/release/build-unsigned-mac.sh VERSION BUILD OUTPUT_DIRECTORY` to create a DMG, PKG and ZIP for the Next Block beta. Set `MAC_SIGN_IDENTITY` and `MAC_TEAM_ID` for widget sharing. See [Native builds](NATIVE_BUILDS.md).

The Mac beta installs alongside the previous Mac app and requires a fresh sign-in. The apps use different bundle identifiers and Keychain entries. Install the beta manually and check the account before removing the old app. The legacy update manifest omits the Mac package, even for Mac-only releases.

On Android, publish a signed APK with the stable release keystore. Set `AndroidPackageFormats=apk`, `AndroidKeyStore=true`, `AndroidSigningKeyStore`, `AndroidSigningKeyAlias`, `AndroidSigningKeyPass`, and `AndroidSigningStorePass`. Verify the APK with `apksigner verify --print-certs`. A device that has the debug-signed app needs one manual uninstall before it can accept the release-signed app. Future APKs update in place. Devices on Android 8 or later must allow Next Block to install unknown apps when prompted. Google Play builds should use Play in-app updates instead of this sideload path.

## Stage and publish

Place the verified installers on one machine. Set `WICKCENTRAL_UPDATE_SIGNING_KEY` to the private PEM path. A Mac-only release can be staged as follows:

```powershell
node scripts/stage-native-update.mjs 1.0.1 2 release-notes.txt native-releases macos=path/to/NextBlock-1.0.1.pkg
dotnet run --project native/WickCentral.Core.Smoke/WickCentral.Core.Smoke.csproj -- --verify-feed native-releases/stable.json macos
```

The script stages the installers and signs two manifests. Publish `stable-wc.json` for installed clients that require `wc.smke.gg` and `stable.json` for `nextblock.fyi`. Both hosts serve their own signed payload at `/native-releases/stable.json`. Keep the old host connected to the backend while those clients upgrade. It accepts one or more platforms. Copy the staged files to the production host's `native-releases` directory, then replace both manifests last. `compose.mb1.yml` and `compose.production.yml` mount that directory read-only into the app. Create the host directory before recreating the container. The current mb-1 primary, `wc-sqlite-primary`, was launched outside those Compose files and has only a `/data` mount. Its replacement container needs the same read-only release mount. Check `HEAD /native-releases/stable.json`, download each artifact, and compare its SHA-256 to the signed feed before announcing a release.

The GitHub repository is private. Its release downloads cannot serve as public updater assets. Keep `native-releases` out of Git; it is ignored. Do not publish an installer until the target platform has completed an update from the previous signed release without losing its Next Block session.
