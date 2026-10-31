> **Legacy baseline document (September 6, 2026).** Retained for the original WickCentral features. For version 1.1.0 email/calendar automation and current deployment requirements, use [DEPLOY.md](../DEPLOY.md), [AUTOMATION.md](AUTOMATION.md) and [the current test report](AUTOMATION_TEST_REPORT.md). Older dependency, permission and test-count statements below do not describe the new automation stack.

# Test and delivery report

Executed September 6, 2026. This is a report of local development checks, not a production certification.

## Results

| Check | Executed result |
|---|---|
| Node built-in automated tests | **101 passed, 0 failed, 0 skipped** |
| JavaScript and JSON checks | **26 JavaScript modules** passed syntax checks; application JSON/manifest parsed |
| Responsive Chromium rendering/interaction checks | **30 passed; 0 recorded JavaScript errors** |
| YAML syntax | Three Compose files and the GitHub Actions workflow parsed successfully |
| Direct Node runtime | Fictional demo server ran; fresh non-demo server started, answered health/config requests, and shut down cleanly |
| Docker build/run | **Not executed:** Docker CLI/daemon unavailable in this environment |
| Live school Google OAuth/Classroom | **Not executed:** operator OAuth credentials and any school approval are required |
| GitHub publication | **Not executed:** available GitHub connection has no repository-creation action; local GitHub CLI/authentication unavailable |
| Native-device/PWA installation | **Not executed:** no signed native builds or physical-device validation |

Raw output: [Node TAP](test-results/node-tests.tap), [syntax check](test-results/syntax-check.txt), [rendering report](test-results/browser-report.json).

## What the automated tests exercise

Tests run in Node.js 22.16.0, using its built-in test runner and SQLite module. SQLite produces an experimental-feature warning in this Node release. No npm runtime dependencies are required.

- `schedule.test.mjs`: all seven A–G rotation positions; weekday bell patterns; both lunch modes; holidays, weekends and year bounds; special periods, delays, early-dismissal clipping, instructional weekends, count/no-count exceptions, rotation resets, explicit blocks, grade/lunch mapping, input validation, current/next boundaries and New York daylight-saving behavior.
- `security.test.mjs`: encryption and tamper detection; user-bound token encryption; signed Google-ID claim validation and rejection cases; OAuth state/browser binding, nonce, PKCE, single-use state, a complete mocked callback, repeated authorization preserving refresh tokens; cookie/session behavior; identity, consent and membership boundaries.
- `google.test.mjs`: mocked Google API calls using `studentId=me`; pagination and repeated-page protection; own-submission-only reads; assignment snapshots and partial failures; course removal; token refresh; disconnect races; due dates and safe Classroom links.
- `ical.test.mjs`: iCalendar folding/escaping, inclusive/exclusive dates, supported recurrence and exclusions, changed/cancelled events, timezone handling, warnings for unsupported rules, public-feed address restrictions, menu preservation, export, and the nine pending reference-calendar proposals.
- `api.test.mjs`: actual local HTTP requests against the implemented server and temporary SQLite databases. Includes authentication, CSRF, user isolation, forbidden privilege/course changes, tasks, admin exceptions/reviews/notices, exports, static-path protection, account deletion, disconnect and logout. These are not only mocked route handlers.
- `service-worker.test.mjs`: the actual worker evaluated in a Node VM with browser-API doubles. Includes asset-only caching, avoidance of private API/auth responses, offline navigation fallback and scoped cache cleanup. This is **not** a live browser service-worker registration test.

The Google tests use local signing keys and fictional HTTP responses. They do not demonstrate successful consent by North's Workspace administrator, a real user, or Google's production OAuth servers.

## Browser methodology and limits

The browser harness renders the original CSS and JavaScript application modules in Chromium using fictional in-memory API responses. The fixture loader requires the local server to identify itself as demo mode before using its fictional data. No real student records were used.

Layouts were checked at **320, 393, 768 and 1440 pixels**. Checks cover Today, Planner, Classes, Campus, Settings, all four administration panels, task creation, classmate-consent interaction, device-local offline consent, theme changes and conditional special-schedule controls. The harness records no JavaScript errors and checks horizontal overflow. The supplied desktop/mobile images show the implemented interface with fictional demo content.

Managed Chromium blocked normal browser navigation to localhost (`ERR_BLOCKED_BY_ADMINISTRATOR`). That policy was not bypassed. Therefore these are **offline rendering/component-interaction checks**, not end-to-end browser-network integration, live login, service-worker installation, operating-system installation, or cross-browser certification. Server HTTP integration is covered separately by the API tests.

## Reproduce

```sh
npm run check
npm test
```

Optional browser rendering requires Python Playwright and Chromium. Run the fictional demo first, then see `tests/browser/render.py`. Playwright is a development-only tool and not needed by the application. The default executable in the harness is `/usr/bin/chromium`; adapt that test-only path on another operating system.

Once Docker is available:

```sh
docker compose -f compose.demo.yml up --build --wait
curl --fail http://localhost:3000/healthz
```

The included CI workflow runs Node checks/tests and a Docker demo smoke test **after publication and workflow execution**. Its inclusion does not mean that GitHub Actions already ran or passed.

## Required deployment acceptance checks

Before inviting students, verify the Docker image starts and persists its database across restarts; complete the Google setup and test real student-role enrollment, revoked consent and account changes; review the official school-year rotation anchor, lunch mapping, holidays and special bell times; validate the school's current menu/calendar feeds; test install/login/logout/offline behavior on actual target browsers and devices; exercise backup/restore and account deletion; and review school authorization, privacy and security requirements.

Classmate matching deliberately does not reveal a whole school directory or nonparticipating students. Both people must opt in, share an exact verified Classroom course ID and have sufficiently recent student-membership verification. A school's domain alone is not presented as proof of student status.

## Publication and deployment status

No repository was created, private or public, and no source was pushed through GitHub. `scripts/publish.mjs` is supplied for an authenticated local GitHub CLI and requests a **new private repository only**, followed by privacy verification.

The application was run directly in Node in the development environment. No public service was deployed, no production Google credentials were generated, and no Docker execution is claimed. The application is an installable PWA, not a signed App Store/Android/Windows/macOS binary distribution.

## September 6, 2026 iCal holiday-sync update

Live school iCal background sync now filters likely closures/holidays/breaks and special-schedule signals into the administrator review queue while ignoring ordinary calendar events. The feed remains review-only; no keyword match can close a school day automatically. Automated suite: 102/102 passing after this change.
