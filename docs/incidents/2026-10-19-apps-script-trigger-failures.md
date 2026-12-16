# Apps Script trigger failures on student accounts

> This October 2026 report describes a past incident. For current Next Block permissions, deployment and repair instructions, see [Apps Script setup](../APPS_SCRIPT_SETUP.md).

## Outcome

The failing executions do not reach `syncWickCentral`. The evidence points to a Google-side prerequisite that differs between the project owner and student accounts, not to Next Block's server, runtime, Classroom parsing, or User Properties.

The first setting to verify is access to the standalone Apps Script project file. Google documents that users need at least view access to a standalone script for its installable triggers to run. A domain-accessible web-app deployment is separate from access to the script file. This exactly fits the observed pattern: students can run the deployed web app interactively and create a trigger, but the trigger fails at 0 seconds; the project owner can run both.

If every affected student already has view access to the script file, the remaining likely cause is a Google Workspace policy or incomplete OAuth grant for the student organizational unit. Background triggers cannot display an authorization prompt and fail immediately when a required grant is missing.

## Production evidence

The production database was read without returning names, email addresses, course data, or assignment data.

- 1 connection is healthy. It belongs to the configured Next Block administrator account.
- 9 student connections are stale.
- 1 student connection is silent and has never completed a cycle.
- Each stale student's last successful contact occurred at pairing time, within seconds of the pair request for recent accounts. That matches the explicit interactive cycle run by `completeRepairSync_()`; no later scheduled contact arrived.
- No stale student has a direct `syncWickCentral` error report after that cycle.
- The healthy account continues to send one successful `/bridge/v1/cycle` request per minute.
- Production and local Apps Script source hashes match.

This is a strong boundary test: the server accepted the students' pairing and first Classroom snapshots, so the shared bridge secret, shared Script Properties, runtime signature, server endpoint, and student data all worked. The next scheduled execution never contacted the server or its signed error-report endpoint.

## Code-path review

`google-apps-script/Code.gs` separates the interactive and background paths as follows:

1. `doGet()` requests all manifest scopes, pairs the account, creates a one-minute trigger, and calls `completeRepairSync_()`.
2. `completeRepairSync_()` calls `syncWickCentral(true)` while the user is still in the web-app request.
3. `syncWickCentral()` reads User Properties, obtains a lock, loads the signed runtime, and runs the Classroom cycle.
4. The User Properties accessor, the first backoff read, and user-lock acquisition happen before the `try` block. Classroom, hosted-runtime, server, and property-value failures after the lock is acquired are caught, classified, saved, and returned instead of being rethrown. Selected failures are signed and sent to `/bridge/v1/report`.

Therefore a runtime, Classroom, server, or corrupt property-value failure would take measurable time and appear as a completed execution with an `{ok:false}` result, plus a report at the configured checkpoints. The only in-handler calls still capable of escaping immediately are the Google-owned User Properties and Lock service accessors before the `try`. Those exact calls succeed during every student's interactive repair cycle, so stored property values do not explain the persistent background-only pattern.

The property scopes are also not consistent with the owner-only pattern:

- Script Properties contain the origin, bridge secret, and hosted runtime cache. They are shared by all users and were proven during every student's interactive cycle.
- User Properties contain trigger metadata, retry state, and calendar state. Their first accessor is outside the `try`, but corrupt stored values are converted defensively or handled later. The same student's interactive repair cycle reads the same store successfully.

## Why Repair Google sync appears to help

The current repair flow proves an interactive sync, not a background-trigger sync. `completeRepairSync_()` sends the same `/cycle` request used by the trigger, and `importAppsScriptCycle()` marks that account healthy. If Google's later time-driven execution is rejected before the handler begins, Next Block cannot tell until the heartbeat becomes stale 15 minutes later.

This explains why a student can press Repair, see fresh data, and then need Repair again the next time: the button refreshes data once, but it cannot repair missing project-file access or a Workspace policy that blocks background authorization.

## Required operator checks

1. Open the Apps Script project's Drive sharing dialog. Confirm affected students, a school group, or the school domain have **Viewer** access to the standalone script file. Deployment access alone is not enough.
2. After correcting sharing, have one affected student use Repair Google sync once. Confirm their next scheduled execution takes several seconds and completes without another browser interaction.
3. If the file is already shared correctly, check Google Admin Console policy for the student organizational unit:
   - Apps Script service access is enabled.
   - The script's OAuth client is allowed or trusted for Classroom, Calendar, external requests, and trigger management.
   - The user granted every manifest scope rather than a partial granular consent.
4. Use the execution's three-dot details from the affected student's own account to capture Google's pre-handler error text. The project owner cannot catch or report that exception from code.

## Code improvement identified

The setup protocol should distinguish an interactive repair cycle from a real trigger heartbeat. A future change should send an execution-source field and keep the connection in `verifying` until a later time-driven cycle arrives. That will not fix a Google access policy, but it will stop the UI from reporting a successful repair when only the one-time interactive refresh worked.

## Verification

- `npm test`: 223 tests passed.
- `npm run check`: syntax and manifest checks passed for 96 JavaScript modules.
- Relevant bridge tests: 37 passed.

## Primary references

- Google installable trigger restrictions: https://developers.google.com/apps-script/guides/triggers/installable
- Google authorization scopes and background triggers: https://developers.google.com/apps-script/concepts/scopes
- Google Properties Service scopes: https://developers.google.com/apps-script/guides/properties
- Google Workspace app access policy: https://support.google.com/a/answer/7281227
