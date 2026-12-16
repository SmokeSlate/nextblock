# Apps Script bridge health

For a missing Classroom stream, check the deployment permissions in [Apps Script setup](APPS_SCRIPT_SETUP.md) before investigating trigger health. A successful assignment sync can coexist with a denied announcements or materials feed.

## Problem

Google can reject an installable trigger before `syncWickCentral` starts. In that case the bridge receives neither a cycle nor an error report. The existing connection record only stores contact timestamps, so pairing can look successful even when the first Classroom import never happened. `users.last_sync` is also shared by Classroom and Canvas, which can hide a stopped Classroom bridge.

## Usage

The bridge handlers record lifecycle events. The background loop runs one detector after its normal cleanup work.

```js
markAppsScriptPaired(db, userId, email, now);
markAppsScriptSuccess(db, userId, now);
markAppsScriptError(db, userId, now);

const transitions = detectAppsScriptHealth(db, diagnostics, {now});
const summary = appsScriptHealthSummary(db);
```

UI callers read the persisted state instead of guessing from the shared academic timestamp.

```js
const user = publicUser(joinedUserRow, env);
// user.bridgeState: verifying | healthy | error | silent | stale | revoked
```

## Shape

`apps_script_connections` owns the lifecycle. It stores `paired_at`, `health_state`, and `health_changed_at` alongside the existing contact and success timestamps. `server/apps-script-health.mjs` is the only module that decides when a connection changes state.

The detector makes absence observable. A connection becomes `silent` when no first success arrives within five minutes, and `stale` when a previously healthy connection misses signed cycles for fifteen minutes. It writes one scrubbed bug report and one structured log entry per unhealthy transition. A successful cycle changes the state to `healthy` and resolves monitor-generated reports for that account.

This keeps one public operation for detection and one summary operation for admin views. Callers do not need to know timeout rules or SQL details.

## Synthesis decision

Use a persisted lifecycle on the existing connection row. It survives restarts, produces transition-based logs instead of minute-by-minute noise, and lets both student and admin views use the same state.

## Tradeoffs accepted

- We accept detection after a five-minute grace period because Google provides no callback when it rejects a trigger before the handler starts.
- We accept one health report per affected account so account diagnostics remain accurate.
- We keep timestamps for evidence while treating the lifecycle state as the display contract.

## Alternatives considered

A derived-only detector using `last_seen` and `last_success` would avoid a migration, but it would report the same outage after every restart or every minute unless it added another deduplication mechanism. A separate heartbeat table would preserve history, but it would duplicate connection ownership and add joins without improving detection.

## Open questions and risks

- Should Next Block notify students after a bridge enters `silent` or `stale`? The first version limits this to in-app warnings and the admin queue to avoid notification spam.
- Google does not expose the reason for a pre-handler rejection, so the detector must label it as a missing heartbeat rather than claiming authorization definitely failed.

## Next implementation step

Add lifecycle columns and detector tests, then connect pairing, success, error, admin, and student views to the new state.
