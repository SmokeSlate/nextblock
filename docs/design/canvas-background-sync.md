# Canvas background sync

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

Canvas already had a minute timer in `server/index.mjs`, but it used the last successful sync as its only clock. A failed request therefore retried every minute, and manual sync could overlap the background request. The background behavior also had no direct test boundary.

## Usage, caller's view

Startup creates one Canvas service and passes it to the HTTP app:

```js
const canvas=createCanvasService(db,env);
canvas.start();
const server=createApp(db,env,{worker,canvas});
```

Routes call `canvas.connect`, `canvas.syncNow`, `canvas.disconnect`, and `canvas.view`. Scheduled and manual requests share the same in-process run for the configured owner.

## Shape

`createCanvasService` owns the timer, due-row selection, duplicate-run coalescing, and retry schedule. `syncCanvas` keeps Canvas HTTP, normalization, exact-origin validation, and provider-scoped snapshot replacement. The connection row gains a revision, sync state, next-attempt time, and failure count. Those fields make the schedule survive restarts and let an in-flight response detect token replacement or disconnect before it writes.

A success schedules the next run 30 minutes later. Temporary errors retry after 5, 15, 30, 60, then 180 minutes. A 401 blocks background work until the owner replaces the token or explicitly retries. The scheduler remains independent of mailbox automation.

## Synthesis decision

Candidate B is the base because one service gives every Canvas trigger the same concurrency boundary without adding a durable job queue. Candidate A contributed the persisted due time and explicit authentication-failure pause. Leases and asynchronous 202 routes were rejected because this deployment permits one Canvas owner and runs one Node process with one SQLite file.

## Tradeoffs accepted

- We accept one Canvas run at a time in exchange for predictable API load.
- We accept four scheduling columns in exchange for restart-safe pacing and stale-response protection.
- We keep the existing synchronous HTTP response so connection and manual-sync errors remain visible immediately.

## Alternatives considered

Keeping the query in `server/index.mjs` was smaller, but it left retry policy and concurrency outside the Canvas boundary. Adding Canvas to the mail automation worker tied sync eligibility to unrelated mailbox settings. A general job table added more interface than this single-owner integration needs.

## Open questions and risks

- Is a 30-minute successful-sync cadence acceptable to the Canvas administrator?
- If Next Block ever runs more than one Node process, should the in-process run map become a SQLite lease?

## Next implementation step

Add deterministic service tests for due scheduling, backoff, and stale connection revisions, then replace the timer in `server/index.mjs`.
