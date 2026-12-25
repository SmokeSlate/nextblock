# Native visual regression checks

Use an isolated OS account and clean test devices. These harnesses supply fictional data and do not need a school account. Keep OS version, display scale, font settings and device profile identical between captures. The original idb scripts below use account data and must stay out of this workflow.

## SwiftUI

On a Mac with Xcode 26 and XcodeGen, run `xcodegen generate` in `native/visual-tests/Apple`. The separate hostless XCTest targets compile the app views and shared models without session startup. Run the following in that directory. Set `SIMULATOR_ID` to a dedicated iPhone simulator with iOS 18 or later.

```sh
xcodebuild test -project VisualChecks.xcodeproj -scheme MacChecks -destination 'platform=macOS'
xcodebuild test -project VisualChecks.xcodeproj -scheme PhoneChecks -destination "platform=iOS Simulator,id=$SIMULATOR_ID"
```

Export the four PNG attachments from each successful test result as `day-light.png`, `work-dark.png`, `classes-light.png` and `lunch-dark.png`. The fixture uses 10 AM Eastern on September 8, 2026. iOS renders the phone tabs at 390 × 844 with the bundled fonts. macOS renders individual views at 1120 × 760 points with system fonts. Inspect the first captures for missing text or controls before accepting them. Offscreen renders exclude OS chrome.

## Windows and Android

Use .NET 8 with the MAUI Windows and Android workloads, the Windows SDK, JDK 17 and Android SDK 34. From the repository root build the separate test application.

```sh
dotnet build native/visual-tests/Maui/Visual.csproj -f net8.0-windows10.0.19041.0
dotnet build native/visual-tests/Maui/Visual.csproj -f net8.0-android
```

Launch the Visual test app on an isolated Windows desktop or a dedicated Android emulator. The test app links the real header, banner, period rows and empty state. It excludes production startup and uses a separate application ID. It captures the view after two matching renders for each appearance. Once the completion label appears, collect `day-light.png` and `day-dark.png` from the displayed directory. Use the emulator's Device Explorer for its private files. These component checks use fixed day text and exclude login, navigation and the running countdown.

## Compare a fresh capture

Copy just the named PNGs into `test-results/visual/input/<platform>/` under the repository root. Replace every input after each successful native run. Use `ios`, `macos`, `windows` or `android` as the platform. With the [web test dependencies](../../docs/VISUAL_TESTS.md) installed, record a reviewed set, then capture the candidate, replace the inputs and compare.

```sh
npm run visual:update -- --native ios
# Replace the inputs with the new build's captures before comparing.
npm run test:visual -- --native ios
```

The commands read local PNG files. They do not launch, install or control a device. Review `test-results/visual/<platform>/index.html` locally. Never copy signed-in screenshots or publish these files.

## Existing manual iPhone checks

`iphone.py` walks through the signed-in iPhone app with Meta idb, checks visible controls and layouts through the accessibility tree, and captures screenshots for each state. It covers Today day, week, month, and date picker; Work filters, task editor, and assignment details; Classes and course actions; Lunch day, week, and month; Settings, updates, dark mode, and the extra tools.

On a Mac with a booted iPhone simulator, install the current app build, then run:

```sh
python3 native/visual-tests/iphone.py <simulator-udid>
```

The script expects a signed-in account with at least one assignment and class. It uses `/opt/homebrew/bin/idb` and `/opt/homebrew/bin/idb_companion`. Screenshots go to `native/visual-tests/artifacts/`, which is ignored by Git because they may contain account data.

For the disconnected screen, install and launch the app on a clean iPhone simulator, then run:

```sh
python3 native/visual-tests/iphone_connect.py <clean-simulator-udid>
```
