# Clubs and student management beta

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Goal

Publish an isolated, fictional-data beta at `betawc.smke.gg` that adds club discovery, membership workflows, club leadership tools, and an administrator-only student directory without putting production data or the production database at risk.

## Candidate A — normalized domain model (chosen)

Store clubs and memberships in separate relational tables. A club has a publication state and an open or approval-based membership policy. Memberships have an explicit status and role. Student access controls remain policy fields on the existing user record; Google identity fields remain read-only.

The server owns every permission decision. Students receive only published club metadata and display names. Club leaders can review their own club roster. App administrators can create, edit, publish, archive, and manage all clubs, and can suspend or manually verify an account. Every administrative mutation is audited.

This shape supports searching, counts, uniqueness, foreign-key cleanup, and future events without parsing JSON blobs. It also makes privacy tests direct: discovery queries do not select email addresses.

## Candidate B — settings-backed catalog (rejected)

Store a complete club catalog and membership arrays in the `settings` table as JSON. This would require fewer tables, but every join, approval, duplicate check, count, and permission rule would become application-side filtering. Concurrent joins could overwrite each other, student deletion would leave stale membership IDs, and it would be too easy to return a private field with a public club object.

## Boundaries

- `server/clubs.mjs` owns club validation, discovery, membership transitions, and leader/admin policy.
- `server/student-admin.mjs` owns the safe student-directory projection and account-policy mutations.
- `server/app.mjs` remains a thin HTTP adapter.
- The beta uses its own container, port 3004, volume, and fictional seed data. Production `wc.smke.gg` and its SQLite volume are not modified by the beta deployment.
- `betawc.smke.gg` may run the fictional demo over HTTPS through `BETA_MODE=true`; live learning-system credentials are rejected in that mode.

## Invariants

- Draft and archived clubs never appear in student discovery.
- One user has at most one membership per club.
- A pending membership is created only for approval-based clubs.
- Only a club leader or app administrator can approve, decline, or change a roster role.
- A non-administrator never receives another student's email address or administrative note.
- An administrator cannot suspend their own current account.
- Suspension blocks authenticated app access while preserving the account for reactivation and audit.

## Verification

API tests cover discovery privacy, open and approval-based joins, roster authorization, club administration, student suspension and verification controls, and ordinary-user denial. The normal application test and check suites must pass before deployment. The deployed beta is then verified through its public health endpoint and one browser workflow.
