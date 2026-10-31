> **Legacy baseline document (September 6, 2026).** Retained for the original WickCentral features. For version 1.1.0 email/calendar automation and current deployment requirements, use [DEPLOY.md](../DEPLOY.md), [AUTOMATION.md](AUTOMATION.md) and [the current test report](AUTOMATION_TEST_REPORT.md). Older dependency, permission and test-count statements below do not describe the new automation stack.

# WickCentral

A redesigned, self-hosted North student companion: rotating schedules, Google Classroom assignments, opt-in classmate matching, lunch, and a calendar administration console.

**Delivery status:** source application implemented and tested locally. This archive is not a live deployment and has not been published to a GitHub repository. No Google client credentials, student records, or production secrets are included. Docker configuration is supplied, but Docker was unavailable in the build environment. See [the test report](TEST_REPORT.md) for exactly what was exercised.

## The app

The client is an **installable progressive web app (PWA)**: the same responsive application serves mobile, macOS, Windows, and the web. It includes a mobile bottom navigation bar, desktop sidebar, live period progress, week view, light/dark/system themes, accessible labels, native dialogs, and reduced-motion support. This project does not contain signed App Store, APK, EXE, or DMG packages.

The application uses **Node.js 22.16+ and SQLite**, with no third-party runtime dependencies and no frontend build step. Docker uses Node 24. No Supabase service, npm install, external font, or CDN is required.


## Try the fictional demo

With Docker installed, from this folder:

```sh
docker compose -f compose.demo.yml up --build
```

Open `http://localhost:3000`, then choose **Explore the demo**.

Alternatively, with Node 22.16 or later:

```sh
node scripts/demo.mjs
```

The demo uses fictional people, classes, assignments, and special dates. The displayed school day is September 8, 2026. It does not contact Google or the school. It binds to loopback by default; the Docker demo only publishes to `127.0.0.1`. Never publish the demo through a tunnel or public reverse proxy.

The demo database is separate from production. To remove its Docker data:

```sh
docker compose -f compose.demo.yml down -v
```

## Run your real installation in Docker

```sh
node scripts/setup.mjs
```

This creates an ignored `.env` with a new encryption key and restrictive local file permissions. **Back up that key separately from the database.** It cannot be recovered from the database.

Edit `.env` to set your Google OAuth client ID and secret, approved domain, administrator email, and public origin. The included administrator entry is a starting configuration for this project; check it before inviting anyone. Follow [Google setup](GOOGLE_SETUP.md).

For a local installation:

```sh
docker compose up -d --build
docker compose logs -f app
```

The app is available at `http://localhost:3000`. Classroom login will not work until the OAuth client is configured with the exact callback URL.

For phones or other computers, deploy over HTTPS. The standalone production Compose file includes Caddy:

```sh
# Add APP_DOMAIN=your-app-hostname to .env first.
# Point that hostname to your server and make ports 80/443 reachable.
docker compose -f compose.production.yml up -d --build
```

Do not run the local and production stacks against the same database simultaneously. Production uses `https://APP_DOMAIN`; add that exact origin and callback in Google Cloud. An existing HTTPS reverse proxy may be used instead; see [operations](OPERATIONS.md).

The application container runs as a non-root user, has a read-only root filesystem, drops Linux capabilities, and stores SQLite in a named volume. The database is not stored inside the disposable application filesystem.

## Publish to your private GitHub repository

The connected GitHub tools available during development could edit repositories but could not create one. **No repository was created and nothing was uploaded publicly.**

Install the GitHub CLI and Git locally, authenticate as `SmokeSlate`, then run:

```sh
gh auth login
node scripts/publish.mjs
```

The script creates **`SmokeSlate/wickcentral` with `--private`**, pushes the source, and verifies that GitHub reports the repository as private. It refuses to replace an existing repository, publish under a different signed-in account, or proceed with tracked runtime databases, `.env`, private keys, or credentials files.

To use another new repository name:

```sh
node scripts/publish.mjs wickcentral-app
```

Review the staged files before running any publish script. The script creates a repository in your account; it is not a simulation.

## What is included

| Area | Functionality |
|---|---|
| Schedule | A–G seven-day rotation, five classes per standard day, both lunch variants, assembly/advisory, live progress, date and week browsing, class labels and rooms |
| Exceptions | Holidays and date ranges, delayed starts, early dismissals, custom periods, per-lunch-variant periods, instructional weekends, rotation pauses/resets and explicit block orders |
| Classroom | Verified school Google login, active student courses, assignments, due dates and your own submission states, pagination, manual sync and a bounded background worker |
| Classmates | Automatic shared-course detection using exact Classroom course IDs; double opt-in; per-course hiding; 24-hour membership freshness; no peer emails or full school directory |
| Planner | Local reminders with due dates, edit/complete/delete, views for upcoming/completed work, and original Classroom links |
| Campus | Daily/weekly lunch, ICS menu import, notices, school calendar/Classroom/student support resource links |
| Account | Profile, grade and lunch choice, themes, preference reset, disconnect, data export, account deletion |
| Offline | Public app shell plus a separate device-local, 24-hour schedule snapshot; no offline assignments, classmates, email or tokens |
| Operations | Docker/Compose, optional HTTPS proxy, health endpoint, SQLite backup command, CI workflow, unit/API/rendering tests |

[Feature parity details](FEATURE_PARITY.md) compare the redesigned application with the inspected public WickCentral branch, not with uninspected App Store binaries.

## Verify the calendar before student use

For a fresh 2026–27 installation, the app provides the published opening/closing bookend dates and **nine holiday/vacation proposals in Administration → Imports**. The bundled source is North's published year calendar, not a live school feed. Date ranges between dismissal and resumption are explicitly marked as inferred for review.

**The bell-time baseline and rotation anchor are NOT certified as the 2026–27 schedule.** The source application's “underclassman/upperclassman” grade labels were inconsistent, so this app calls the two options by their actual lunch timing. A verified grade mapping can be set by the operator.

In Administration:

1. Review the school-year bounds and enter a known, official A–G anchor date/block sequence.
2. Review/import holidays and vacation ranges. Informational school events are not automatically converted into holidays.
3. Enter exact special-day periods or dismissal times. The year PDF lists November 24 and December 18 as early dismissals but does not provide times; warnings are bundled, not invented bell times.
4. Configure any grade-to-lunch mapping, exam schedules, and school-specific exceptions. Mark the year verified only after checking those details.

`SCHOOL_ICS_URL` should be North Main Calendar’s **Standard iCal URL** (Main Calendar → Calendar RSS Feeds). Background sync now filters that feed for likely no-school/holiday/break events plus early-dismissal, delay, exam/testing, and other special-schedule signals, and queues them for administrator review. It never auto-closes a date from keyword matching. The URL is intentionally not guessed in this archive because Finalsite generates subscription URLs from the calendar’s feed control. The known lunch URL from the original app remains preconfigured separately.

## Commands

```sh
npm test                         # Node's built-in test runner; no dependencies
npm run check                    # JavaScript syntax + manifest checks
npm start                        # Load .env and start directly in Node
node scripts/demo.mjs             # Separate fictional local demo
node scripts/setup.mjs            # Create .env; never overwrite an existing one
node scripts/publish.mjs          # Create and verify a NEW private GitHub repository
node --env-file-if-exists=.env scripts/backup.mjs /secure/backups/wickcentral.db
```

The optional Chromium rendering harness requires Python Playwright and Chromium; these are test tools only, not application dependencies. It uses the original UI modules with fictional in-memory API responses. It does not claim to test live browser networking or PWA installation.

## Documentation

- [Google Cloud and student verification](GOOGLE_SETUP.md)
- [Architecture, privacy and API boundaries](ARCHITECTURE.md)
- [Special schedules and calendar format](CALENDARS.md)
- [Deployment, backup and updates](OPERATIONS.md)
- [Feature parity](FEATURE_PARITY.md)
- [Executed tests and remaining verification](TEST_REPORT.md)

This is an independent student companion, not an official North service. Arrange school authorization and an appropriate privacy/retention process before inviting other students. Technical safeguards and automated tests do not replace a production security review.
