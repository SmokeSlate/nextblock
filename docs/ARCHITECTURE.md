# Architecture and data boundaries

## Components

```text
Browser, installed PWA or native app
        |
        | HTTPS with a session cookie or scoped token
        v
Node HTTP application ---- SQLite
        ^                    |
        | signed cycles      `---- private ICS feeds
        |
Central Apps Script web app
        |
        +---- Classroom courses, work and stream posts
        `---- dedicated Google Calendar writes
```

The production origin is `https://nextblock.fyi`. The main interface lives in `beta/`. The server publishes the privacy policy and terms from `docs/site/` via `beta/guides.mjs`. The remaining documentation stays outside the public route table.

`server/app.mjs` is the browser and HTTP boundary. `server/provider-auth.mjs` owns Google and Canvas sign-in, provider callbacks, and identity linking. `server/apps-script.mjs` owns bridge pairing, snapshot validation, and import. `server/db.mjs` owns the schema. `server/security.mjs` handles encryption, cookies, request limits, and constant-time secret comparison. `public/core/schedule.js` is shared by browser schedule rendering and server calendar generation.

`server/diagnostics.mjs` is the only diagnostics boundary. It emits structured request logs, scrubs sensitive values, fingerprints and deduplicates failures, and manages retention and resolution. The browser and Apps Script send only bounded technical error fields; the server never persists their request bodies or academic payloads as diagnostics.

`google-apps-script/Code.gs` owns Google authorization and API access. It runs as the student accessing the centrally managed web app, installs a trigger owned by that student, and sends signed snapshots to Node. The script applies the desired event set returned by Node only to its marked secondary calendar.

## Authentication

Apps Script login starts with a random ten-minute pairing state and a separate browser-binding cookie. Apps Script reports the effective school email in an HMAC-SHA256 signed request. The server verifies the shared secret, allowed domain, state expiry, and replay nonce. The browser receives a local session only when it returns with the matching pairing cookie.

Sessions use 32 random bytes. SQLite stores only the session token's SHA-256 hash, a CSRF token, local user ID, and expiry. HTTPS uses `__Host-` cookie names with Secure, HttpOnly, SameSite=Lax, and Path=/. Every session-authenticated account change requires both the configured Origin and the session CSRF header.

Bridge cycles expire after five minutes and use one-use nonces. The central script and its Script Properties must remain operator-owned. If a student can edit the script or read the shared secret, Classroom membership can no longer be trusted for classmate matching.

Google sign-in requests identity scopes and discards the returned tokens after checking the Workspace identity. Apps Script keeps its own Classroom and Calendar authorization. Next Block encrypts Canvas OAuth credentials for background sync and links Canvas sign-in by school origin and Canvas user ID.

## Data flow

Each Apps Script cycle sends a complete bounded Classroom snapshot. Node validates course and assignment IDs, relationships, sizes, due dates, and Classroom URLs before replacing the stored snapshot in one transaction. Absent courses lose their assignments and saved block mappings. A non-empty active-course snapshot refreshes student verification.

The manifest does not grant mailbox access. The signed Classroom cycle includes assignments, announcements and materials. The server keeps the latest successful feed per course and post type. Dismissal changes only the alert state for that account. See [Apps Script setup](APPS_SCRIPT_SETUP.md) for permissions and limits.

The local `auto_events` ledger remains the calendar source of truth. Node returns deterministic event IDs, content fingerprints, and bodies. Apps Script lists only events with its private owner marker, inserts or updates the desired set, and removes stale owned events. It refuses `primary` and verifies the owner marker on its stored secondary calendar.

## Privacy

SQLite contains school emails, course memberships, assignments, Classroom posts, preferences, tasks and event titles. Assignment and profile fields are not separately encrypted. Protect the host, volume, backups, `.env`, and Script Properties.

Classmate matching requires both users to opt in, an exact shared Classroom course ID, the same school domain, and verification newer than 24 hours. Students may hide individual courses. The API never returns peer emails.

The service worker caches a fixed public shell and never intercepts `/api/`, `/auth/`, `/bridge/`, or private calendar requests. With explicit device consent, the page sends a separate, whitelisted 24-hour snapshot to a private service-worker cache. It contains schedule presentation data, visible assignments, and lunch menus, but no API response, token, email, class chat, classmate list, or personal task.

## API outline

| Route | Access and purpose |
|---|---|
| `GET /privacy`, `/terms` | Public policies |
| `/api/v1/*` | [Scoped API for apps and scripts](API.md) |
| `GET /healthz` | Public Node and SQLite health |
| `GET /api/public/config` | Public setup state without secrets |
| `GET /auth/apps-script` | Begin browser-bound Apps Script pairing or manual sync, using a self-closing popup when requested |
| `GET /auth/apps-script/callback` | Finish pairing, create a local session, and notify the original window |
| `GET /auth/{google,canvas}/start` | Start provider sign-in with a browser-bound OAuth state |
| `GET /auth/{google,canvas}/callback` | Exchange the provider code and finish sign-in or account linking |
| `POST /api/auth/{google,canvas}/link` | Authorize a provider connection from the current account |
| `POST /bridge/v1/pair` | Signed Apps Script identity pairing |
| `POST /bridge/v1/cycle` | Signed Classroom snapshot and Calendar results |
| `POST /bridge/v1/report` | Signed, scrubbed Apps Script failure report |
| `GET /api/bootstrap` | Current user's profile, courses, assignments, tasks, and schedule data |
| `PATCH /api/settings` | Sanitized user preferences |
| `POST /api/diagnostics/client-error` | Authenticated, optional browser failure report |
| `GET /api/courses/:id/classmates` | Eligible opted-in participants in an owned course |
| `/api/automation/*` | Mail review, schedules, feeds, buses, and automation settings |
| `GET /calendar/:secret/:category.ics` | Revocable private calendar subscription |
| `/api/admin/*` | Operator calendar, imports, and notices |

## Deployment checks still required

Local tests do not prove school authorization, Apps Script domain behavior, per-user trigger creation, quotas, live Calendar writes, device installation, backups, or the current school timetable. Test those with approved accounts before inviting students.
