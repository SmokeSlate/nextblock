# Push notifications

Next Block uses standard Web Push for desktop browsers and installed mobile PWAs. It sends one reminder during the 24 hours before incomplete Classroom or Canvas work is due, plus active school notices.

Classroom stream alerts live inside Next Block. Dismiss them from the schedule bell without changing your push preferences or the original Classroom post.

## Turn them on

1. Sign in and open **Settings → App & notifications**.
2. Select **Turn on notifications** and allow the browser prompt.
3. Use **Send a test** to confirm delivery.
4. Keep or disable Assignment reminders and School alerts separately.

Each browser or installed app is a separate device. Turning notifications off removes only that device. Signing out also removes the current device subscription.

On iPhone and iPad, add Next Block to the Home Screen first, open the installed app, and enable notifications from Settings. Apple supports Web Push for Home Screen web apps on iOS and iPadOS 16.4 or later. See [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

## Server configuration

New installations receive VAPID keys from `node scripts/setup.mjs`. Existing installations can generate a pair with:

```sh
npx web-push generate-vapid-keys
```

Store the result in `.env`:

```dotenv
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=https://nextblock.fyi/
```

Do not rotate this pair during ordinary upgrades. The private key must remain secret, and changing either key makes current device subscriptions unusable.
