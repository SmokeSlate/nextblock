# Candidate A: dedicated Canvas sync worker

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Usage, from the caller's view

`server/index.mjs` starts Canvas sync as a peer of the mail automation worker. The HTTP app can request work, but it does not run Canvas network calls inside a request.

```js
const automationWorker = createAutomationWorker(db, env);
const canvasWorker = createCanvasSyncWorker(db, env);

automationWorker.start();
canvasWorker.start();

const server = createApp(db, env, {automationWorker, canvasWorker});

async function close() {
  server.close();
  await Promise.all([automationWorker.stop(), canvasWorker.stop()]);
  db.close();
}
```

Connecting or rotating a token validates and stores it, marks the connection due, and wakes the worker. The request finishes before the full course import.

```js
await connectCanvasAccessToken(db, env, user.id, input);
const request = canvasWorker.request(user.id, "connected");
json(res, request, 202); // { queued: true, alreadyRunning: false }
```

The manual sync route uses the same `request` method. `/api/bootstrap` reports `syncState`, `lastAttempt`, `lastSync`, and `error`; the existing client polling picks up completion. No caller selects records, owns retries, or calls `syncCanvas` directly.

## Problem

The repository already performs background Canvas work in the minute timer in `server/index.mjs`. That code selects one connection whose `last_sync` is older than 30 minutes and calls `syncCanvas`. It has four sharp edges. Manual, connection-time, and background syncs can overlap. Failed connections retry every minute without backoff. The timer's `busy` flag makes a slow Canvas request block feed imports and expiry cleanup. Schedule state lives only in `last_sync`, so a restart cannot distinguish a failed attempt from work that was never tried.

`server/automation/engine.mjs` provides a useful lifecycle model, but it owns IMAP intake, message extraction, and calendar reconciliation. Canvas must continue to run when `AUTOMATION_ENABLED` is false, so adding Canvas branches to that engine would join unrelated policies.

## Shape

### Stored state

Extend `canvas_connections` rather than add a general jobs table:

```text
last_attempt   INTEGER NULL
next_sync      INTEGER NULL
failure_count  INTEGER NOT NULL DEFAULT 0
lease_id       TEXT NULL
lease_until    INTEGER NULL
```

The existing `last_sync` remains the last successful snapshot time. `next_sync` is the only due-time authority. It is `NULL` after disconnect or an authentication failure. Connection and token rotation set it to the current time. The UI derives status from these fields; it does not persist a second status enum.

### Signatures

```js
// server/canvas-worker.mjs
export function createCanvasSyncWorker(
  db,
  env,
  {
    syncFn = syncCanvas,
    now = Date.now,
    randomId = randomUUID,
    logger = console,
    setIntervalFn = setInterval,
  } = {},
) {
  return {
    start(),
    request(userId, reason = "manual"),
    stop(),
    tick(), // deterministic test seam
    get busy(),
  };
}

// server/canvas.mjs
export async function syncCanvas(
  db,
  env,
  userId,
  {fetcher = fetch, now = Date.now(), signal} = {},
);
```

The worker has a small interface and hides selection, claiming, retries, ordering, wakeups, and shutdown. `syncCanvas` keeps ownership of Canvas credentials, protocol validation, pagination, wire parsing, and the provider-scoped snapshot. The worker only interprets the existing `HttpError.status` values needed for retry policy.

### Runtime flow

1. `start` returns immediately when `env.background` or `env.canvasReady` is false. Otherwise it polls every 60 seconds and runs one initial tick.
2. `tick` selects the earliest active row with `next_sync <= now` and no live lease. A short SQLite transaction conditionally sets a random `lease_id`, `lease_until`, and `last_attempt`. If the update loses a race, the worker selects again.
3. One worker processes one connection at a time. This matches the current single-owner Canvas mode and avoids bursts against Canvas. It keeps claiming until no due rows remain.
4. The worker calls `syncCanvas` with an outer abort signal. The run deadline is shorter than the lease. Each existing per-request timeout remains in force.
5. Success clears the lease, resets `failure_count`, clears `sync_error`, records `last_sync`, and sets `next_sync` to 30 minutes later.
6. A 401 clears the lease and sets `next_sync` to `NULL`. The UI asks the owner to replace the token. Other failures store a bounded message and use exponential backoff from one minute to six hours, with stable per-user jitter.
7. `request` moves `next_sync` to the current time and schedules a microtask tick. If that user already has a live lease, it returns `alreadyRunning: true` and does not schedule a duplicate run.

Lease completion updates use `WHERE lease_id = ?`. A stale process therefore cannot overwrite newer scheduling metadata. The outer deadline prevents a run from surviving past its lease and later replacing a newer snapshot. Token rotation and disconnect return 409 while that user's lease is live; this keeps credential changes and snapshot commits ordered without exposing locking methods to HTTP callers.

Repeated sync is safe because `replaceAcademicSnapshot` replaces only the Canvas provider rows inside one transaction. Hidden preferences survive. Removed-course tombstones still suppress re-import. If the process dies after snapshot commit but before lease completion, the lease expires and the next identical import repairs the schedule metadata.

## Module map

- `server/canvas-worker.mjs` owns due selection, leases, retry timing, wakeups, logging, and graceful stop.
- `server/canvas.mjs` owns Canvas HTTP and snapshot construction. It stops writing scheduling fields and accepts the worker's abort signal.
- `server/db.mjs` adds the five scheduling columns with a versioned migration and an index on active due work.
- `server/index.mjs` starts and stops the new worker. Its existing maintenance timer keeps only feed sync and expiry cleanup.
- `server/app.mjs` receives `canvasWorker`; connect and manual sync routes queue work and return 202.
- `server/config.mjs` keeps `BACKGROUND_SYNC` as the master switch and adds `CANVAS_SYNC_INTERVAL_MINUTES`, default 30 with a safe lower bound of 5.
- `public/app.js` renders queued, syncing, healthy, needs-token, and retrying states from bootstrap data.
- `tests/canvas-worker.test.mjs` covers scheduling policy. `tests/canvas.test.mjs` remains focused on Canvas parsing, security, and snapshot behavior. `tests/api.test.mjs` covers the 202 routes and authorization.

## Synthesis decision

Candidate A extracts the existing index loop into a dedicated, persistent worker. It copies the proven lifecycle shape of the automation worker without putting Canvas policy inside the mail engine. The main change is not another timer. It is one owner for every path that can start a Canvas sync.

## Tradeoffs accepted

- We accept serialized Canvas work in exchange for predictable API load and simple locking. The current product permits one token owner, so parallel workers add no user value.
- We accept five nullable scheduling columns in exchange for restart-safe retries and process-safe claims.
- We accept 202 responses for connect and manual sync in exchange for short HTTP requests and one concurrency path.
- We accept a fixed retry policy in code in exchange for one configuration knob instead of several deployment settings.

## Alternatives considered

Keeping the loop in `server/index.mjs` is fewer lines, but every new policy remains visible in the process entry point and manual sync still bypasses it.

Adding Canvas to `createAutomationWorker` reuses lifecycle code, but callers would have to understand that Canvas depends on a worker gated by unrelated IMAP and calendar settings. It also makes tests and shutdown failures cross subsystem boundaries.

A general durable job queue would hide more scheduling machinery, but Next Block has no second job type that needs leases. Its schema and dispatch API would be broader than this feature.

## Open questions and risks

- Is a 30-minute success interval acceptable to the school's Canvas administrator and rate limits?
- Should a 401 remain paused until token rotation, or should an administrator be able to queue one explicit retry with the same token?
- Does deployment guarantee one writable SQLite database shared by all app processes? If each replica has its own database file, leases cannot coordinate them.
- What maximum whole-sync deadline covers the owner's real course count while staying shorter than the lease?
- Should the UI distinguish rate limiting from other temporary errors, which would require preserving Canvas 429 information in `HttpError`?

## Minimal implementation path

First add the migration and worker claim tests. Then move scheduling writes out of `syncCanvas`, add abort propagation, and make the worker tests pass. Finally wire `server/index.mjs` and `server/app.mjs`, update the 202 response UI, and remove the old Canvas branch from the maintenance timer.
