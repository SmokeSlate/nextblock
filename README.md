# WickCentral automatic schedule

A self-hosted student schedule app with Google Apps Script, Google Classroom and Canvas assignments, class chats, school calendar feeds, phone calendar sync, and a host-local model for lunch summaries.

WickCentral does not use a Google OAuth client or store Google access and refresh tokens. The included Apps Script runs under the student's Google account, sends signed snapshots to WickCentral, and updates a dedicated secondary calendar. Google still asks the student to authorize the script, and school policy still applies.

## Try the fictional demo

Node 22.16 or newer is enough. No package installation is required.

```sh
npm run demo
```

Open [http://localhost:3000](http://localhost:3000).

You can also run the demo in Docker:

```sh
docker compose -f compose.demo.yml up --build
```

The demo uses fictional local data and never contacts Google.

## Run the full app

Use an always-on machine with Docker Engine and Compose. An 8 GB machine is a reasonable starting point for the app and the Qwen model, though actual memory use depends on message size and load.

Generate `.env`:

```sh
node scripts/setup.mjs
```

Configure at least:

```dotenv
APP_ORIGIN=https://schedule.your-domain.example
APPS_SCRIPT_WEB_APP_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
# Google Workspace domain deployments may instead use:
# https://script.google.com/a/macros/YOUR_SCHOOL_DOMAIN/s/DEPLOYMENT_ID/exec
APPS_SCRIPT_SHARED_SECRET=generated-by-setup
ALLOWED_GOOGLE_DOMAINS=north.example,south.example
ADMIN_EMAILS=your-school-email@north.example
CLOUDFLARE_TUNNEL_TOKEN=your-named-tunnel-token
AUTOMATION_ENABLED=true
VAPID_PUBLIC_KEY=generated-by-setup
VAPID_PRIVATE_KEY=generated-by-setup
VAPID_SUBJECT=https://schedule.your-domain.example/
SCHOOL_ICS_URL=
```

Follow [the Apps Script setup](docs/APPS_SCRIPT_SETUP.md), install the pinned native llama.cpp binary and model, then start the Docker app:

```sh
sudo sh scripts/install-llama-mb1.sh
docker compose -f compose.mb1.yml up -d --build
```

The mb-1 deployment binds both WickCentral and llama.cpp to host loopback. Its Cloudflare connector routes the public hostname to `http://localhost:3010`. Do not expose llama.cpp or forward port 11435.

The server refreshes `SCHOOL_ICS_URL` every 15 minutes while background sync is enabled. School-feed entries that look like closures or special schedules are queued for administrator review; the feed cannot silently change the live rotation calendar.

Canvas is optional. The operator configures one fixed Canvas site, and the deployment owner supplies only their encrypted personal access token. The server refreshes connected Canvas courses and assignments every 30 minutes without requiring an open browser. Follow [the Canvas setup](docs/CANVAS_SETUP.md).

Push notifications are optional per device. Desktop browsers and installed mobile PWAs can receive assignment reminders and school alerts while WickCentral is closed. See [the notification setup](docs/PUSH_NOTIFICATIONS.md).

A .NET MAUI app with native controls covers Windows, macOS, iOS, and Android. It signs users in through WickCentral OAuth 2.0 with PKCE and stores rotating refresh tokens in device secure storage. The older Tauri web wrapper remains in the repo. Download development installers from [GitHub Releases](https://github.com/SmokeSlate/wickcentral/releases). See [native builds](docs/NATIVE_BUILDS.md).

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
WickCentral imports Classroom data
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

Authorization pairs the account, rotates its recurring trigger, and requires one successful Classroom cycle before setup returns to WickCentral. The trigger then targets one signed cycle per minute. The server marks a connection silent if its first verified cycle never arrives, and stale if a previously healthy heartbeat stops. The small deployed bootstrap caches a signed runtime in Script Properties and checks the WickCentral server for updates every five minutes. The Node server never receives the script's Google token.

Each Workspace domain needs an Apps Script deployment that its students can open. The production North deployment cannot sign in South Campus accounts by itself. Deploy the same script under South Campus before offering Google Classroom sync there; the server allowlist already accepts both domains.

## Safety boundaries

- The central Apps Script project and its Script Properties must remain operator-owned. Students may run it but must not edit it.
- Bridge messages use HMAC-SHA256, expire after five minutes, and carry one-use nonces.
- Browser pairing also uses a separate ten-minute state bound to an HttpOnly cookie.
- Google Calendar writes go only to the script-created secondary calendar. The script refuses the primary calendar and checks its owner marker.
- Private ICS links are bearer secrets. Anyone holding one can read that feed until it is revoked.

## Personal API

Create a bearer token in **Settings → Developer API** to use the versioned `/api/v1` interface. It covers schedules, courses, assignments, tasks, lunch menus, notices, notification preferences, settings, classmates, and calendar exports. See [the API guide](docs/API.md) or the live OpenAPI document at `/api/v1/openapi.json`.

## Tests

```sh
npm run check
npm test
```

The server and Node tests use built-in Node modules.

The Apps Script bridge needs a real school account for end-to-end authorization testing. Local tests cover signatures, expiry, replay protection, pairing, account migration, Classroom replacement, and calendar plan generation.

## Documentation

- [Apps Script setup](docs/APPS_SCRIPT_SETUP.md)
- [Canvas setup](docs/CANVAS_SETUP.md)
- [Deployment](DEPLOY.md)
- [Automation behavior](docs/AUTOMATION.md)
- [Architecture decision](docs/APPS_SCRIPT_ARCHITECTURE.md)
- [Operations](docs/OPERATIONS.md)
- [Current automated test report](docs/AUTOMATION_TEST_REPORT.md)
- [Native build setup](docs/NATIVE_BUILDS.md)

The schedule baseline and attribution remain in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). No student records, Google tokens, model weights, or production credentials are included.
