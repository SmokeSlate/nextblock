# Next Block

[Open Next Block](https://nextblock.fyi) Â· [Privacy](https://nextblock.fyi/privacy) Â· [Terms](https://nextblock.fyi/terms)

A self-hosted student schedule app with Google Apps Script, Google Classroom and Canvas assignments, school calendar feeds, phone calendar sync, and a host-local model for lunch summaries.

Students can sign in with Google Workspace or their school's Canvas account. Google sign-in uses OpenID Connect and discards Google tokens after sign-in. The included Apps Script separately imports Classroom and updates a dedicated secondary calendar.

## Try the fictional demo

Use Node 22.16 or newer. Install the dependencies before running the demo.

```sh
npm ci --ignore-scripts --omit=dev
npm run demo
```

Open [http://localhost:3000](http://localhost:3000). See [local preview](docs/NEXT_BLOCK_PREVIEW.md) for PowerShell instructions.

You can also run the demo in Docker:

```sh
docker compose -f compose.demo.yml up --build
```

The demo uses fictional local data and never contacts Google.

## Run the full app

Use an always-on machine with Docker Engine and Compose. An 8 GB machine is a reasonable starting point for the app and the Qwen model, though actual memory use depends on message size and load.

Generate `.env`:

```sh
npm ci --ignore-scripts --omit=dev
node scripts/setup.mjs
```

Configure at least:

```dotenv
APP_ORIGIN=https://schedule.your-domain.example
GOOGLE_OAUTH_CLIENT_ID=your-google-web-client-id
GOOGLE_OAUTH_CLIENT_SECRET=your-google-web-client-secret
APPS_SCRIPT_WEB_APP_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
# Google Workspace domain deployments may instead use:
# https://script.google.com/a/macros/YOUR_SCHOOL_DOMAIN/s/DEPLOYMENT_ID/exec
APPS_SCRIPT_SHARED_SECRET=generated-by-setup
ALLOWED_GOOGLE_DOMAINS=north.example,south.example
LUNCH_ICS_URL=
SOUTH_LUNCH_URL=
ADMIN_EMAILS=your-school-email@north.example
CLOUDFLARE_TUNNEL_TOKEN=your-named-tunnel-token
AUTOMATION_ENABLED=true
VAPID_PUBLIC_KEY=generated-by-setup
VAPID_PRIVATE_KEY=generated-by-setup
VAPID_SUBJECT=https://schedule.your-domain.example/
SCHOOL_ICS_URL=
```

North and South are sample campus names. Replace the example domains with your own in the private `.env` file. Set `LUNCH_ICS_URL` to the North iCalendar feed and `SOUTH_LUNCH_URL` to the South weekly menu endpoint ending in `/menu-type/lunch`. The app appends `/YYYY/MM/DD/` for each Monday. Leave either URL blank to skip that feed.

Existing deployments should back up the database and map the old school keys in `lunch.school` to `north` and `south` before syncing. Update clients that filter menus by school.

Register the provider callbacks in the [deployment guide](DEPLOY.md). For Classroom and Google Calendar, follow [the Apps Script setup](docs/APPS_SCRIPT_SETUP.md). Install the pinned native llama.cpp binary and model, then start Docker:

```sh
sudo sh scripts/install-llama-mb1.sh
docker compose -f compose.mb1.yml up -d --build
```

The mb-1 deployment binds both Next Block and llama.cpp to host loopback. Its Cloudflare connector routes the public hostname to `http://localhost:3010`. Do not expose llama.cpp or forward port 11435.

The server refreshes `SCHOOL_ICS_URL` every 15 minutes while background sync is enabled. School-feed entries that look like closures or special schedules are queued for administrator review; the feed cannot silently change the live rotation calendar.

Canvas is optional. The operator configures one school Canvas site and its API developer key. Existing users can connect Canvas in Settings and then sign in with either linked provider. Next Block refreshes connected Canvas courses and assignments every 30 minutes. See [Canvas setup](docs/CANVAS_SETUP.md).

Push notifications are optional per device. Desktop browsers and installed mobile PWAs can receive assignment reminders and school alerts while Next Block is closed. See [the notification setup](docs/PUSH_NOTIFICATIONS.md).

Next Block uses SwiftUI for iPhone, iPad and Mac. The Apple targets include WidgetKit and iPhone Live Activities. Windows and Android use .NET MAUI. See [native builds](docs/NATIVE_BUILDS.md) for sign-in, signing and installation.

See [DEPLOY.md](DEPLOY.md) for the full deployment checklist.

## How the bridge works

```text
Student opens central Apps Script web app
                |
                v
Apps Script verifies the effective school account
                |
                v
Signed, expiring and replay-protected bridge request
                |
                v
Next Block imports Classroom data
                |
                +--> host-local llama.cpp formats lunch summaries
                |
                +--> SQLite event ledger and private ICS feeds
                |
                `--> desired events returned to Apps Script
                                   |
                                   v
                         dedicated Google calendar
```

Authorization pairs the account, rotates its recurring trigger, and requires one successful Classroom cycle before setup returns to Next Block. The trigger then targets one signed cycle per minute. The server marks a connection silent if its first verified cycle never arrives, and stale if a previously healthy heartbeat stops. The small deployed bootstrap caches a signed runtime in Script Properties and checks the Next Block server for updates every five minutes. The Node server never receives the script's Google token.

Each Workspace domain needs an Apps Script deployment that its students can open for Google Classroom sync. The server's default Google sign-in allowlist accepts North and South Campus accounts, subject to each school's OAuth policy.

## Safety boundaries

- The central Apps Script project and its Script Properties must remain operator-owned. Students may run it but must not edit it.
- Bridge messages use HMAC-SHA256, expire after five minutes, and carry one-use nonces.
- Browser pairing also uses a separate ten-minute state bound to an HttpOnly cookie.
- Google Calendar writes go only to the script-created secondary calendar. The script refuses the primary calendar and checks its owner marker.
- Private ICS links are bearer secrets. Anyone holding one can read that feed until it is revoked.

## Personal API

Create a bearer token in **Settings â†’ App access** to use the versioned `/api/v1` interface. It covers schedules, courses, Classroom posts, assignments, tasks, lunch menus, notices, notification preferences, settings, and calendar exports. See [the API guide](docs/API.md) or the live OpenAPI document at `/api/v1/openapi.json`.

## Tests

```sh
npm run check
npm test
```

`npm test` runs the Node tests, benchmarks and browser screenshots. The browser
test uses Playwright Chromium or installed Chrome. If neither is installed,
run `npx playwright install chromium` once. Set `CHROMIUM` to use a specific executable.

`npm run test:screenshots` captures the demo at 1440×900 and 390×844 in
`test-results/screenshots/`. It checks that each view renders and both sizes
cover the same pages. Review visual changes in the PR comment. Each update
replaces the images on the dedicated `pr-screenshots/<number>` branch.

For pixel comparisons, see [Visual regression checks](docs/VISUAL_TESTS.md).
Use `npm run visual:update` on a reviewed revision and `npm run test:visual`
on the candidate. The local report is in `test-results/visual/web/index.html`.

Run `npm run test:perf` to run only the benchmarks. Each check verifies the
result, warms up with 20 runs, then measures the median of 151 runs.

| Operation | Time limit |
| --- | ---: |
| First 25 of 1,200 assignments | 2 ms |
| Upcoming or completed assignments, 25 per page | 4 ms each |
| First 25 of 500 tasks | 1 ms |
| Calculate a week of classes | 0.5 ms |
| Search 360 lunch menus across two schools | 6 ms |
| Parse 100 iCalendar events | 6 ms |

On pull requests, CI runs the same benchmarks against the base commit and the
proposed merge on one runner. A slowdown also fails if it exceeds both 50%
and 0.25 ms. Every run writes a table to the Actions summary. For same-repository
PRs other than Dependabot, CI also updates one comment on the PR.

The Apps Script bridge needs a real school account for end-to-end authorization testing. Local tests cover signatures, expiry, replay protection, pairing, account migration, Classroom replacement, and calendar plan generation.

## Documentation

- [Apps Script setup](docs/APPS_SCRIPT_SETUP.md)
- [Canvas setup](docs/CANVAS_SETUP.md)
- [Deployment](DEPLOY.md)
- [Automation behavior](docs/AUTOMATION.md)
- [Architecture decision](docs/APPS_SCRIPT_ARCHITECTURE.md)
- [Operations](docs/OPERATIONS.md)
- [Full documentation index](docs/README.md)
- [Native build setup](docs/NATIVE_BUILDS.md)

The schedule baseline and attribution remain in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). No student records, Google tokens, model weights, or production credentials are included.
