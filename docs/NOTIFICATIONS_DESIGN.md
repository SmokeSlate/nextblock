# Push notifications design

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## User flow

1. A signed-in student opens Settings and chooses **Turn on notifications**.
2. The browser asks for permission from that click. Next Block subscribes the current browser or installed PWA and stores the Web Push subscription for that user.
3. The student can enable assignment reminders and school alerts for the account. Each browser or installed phone remains a separate delivery target.
4. The background process sends assignment reminders during the 24 hours before an incomplete assignment is due and sends active school announcements once.
5. Selecting a notification opens Next Block at Assignments or Schedule.

## Candidate A: foreground browser notifications

Use `Notification` and timers in `public/app.js`. This is small, but timers stop when the page or installed PWA closes. It does not meet the mobile background-delivery requirement.

## Candidate B: server-sent Web Push

Use VAPID-authenticated Web Push, store one subscription per device, and let the existing minute background loop dispatch due events. The service worker displays messages when the app is closed. This works for desktop browsers and installed iOS or Android PWAs.

Chosen: Candidate B. It is the only design that provides background delivery on both requested app forms.

## Data model

```text
notification_preferences
  user_id primary key -> users.id
  assignments boolean
  announcements boolean
  updated_at integer

push_subscriptions
  id primary key = SHA-256(endpoint)
  user_id -> users.id
  endpoint unique
  p256dh
  auth
  created_at
  last_seen

notification_deliveries
  subscription_id -> push_subscriptions.id
  event_key
  sent_at
  primary key(subscription_id, event_key)
```

## Module sketch

`server/notifications.mjs`

```js
createNotificationService(db, env, {send, clock}) -> {
  view(userId),
  subscribe(userId, subscription),
  unsubscribe(userId, endpoint),
  updatePreferences(userId, preferences),
  sendTest(userId),
  tick()
}
```

The module owns subscription validation, event selection, delivery idempotency, expired-endpoint removal, and payload limits. HTTP routes do not handle push protocol details.

`public/app.js`

```js
loadNotificationSettings()
enableNotificationsFromUserGesture()
disableNotificationsForThisDevice()
saveNotificationPreferences()
sendTestNotification()
```

`public/sw.js` owns `push` display and `notificationclick` navigation.

## Invariants

- Permission is requested only after a user click.
- Subscription endpoints and keys never appear in bootstrap or account-to-account data.
- A device receives one notification for each event key.
- HTTP 404 and 410 responses remove dead subscriptions.
- Push is optional. Missing VAPID configuration does not stop Next Block.
- Assignment reminders exclude submitted, returned, and completed work.
- Payloads contain only the assignment or announcement title, course or timing summary, and a same-origin app path.

## Work phases

- [x] Ground existing service worker, settings, database, and background loop
- [x] Compare designs and choose server-sent Web Push
- [x] Add schema, notification service, and tests
- [x] Add authenticated APIs and Settings controls
- [x] Add service-worker delivery and click behavior
- [x] Configure mb-1, deploy, and verify the live path
