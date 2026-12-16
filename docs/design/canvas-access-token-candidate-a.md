# Candidate A: administrator-managed Canvas access tokens

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

Replace Next Block's user-driven Canvas OAuth connection with one Canvas personal access token per Next Block user, entered and managed only by an administrator. Apps Script remains the sign-in mechanism and source of the local user identity. Canvas is only an academic-data connection.

The current Canvas sync boundary is already useful: `server/canvas.mjs` owns Canvas HTTP, pagination, string IDs, normalization, and snapshot import; `server/academic-store.mjs` preserves hidden and removed course behavior across provider syncs. This candidate changes credential provisioning without redesigning those parts.

This design has a release blocker: [Canvas states](https://developerdocs.instructure.com/services/canvas/oauth2/file.oauth) that manual access tokens are for testing and that a multi-user application must use OAuth rather than asking users to generate tokens. Use this candidate only for a school-controlled pilot if the Canvas institution gives written approval or provisions the tokens itself. Otherwise keep the OAuth candidate.

## Usage

An administrator signs in through the existing Apps Script flow, opens **Administration > Canvas connections**, selects an existing Next Block user, and pastes that user's token once. The server validates the token against the configured Canvas tenant before storing it.

```http
PUT /api/admin/users/:userId/canvas
X-CSRF-Token: <session token>
Content-Type: application/json

{"accessToken":"<personal access token>"}
```

The response contains only safe metadata:

```json
{"connected":true,"name":"Jamie Student","canvasUserId":"12345","lastSync":null}
```

Students see read-only connection status and may run their existing manual sync. They never see credential controls. Rotation repeats the `PUT`; administrator disconnect uses `DELETE /api/admin/users/:userId/canvas`; forced sync uses `POST /api/admin/users/:userId/canvas/sync`.

## Shape

Keep a deep Canvas module with this public surface:

```js
connectCanvasToken(db, env, {actorId, userId, accessToken}, {fetcher})
syncCanvas(db, env, userId, {fetcher, now})
disconnectCanvasToken(db, env, {actorId, userId})
canvasConnectionView(db, env, userId)
adminCanvasConnections(db, env)
```

`connectCanvasToken` validates length, calls `GET /api/v1/users/self/profile`, requires the returned primary email to match the target Next Block user's normalized email, seals `{kind: 'pat', accessToken}` with the existing encryption key and AAD `canvas:<userId>`, upserts the connection, records an audit entry, and queues the first sync. It never returns or logs the token. No administrator override is allowed when identity matching fails.

Reuse `canvas_connections`:

```text
user_id PK/FK, origin, canvas_user_id, canvas_name,
credentials, connected_at, last_sync, sync_error, revoked_at
```

Add a unique index on `(origin, canvas_user_id)` so one Canvas identity cannot be assigned to two local users. Store the administrator actor in the existing audit log rather than adding a pass-through ownership column. `canvas_oauth_states` becomes obsolete and should be removed by a versioned migration after rollout. `CANVAS_ORIGIN` remains one exact HTTPS origin; `CANVAS_CLIENT_ID` and `CANVAS_CLIENT_SECRET` disappear. A fixed origin prevents the admin form from becoming an SSRF or token-exfiltration primitive.

The existing sync pipeline remains intact. It decrypts the PAT, sends `Authorization: Bearer`, follows only same-origin Canvas pagination links, imports courses and assignments through `replaceAcademicSnapshot`, and updates sync status. There is no refresh flow. A 401 marks the connection as needing replacement without deleting the last good academic snapshot.

The existing `course_preferences` contract also remains intact. Hidden courses stay local but are omitted from planner, classes, and generated calendars. Removed courses and their assignments are deleted locally, while the `removed` tombstone suppresses future Canvas imports until restore. Neither action writes to Canvas.

## Files affected during implementation

- `server/canvas.mjs`: replace OAuth state, exchange, refresh, and remote revoke logic with PAT validation and storage.
- `server/app.mjs`: remove `/auth/canvas*`; add admin-only connect, rotate, disconnect, and force-sync routes; preserve same-origin CSRF checks.
- `server/db.mjs`: add the unique Canvas identity index and a versioned migration; retire `canvas_oauth_states` later.
- `server/config.mjs`: require only `CANVAS_ORIGIN` for Canvas readiness; keep the global encryption-key requirement.
- `server/index.mjs`: keep background sync selection unchanged.
- `public/app.js`: replace student OAuth controls with status text; add the admin connection form and never repopulate its token field.
- `tests/canvas.test.mjs`, `tests/api.test.mjs`, `tests/config.test.mjs`: replace OAuth cases with PAT provisioning cases.

## Security and failure constraints

- Only an existing Next Block administrator may create, rotate, or remove a connection. Every mutation requires the current session's CSRF token and writes an audit event containing user IDs, never credentials.
- The token is accepted only in a JSON request body, held briefly in memory, encrypted at rest, and redacted from errors. It must not appear in URLs, response bodies, analytics, or logs.
- A PAT carries the token owner's full Canvas permissions and cannot be narrowed to Next Block's read scopes. The administrator must not use one shared token for several students.
- Local disconnect clears the encrypted credential and Canvas-sourced local data, but cannot promise remote revocation. The UI must tell the administrator to revoke the token in Canvas.
- Failed validation, pagination, or per-course fetching must leave the previous complete snapshot untouched. Bounds, timeouts, opaque `Link` handling, and `application/json+canvas-string-ids` remain mandatory.

## Tests

Prove admin authorization and CSRF enforcement; ordinary-user rejection; identity mismatch rejection; fixed-origin requests; encrypted storage and response/log redaction; rotation invalidating the old local secret; 401 status behavior; large string IDs and opaque pagination; snapshot atomicity; provider-scoped disconnect; and hidden, removed, restored course behavior across later syncs.

## Tradeoffs and recommendation

- We accept a smaller setup surface and no Canvas developer key in exchange for manual secret handling, no refresh tokens, broader privileges, and weak scalability.
- We accept strict email matching in exchange for preventing an administrator from silently attaching the wrong Canvas identity.
- We accept local-only disconnect in exchange for not claiming revocation semantics Canvas does not provide for this flow.

Compared with the OAuth candidate, this is less code but exposes more operational and security complexity to administrators. Recommend it only for an approved, institution-managed pilot. OAuth is the production choice unless Canvas explicitly authorizes this PAT workflow.
