# Native school alerts

The draft sends a generic notification for a school announcement. Students can read the announcement in Next Block. Assignment and lunch reminders stay local. Web Push and each native installation deliver independently, so enabling both on one device can produce two alerts.

Remote delivery is off by default. The current public installers do not enable it. Keep the draft separate from a production deployment until a signed build has received an alert from each provider being enabled.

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

Generate the Swift project with XcodeGen. Enable Push Notifications on the app target with a matching App ID, team, provisioning profile and entitlement. Keep the widget target separate. Add `NEXT_BLOCK_PUSH` to the app target’s Swift compilation conditions. Add `NEXT_BLOCK_PUSH_SANDBOX` only for the development APNs environment. Check the signed entitlement and bundle ID. Use the widget settings on iPhone or Settings on Mac to enable school announcements after a remembered OAuth sign-in. The default build script does not provision push entitlements.

### Android

Register the app ID from `WickCentral.App.csproj` with Firebase and place the downloaded configuration in `native/WickCentral.App/Platforms/Android/google-services.json`. Git ignores that file. Build with `-p:WickCentralAndroidPush=true` and enable device alerts. The project pins the Firebase Messaging binding. A compile-only check without the file does not test Firebase initialization. Test on a device with Google Play services.

### Windows

Use a signed MSIX build with a registered package family and the matching Entra application. Set `WickCentralWindowsPush=true` and `NextBlockWnsObjectId` to the public application object ID. The draft requests a channel. Package identity mapping, activation registration and signed installer verification are still pending. An unpackaged compile check does not verify closed-app delivery.

## Verification

Run `node --test tests/native-push.test.mjs tests/oauth.test.mjs` for local delivery and API coverage. Before release, check permission denial, sign-out, offline disable, grant revocation, account switching, token rotation, foreground and closed-app delivery, notification taps, duplicates and preference changes on signed devices. Confirm that the lock screen contains no student details and that existing local reminders and Web Push still work.
