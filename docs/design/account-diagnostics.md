# Account diagnostics

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

Administrators can see that a student's Google Classroom data is stale, but the current UI does not assemble the evidence needed to tell a revoked bridge from an empty Classroom snapshot or a failure that happens before Apps Script reaches Next Block. The server never receives a student's Google token, so the diagnostic must be honest about that boundary. It can test Next Block's configuration, account state, bridge traffic, imported snapshot, automation status, and scrubbed bridge reports. It cannot call Google as the student.

## Usage

An administrator opens Settings, chooses **Run account diagnostics**, selects a student, and runs the check. The same action is available beside each student in Administration.

The browser makes one request:

```js
const report = await api(`/api/admin/students/${studentId}/diagnostics`, {
  method: 'POST',
  body: {}
});
```

The result is a finished, display-ready report:

```js
{
  checkedAt: 1791417600000,
  account: {id, name, email},
  summary: {
    status: 'fail',
    headline: 'Google Classroom has not reached Next Block recently.',
    nextAction: 'Ask this student to use Repair Google sync in Settings.'
  },
  checks: [
    {id: 'bridge', label: 'Apps Script connection', status: 'pass', detail: 'Connected.'},
    {id: 'freshness', label: 'Latest Classroom sync', status: 'fail', detail: '...', action: '...'}
  ],
  evidence: {
    classroom: {courses: 4, assignments: 18, lastSuccess: 1791410000000},
    bridge: {connected: true, lastContact: 1791410000000},
    reports: [{category: 'authorization', retryable: false, occurrences: 2, lastSeen: 1791410100000}]
  },
  limits: ['Next Block cannot run Google APIs as this student because their Google credential stays in Apps Script.']
}
```

The UI treats every string as untrusted text and escapes it. It does not render class names, assignment titles, tokens, stack traces, or raw error messages.

## Shape

`server/account-diagnostics.mjs` owns the diagnostic policy behind one function:

```js
runAccountDiagnostic(db, env, studentId, {now, bridgeReports}) -> AccountDiagnostic
```

The function validates the target, gathers local evidence, classifies each check, and chooses the first useful recovery action. The HTTP route only checks admin access, obtains that student's already-scrubbed Apps Script report metadata, audits the run, and serializes the result. The browser only requests and renders the report.

`createDiagnostics()` adds one narrow query:

```js
forActor(actorId, {source, limit}) -> ScrubbedDiagnosticReport[]
```

This keeps the one-way actor hash private to the diagnostics module. The account diagnostic receives report metadata rather than learning the bug-report storage scheme.

The status variants are `pass`, `warning`, `fail`, and `unknown`. The report always contains the same check IDs, so UI code does not infer server policy from raw database fields. Boundary validation remains in the HTTP route and target lookup. Inside the diagnostic module, database rows are converted to the report shape immediately.

## Synthesis decision

Two designs were compared. The chosen design uses one deep account-diagnostic module and one endpoint. It keeps diagnosis policy server-side and gives the browser a stable, finished report. A provider registry was rejected because callers would need to coordinate bridge, Classroom, calendar, and report checks themselves, and each provider would expose its storage details. The registry shape is useful only when providers can perform independent live checks, which is not true for student-owned Apps Script credentials.

## Tradeoffs accepted

- We accept a point-in-time report in exchange for a deterministic result that does not mutate the student's connections.
- We accept an explicit "cannot test inside Google" limitation in exchange for keeping student Google credentials out of Next Block.
- We accept fixed check IDs in exchange for simple rendering and testable recovery advice.

## Alternatives considered

- A generic provider-check registry lost because it exposes internal stages to the route and browser while hiding little complexity.
- A diagnostics section built from the existing admin-state payload lost because it would send extra per-student evidence for every account before an administrator asks for it.

## Open questions and risks

- Could a future school-owned Google service account provide a real Google-side health check? If so, it should add evidence to this report without changing the browser contract.
- Does a school want diagnostic runs retained longer than the existing 90-day admin audit? The first version follows the current audit policy.

## Next implementation step

Add unit tests for stale, healthy, disconnected, and pre-start failure cases, then wire the endpoint and both admin entry points to the report renderer.
