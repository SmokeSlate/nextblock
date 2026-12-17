# Native school alerts

Next Block sends a generic notification for a school announcement. Students can read the announcement in Next Block. Assignment and lunch reminders stay local. Web Push and each native installation deliver independently, so enabling both on one device can produce two alerts.

Remote delivery is off by default. The current public installers do not enable it. Enable each provider only after a signed test build receives an alert, opens the inbox on tap and stops receiving alerts after sign-out.

## Local notifications on iPhone

In the default JAS build, sign in with a saved session and choose Profile → Settings → Notifications & Widgets → Local notifications. Accept the iOS permission prompt. Choose how far ahead to get work reminders (5 minutes to 48 hours) and a lunch menu time in Eastern time. The defaults are 24 hours before a deadline and 10 a.m. for lunch. Changes apply immediately to the next 60 reminders for unfinished work and available menus. Each sync updates that list. Sign out or turn off the switch to clear it.

The first successful announcement check records active notices without sending an alert. Later checks show one notification when new notices appear. Tap it to open the list. Background refresh timing depends on iOS. Open the app to sync if a notice is time sensitive.

## Server

Use a test environment with background sync enabled. Set `NATIVE_PUSH_ENABLED=true` and configure the provider being tested. Keep private keys and client secrets on the server. Demo mode disables the providers.

| Provider | Variables |
| --- | --- |
| Apple | `APNS_TOPIC` matching the signed app bundle ID, `APNS_TEAM_ID`, `APNS_KEY_ID`, `APNS_PRIVATE_KEY` (PEM) |
| Android | `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (PEM) |
| Windows | `WNS_TENANT_ID`, `WNS_CLIENT_ID`, `WNS_CLIENT_SECRET` |

A native OAuth sign-in can post an installation UUID, provider and device token to `/api/v1/notifications/native/register`. Disable delivery by posting the installation UUID to `/api/v1/notifications/native/unregister`. Personal access tokens support local reminders only.

The background worker checks the announcements preference and the active grant. It tracks deliveries per installation and announcement date range. A retryable provider response schedules another attempt after five minutes, up to five attempts. An uncertain delivery is never sent again automatically. If a device signs out offline, revoke its grant from a connected device. An alert already in transit can still arrive.

## Test builds

### iPhone and Mac

Run the build script in `native/NextBlock` with XcodeGen on your path. The script generates the APNs entitlement for the app and keeps the widget entitlement file unchanged. Set `NEXTBLOCK_PUSH_ENVIRONMENT` to `development` for sandbox delivery or `production` for production. Omit it for local reminders only.

```sh
NEXTBLOCK_PUSH_ENVIRONMENT=development ./build.sh device
NEXTBLOCK_PUSH_ENVIRONMENT=development ./build.sh mac
```

These commands check the builds without signing. To test delivery, enable Push Notifications for the app ID and use a matching provisioning profile. Set `DEVELOPMENT_TEAM` and use `./build.sh signed` for iOS. For Mac, set `MAC_TEAM_ID` and use `./build.sh mac`. The script checks the signed APNs entitlement. Confirm the final distributed app has the same bundle ID as `APNS_TOPIC` and its APNs environment matches the build setting. Each server configuration supports one topic.

After a remembered Next Block sign-in, use the widget settings on iPhone or Settings on Mac to enable school announcements. Tap a notification to read current announcements. The app waits for an open editor to close before showing them.

### Android

Register the app ID from `WickCentral.App.csproj` with Firebase. Place the downloaded configuration in `native/WickCentral.App/Platforms/Android/google-services.json`. Git ignores that file. Use a short checkout path on Windows so Android resource filenames fit. From the repository root run

```sh
dotnet build native/WickCentral.App/WickCentral.App.csproj -p:TargetFrameworksOverride=net8.0-android -f net8.0-android -p:WickCentralAndroidPush=true
```

Enable device alerts and test on a physical device with Google Play services. Foreground notifications and background FCM deliveries both open the alerts inbox.

### Windows

Use the [Windows App SDK push setup guide](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/push-quickstart) to map the MSIX package family to the Entra application. The service principal object ID is different from the application registration object ID. Use the application client ID for the push activator and the service principal object ID to request a channel. Keep the client secret on the server.

The following PowerShell command creates an unsigned test package using the mapped IDs. Configure the package name and publisher to match the distribution certificate and sign the MSIX before installation.

```powershell
dotnet publish native/WickCentral.App/WickCentral.App.csproj -c Release `
  -p:TargetFrameworksOverride=net8.0-windows10.0.19041.0 -f net8.0-windows10.0.19041.0 `
  -p:RuntimeIdentifier=win-x64 -p:PublishAppxPackage=true -p:AppxPackageSigningEnabled=false `
  -p:WickCentralWindowsPush=true "-p:NextBlockWnsClientId=$env:WNS_CLIENT_ID" `
  "-p:NextBlockWnsObjectId=$env:WNS_OBJECT_ID" "-p:NextBlockWnsPackageName=$env:WNS_PACKAGE_NAME" `
  "-p:NextBlockWnsPublisher=$env:WNS_PUBLISHER"
```

The build generates both COM activators from `Platforms/Windows/SchoolPush.xml`. The Windows push switch requires MSIX. The standard unpackaged installer continues to use local reminders.

## Verification

Run `node --test tests/native-push.test.mjs tests/oauth.test.mjs` for local delivery and API coverage. Before release, check permission denial, sign-out, offline disable, grant revocation, account switching, token rotation, foreground and closed-app delivery, notification taps, duplicates and preference changes on signed devices. Confirm that the lock screen contains no student details and that existing local reminders and Web Push still work.
