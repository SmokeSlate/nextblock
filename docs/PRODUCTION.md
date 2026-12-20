# Next Block 2.0.0 in production

For day-to-day use, see the [student guide](STUDENT_GUIDE.md). The dashboard lives in `public/`. Use the `beta` Git branch to test changes before merging them into the default branch. The study beta runs on mm-1 at https://beta.nextblock.fyi.

## Production routing

The main site, school login, OAuth issuer, API, administration and Apps Script bridge run at `https://nextblock.fyi`. `https://wc.smke.gg` redirects web visitors to the main site. A change of hostname requires a fresh school sign-in. Existing users, sessions, tasks, tokens, assignments, server preferences and school data remain in the same production database. Browser-specific settings, personal tokens and offline snapshots stay on the hostname where they were saved.

At cutover, the server stops sending to push registrations without a confirmed site origin. Turn notifications on again in **Settings → App & notifications** on each device that should receive reminders. Signing out disconnects that browser. Other confirmed devices keep receiving notifications.

On the primary host, cloudflared still uses loopback ports 3005 and 3015. The systemd service in [ops](../ops/next-block-edge.service) runs the [site gateway](../ops/next-block-edge.mjs). Port 3005 forwards to the single backend on 3010. Port 3015 forwards beta traffic to the study service on loopback port 3016. Leave the old preview and beta containers stopped. The existing wc tunnel and port 3012 forward to the same backend for previously installed apps, external clients and subscribed calendars. The old hostname is no longer a separate application. Keep its route until those clients move.

See [SQLite standby and legacy routing](SQLITE_PRIMARY.md) for the backup checks and failover procedure.

The live container retains its existing operational name, database volume and backup job. The December 15 release directory on the primary host is `/opt/wickcentral-ha/nextblock-2.0.0-20261215`. It holds the protected migration snapshot, deployment script and receipt. Use the main backend image for future releases. Ship the matching server, public, Google Apps Script and font assets together. Do not start a second sync worker against the primary database.

## Sign-in and administration

Use the school connection on the main site. The [privacy policy](https://nextblock.fyi/privacy) and [terms of use](https://nextblock.fyi/terms) are available before sign-in. The browser's HTTP-only school session also opens [account tools](https://nextblock.fyi/#settings) and [Administration](https://nextblock.fyi/manage#admin). The server checks the user's school identity and configured administrator list. Browser writes require the session CSRF token and matching origin. Personal API tokens retain their original scopes. A token by itself cannot authorize an administrative request.

Open Settings for profile, connections, classes and rooms, appearance, calendar sync, notifications, app access, privacy and export. Add a class even without a Classroom or Canvas course. Classroom announcements, materials and assignments appear in the stream under the bell. Dismiss an alert to remove it from the unread list while keeping the post available. Open Administration from the profile menu for school calendars, student policies, diagnostics, notices and bug reports.

## Google bridge

The signed runtime (2.0.0 and later) updates the original production project's URL properties on its next sync. It leaves the signing secret, user triggers and unrelated deployments alone. The bootstrap verifies the signature before running the update. For a new deployment, use [the Apps Script setup guide](APPS_SCRIPT_SETUP.md). Check the new hostname for successful `/bridge/v1/cycle` responses and verify the runtime header on `/bridge/v1/runtime`.

### Personal token fallback

1. Choose **Use a personal token instead**. Open [App access](https://nextblock.fyi/#settings/access) and approve access.
2. Create a personal token for Next Block. Copy it while it is visible.
3. Enter the token in the Next Block sign-in form. On a shared computer, uncheck **Stay signed in for 30 days**.

The browser requests the signed-in user's data directly from the shared API. Next Block saves remembered tokens in this browser’s IndexedDB for up to 30 days. It encrypts the token with a non-exportable key held in the same browser profile. Anyone using that profile can access a remembered account. With the checkbox off, a reload ends the session. To opt in later, use **Settings → Profile → Stay signed in for 30 days**. Signing out clears the saved login across tabs. Revoke the token under App access to prevent other copies from working.

Next Block uses the courses and assignments already synced by the account service. Personal tasks and date changes save to the signed-in account. Classes and Search include blocks A through G even when no visible course is linked. Those blocks show their schedule name, room and meetings. Linking a course replaces the standalone entry. The completion control for an imported assignment appears only when the API allows manual completion.

## Customize the calendar

Open Settings → Appearance to preview nine palettes, choose System, Light or Dark, and set an accent. You can choose separate light and dark backgrounds. Next Block adjusts the background for readable text. Pastel, Subtle and Stripe change how schedule blocks show their colors.

Turn on Reduce motion under Settings → Appearance to skip transitions and animations. Next Block also follows the device’s reduced motion setting. Saved themes leave this preference alone. Background calendar updates do not replay page transitions.

Turn on Vivid colors to keep full-strength block and dashboard colors in dark mode. Graphite gets colorful defaults with this switch on. Text on solid colors switches between black and white.

Choose Save theme to name your current settings. Select a saved theme under My themes to apply it. After editing, choose Update to replace it or Save theme to keep both versions. You can also rename or delete a theme. This browser stores your themes locally. They don't sync across devices.

Block colors and Dashboard tiles have separate overrides and reset buttons. Switching between presets keeps those overrides. Switching from a saved theme to a preset loads the preset colors. Reset appearance restores the default theme, typography and spacing. Your saved themes, layouts and schedule visibility stay intact.

Week → Columns stretches the periods in each day to the same bottom edge. Rows shows one equal-height row per day with the dates pinned on the left while you scroll. The printed times give the actual duration of each period.

## Choose a day layout

Go to Settings → Schedule & layouts → Day or choose Preview layouts to see all seven options. The browser remembers your choice. The date strip starts on Sunday. Week view shows Monday through Friday.

- **Tile Kit** is the default for new visitors. It shows the day in a two-column grid beside the tiles on wide screens and below the featured tile on phones. Each class uses its block letter and color. Select any tile or period to open its details in place. Lunch shows both schools’ menus. Last bell opens the whole schedule. Settings → Schedule & layouts controls whether earlier periods, rooms, and the preview appear.
- **Home Base** shows the schedule alongside assignments and both school menus. Choose a row to preview the period, then open the highlighted card for details.

Day view opens on today, including weekends. The next school day stays pinned below the schedule while you scroll. It skips non-school days and stays visible after the last bell. On wide screens the assignment column continues to the bottom beside it. On phones the preview sits above the navigation bar. Hover over a letter or icon, tab to it, or tap it to see the period name and times. Press Escape to dismiss the details. Select the date or arrow to open that day. Turn the preview off under Settings → Schedule & layouts.

Select your initials for Connections, Appearance, Refresh data or Sign out. Connections shows the sign-in method and Google Classroom status. Choose Manage connections to manage Canvas or Apps Script.

Both layouts put assignments below the schedule on narrow screens. Upcoming starts on the selected day. Select a personal task to change its name, date, optional due time, time estimate or completion status. Delete asks for confirmation. Dates and times use the school’s Eastern time zone. The shared API syncs task details across devices. Older servers that omit due times use a browser fallback.

## Checks

Run `npm test` and `npm run check`. With Playwright and Chromium available, run `node tests/browser/next-block-primary.mjs` to check school sign-in, admin permissions, same-origin writes and sign-out on an isolated demo database. Set `CHROMIUM` to the local Chrome executable if needed. Run `node tests/browser/offline-tasks.mjs` to check offline edits and sign-out.

## Study beta

The systemd unit in `ops/next-block-study.service` serves the current web build. The beta forwards OAuth approval and supported account operations to the issuer on port 3010. It holds a separate host-only session cookie. Native builds with the study beta option use production OAuth and send only study requests to beta.

When the authenticated study collection returns 404, plans go into `/var/lib/next-block-study/plans.sqlite`. Beta records expire after 90 days of inactivity. Before rolling out production study support, stop the beta service, back up both databases and run `node ops/import-study.mjs BETA_DB PRODUCTION_DB` on the host. It imports plans for existing users without replacing production plans. Start production with study support, then restart the beta. Once the collection exists, all study requests go to production.

The beta uses the local Qwen service on port 11435. Material search runs on request. The current production API supplies assignments and recent Classroom posts. Deploy the updated Classroom runtime and server together for deeper history within the bridge size limit. Canvas personal tokens can read accessible pages, modules, files and discussions. For OAuth, enable the additional read scopes in the Canvas developer key, set `CANVAS_STUDY_SCOPES=true` and reconnect Canvas. Matching uses titles and text excerpts. It does not download attachment contents.
