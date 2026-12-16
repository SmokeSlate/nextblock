# Apps Script bridge architecture

## Purpose

Next Block separates school sign-in from Classroom access. Google sign-in confirms identity. The school Apps Script runs as each student and handles Classroom reads and writes to a dedicated calendar. Calendar subscriptions, tasks and preferences stay with Next Block. The current manifest requests no Gmail permissions.

## Usage

The operator deploys the supplied Apps Script as a web app that executes as the accessing user. The operator saves the Next Block origin and a random shared bridge secret in Script Properties, then places the deployment URL and the same secret in Next Block's `.env`.

A student chooses **Continue through Apps Script**. Next Block creates a browser-bound, ten-minute pairing state and redirects to the central script. The script reads the effective school account, signs a pairing request, and returns the browser to Next Block. Next Block creates its local session only after both the signed script request and the original browser cookie match.

The student's trigger requests a sync every minute. The signed runtime reads courses, assignments and recent stream posts. Announcements and materials need their own read-only permissions. A failed read preserves the last available feed. Next Block validates the signed envelope, replaces the student's Classroom snapshot, reconciles the local event ledger, and returns the desired calendar snapshot. Apps Script applies that snapshot only to its dedicated secondary calendar.

## Shape

`server/apps-script.mjs` owns the bridge protocol. Its public operations start and finish browser pairing, authenticate a signed bridge envelope, import a cycle, and return a calendar snapshot. Transport details stay inside this module. Callers never handle Google wire responses or bridge secrets.

`server/app.mjs` retains local sessions, CSRF checks, rate limits, and account routes. It delegates only pairing and cycle requests to the bridge module. Existing users are matched by normalized email so a deployment can move away from OAuth without losing local records. New rows keep the legacy non-null `google_sub` column with an `apps-script:` identity until a future schema migration removes the old name.

`google-apps-script/Code.gs` owns the fast authorization handoff, trigger scheduling, signed runtime updates, retry policy, and the Script Properties cache. `google-apps-script/Runtime.gs` owns Classroom pagination and secondary-calendar writes. The server hosts that runtime at `/bridge/v1/runtime` with an HMAC signature derived from the existing bridge secret. The bootstrap keeps the last verified runtime when an update check fails. It never sends a Google access token to Next Block.

Trigger repair is explicit because an installable trigger can fail before `syncWickCentral` starts, leaving no catchable exception or signed failure report. Reconnecting authorizes the full manifest and atomically rotates the user's recurring trigger: replacement first, cleanup second. A healthy trigger migrates its schema during a later run; an unstartable trigger requires that user-owned reconnect flow.

The local `auto_events` ledger remains the calendar source of truth. Apps Script receives closed event records with deterministic IDs, lists only events carrying its owner marker, upserts the desired set, and removes stale owned events. It refuses the primary calendar and a secondary calendar with the wrong owner description.

## Synthesis decision

The selected design combines the central user-executed script from the first candidate with a signed push envelope and full desired-state calendar response. A second candidate had Node call a deployed script as an RPC service. That lost because a background Node request has no student's Google execution identity. A third option kept only ICS subscriptions, but it removed direct calendar update behavior and left Classroom login unresolved.

## Tradeoffs accepted

- We accept Apps Script trigger delay and quotas in exchange for removing refresh tokens and direct Google API calls from Next Block.
- We accept a centrally managed shared bridge secret in exchange for a dependency-free protocol. Students may have the Viewer access required for standalone triggers, but only the operator may own or edit the script and its properties.
- We accept a complete bounded Classroom snapshot in exchange for atomic replacement and simple recovery after missed trigger runs.
- We retain the legacy `google_sub` and `tokens` columns for database compatibility, but runtime code neither writes nor reads Google tokens.

## Alternatives considered

- Node-to-script RPC exposed a simple Node interface but could only access the deploying owner's data. Per-user execution would require a browser session or OAuth, so it was rejected.
- Private ICS subscriptions hid calendar write complexity but lost prompt updates and did not replace identity or Classroom access.
- A local email and shared password login was smaller, but it weakened school-account identity and made multi-user deployments easy to misconfigure.

## Open questions and risks

- Will the school allow the requested Apps Script Classroom and Calendar scopes for the central deployment?
- Does the school's Apps Script policy allow a web app executing as the accessing user to create that user's installable trigger?
- What trigger interval stays inside the school's Apps Script and Classroom API quotas for the expected number of students?

## Implementation status

The bridge handles pairing, sync, failure reports and signed runtime delivery. Google and Canvas sign-in are separate from the bridge. See [setup and repair](APPS_SCRIPT_SETUP.md) for permission changes and [operations](OPERATIONS.md) for production checks.
