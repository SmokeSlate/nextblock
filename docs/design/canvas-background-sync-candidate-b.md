# Canvas background sync candidate B

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

Canvas already syncs on connect and through `POST /api/admin/canvas/sync`. `server/index.mjs` also polls one due connection every minute, but that poll shares a process-wide `busy` flag with feed refresh, retries every minute after a failure because `last_sync` stays old, and does not coordinate with manual sync. A slower stale run can therefore race a newer run or a disconnect. The design must preserve the existing single-owner token rule, same-origin Canvas HTTP checks, complete-snapshot replacement, provider-scoped course deletion, and last-good-data behavior.

## Usage, caller's view

Startup creates one Canvas service. The service owns manual and scheduled runs, so callers never select due rows or call the Canvas adapter directly.

```js
const canvas = createCanvasService(db, env);
canvas.start();

const server = createApp(db, env, {worker, canvas});

async function close() {
  server.close();
  await Promise.all([worker.stop(), canvas.stop()]);
  db.close();
}
```

The HTTP routes keep their current behavior, but use the same service as the background loop.

```js
await canvas.connect(user.id, {origin, accessToken});
await canvas.syncNow(user.id, 'manual');
canvas.disconnect(user.id);
canvas.view(user.id);
```

`syncNow` returns the existing sync report. If a run for that user is already active, it returns that run's promise instead of starting another request sequence. A successful connection schedules the next run automatically. A disconnect cancels future runs and invalidates any response already in flight.

The browser contract does not grow. `GET /api/bootstrap` still returns `canvasConnectionView`, and the existing Sync and Disconnect controls keep using the same routes.

## Shape

### Domain types

```ts
type CanvasSyncTrigger = 'connect' | 'manual' | 'background' | 'course-restore';

type CanvasConnectionRevision = number;

type CanvasSyncSchedule = {
  state: 'idle' | 'retry' | 'blocked';
  nextAttemptAt: number | null;
  failureCount: number;
};

type CanvasSyncReport = {
  courses: number;
  assignments: number;
  suppressed: number;
  warnings: string[];
};

type CanvasService = {
  start(): void;
  stop(): Promise<void>;
  connect(userId: string, input: CanvasTokenInput): Promise<CanvasSyncReport>;
  syncNow(userId: string, trigger?: CanvasSyncTrigger): Promise<CanvasSyncReport>;
  disconnect(userId: string): {ok: true};
  view(userId: string): CanvasConnectionView;
};
```

### Public signatures

```js
// server/canvas.mjs
export function createCanvasService(
  db,
  env,
  {fetcher = fetch, now = Date.now, timers = globalThis} = {}
): CanvasService;

// server/app.mjs
export function createApp(db, env, {worker = null, canvas} = {});
```

Canvas response objects, pagination, token decryption, due-row selection, retry policy, and active-run bookkeeping remain private to `server/canvas.mjs`. `createCanvasService` replaces the current four function exports. This is a deeper interface than adding a scheduler helper because the caller no longer coordinates credentials, sync, status, and timing. Per information-hiding, Canvas policy has one owner.

### Persistent connection state

Add four fields to `canvas_connections` through the existing startup migration path:

```sql
connection_revision INTEGER NOT NULL DEFAULT 1,
sync_state TEXT NOT NULL DEFAULT 'idle'
  CHECK(sync_state IN ('idle', 'retry', 'blocked')),
next_attempt_at INTEGER,
failure_count INTEGER NOT NULL DEFAULT 0
```

`last_sync` continues to mean last successful Canvas snapshot. It must not double as the work queue. Existing active rows migrate to `next_attempt_at = COALESCE(last_sync + 1800000, connected_at)`.

Every connect, token replacement, and disconnect increments `connection_revision`. A run captures the revision before its first network request and checks it again immediately before the synchronous snapshot transaction. If it changed, the run discards the fetched response. In the current one-process SQLite deployment, no JavaScript task can interleave between that final check and `replaceAcademicSnapshot`'s synchronous transaction.

### Run and retry policy

The service keeps a `Map<userId, Promise<CanvasSyncReport>>`. Connect, manual sync, course restore, and background sync all enter through the same private `run` function. This makes duplicate triggers idempotent at the network boundary and avoids a second lock API, per laziness-protocol.

On success, the service commits the complete Canvas snapshot, then sets `last_sync`, clears `sync_error`, resets `failure_count`, sets `sync_state = 'idle'`, and schedules `next_attempt_at` for 30 minutes later. If the process stops after the snapshot commit but before the schedule update, the next run safely repeats the same provider-scoped replacement.

Transient network, timeout, 429, and 5xx failures preserve the last snapshot and set `sync_state = 'retry'`. Retry delay is private policy with bounded exponential backoff: 5, 15, 30, 60, then 180 minutes. A 401 sets `sync_state = 'blocked'` and `next_attempt_at = NULL`; only a successful reconnect or explicit manual retry can resume background work. Error writes include the captured connection revision so a stale failure cannot mark a replacement connection unhealthy.

The scheduler wakes once per minute and claims only the oldest row with `sync_state IN ('idle', 'retry')` and `next_attempt_at <= now`. Since the supported deployment has one configured Canvas owner and one Node process, a durable jobs table and cross-process lease would add machinery without changing the result. The in-memory promise map is the concurrency boundary.

### Data flow

1. `start()` installs the Canvas timer independently of the feed timer and returns immediately.
2. A tick selects one due active connection and calls the same coalesced run used by the HTTP route.
3. The run checks the configured owner, decrypts the token, captures `connection_revision`, fetches Canvas courses and assignments, and builds the full normalized snapshot.
4. It rereads the connection. Revoked or changed credentials invalidate the result.
5. `replaceAcademicSnapshot(db, userId, 'canvas', snapshot)` atomically replaces only Canvas rows. Hidden and removed course preferences retain their current behavior. Classroom rows remain untouched.
6. The service records success or a classified failure and calculates the next attempt.

The service deliberately does not use `createAutomationWorker`. That worker is gated by `AUTOMATION_ENABLED`, scans `auto_profiles`, and owns mailbox processing plus local calendar materialization. Canvas readiness and credentials have different lifecycle rules. Combining them would make either subsystem understand the other's eligibility and timing policy.

## Module map

- `server/canvas.mjs`: owns the service, scheduler, token lifecycle, coalescing, retry classification, Canvas HTTP, normalization, and connection view.
- `server/index.mjs`: constructs, starts, and stops the service. It no longer queries `canvas_connections` or imports `syncCanvas`.
- `server/app.mjs`: calls the injected service for connect, sync, disconnect, and bootstrap view. It contains no Canvas scheduling logic.
- `server/db.mjs`: adds the four scheduling and revision columns with an idempotent migration.
- `server/academic-store.mjs`: remains the atomic provider-snapshot and course-disposition boundary.
- `server/config.mjs`: keeps `BACKGROUND_SYNC` and the current single-owner configuration. The 30-minute cadence and retry ladder remain internal constants, so no new environment settings are required.
- `tests/canvas.test.mjs`: covers service behavior with fake time, timers, and fetch responses.
- `tests/api.test.mjs`: proves the routes use the injected service and preserve authorization and response contracts.

## Synthesis decision

This candidate has not been synthesized with the other architect candidate. Candidate B chooses one Canvas service over a timer in `server/index.mjs` or a generic job framework because it hides the full connection lifecycle behind a small caller interface and closes the current manual/background race. Synthesis should prefer this shape if reliable retry and disconnect safety matter more than minimizing the refactor.

## Tradeoffs accepted

- We accept a larger refactor of `server/canvas.mjs` in exchange for one concurrency boundary across every Canvas trigger.
- We accept persisted retry metadata in exchange for restart-safe pacing and a truthful distinction between last success and next attempt.
- We accept one-at-a-time Canvas work in exchange for predictable load under the repository's single-owner token restriction.
- We accept a fixed private 30-minute interval in exchange for avoiding configuration that operators do not need yet.
- We accept no cross-process lease in exchange for matching the documented single-process SQLite deployment.

## Alternatives considered

- Keep the query in `server/index.mjs` and add a retry map. This exposes Canvas due-selection and error policy to startup code, leaves manual sync outside the lock, and loses backoff on restart.
- Add Canvas to `createAutomationWorker`. This reuses a timer but leaks Canvas connection rules into a worker built around `auto_profiles` and `AUTOMATION_ENABLED`. Callers would still need separate connect and manual-sync coordination.
- Add a generic durable jobs table. It could support more background work later, but today it exposes queue concepts to each caller and hides little beyond one Canvas schedule. It is more code than this single-owner integration needs.

## Open questions and risks

- Should a Canvas 401 stay blocked until token replacement, or should an explicit manual sync be allowed to retry the same token?
- Must `CANVAS_TOKEN_OWNER_EMAIL` also remain an administrator, as the current `/api/admin/canvas` route requires, or should the exact owner receive a non-admin Canvas route?
- Should a background Canvas success update the generic `users.last_sync`, even though Apps Script Classroom imports use the same field?
- Is the documented one-process deployment a firm constraint, or should synthesis require a SQLite lease for accidental double-start protection?
- Should the UI expose the next retry time, or is the existing last-success and error view enough?

## Next implementation step

Write failing service tests for trigger coalescing, restart-safe backoff, 401 blocking, and disconnect-during-fetch invalidation before moving the timer out of `server/index.mjs`.
