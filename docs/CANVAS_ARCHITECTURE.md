# Canvas personal access-token architecture

## Problem

WickCentral needs each student's Canvas courses and assignments without an institution-issued OAuth developer key. The server must isolate personal tokens, keep the Canvas origin under administrator control, and never return stored credentials to the browser.

## Usage

The operator sets one exact Canvas origin. Any signed-in WickCentral user can then submit their own token:

```http
POST /api/canvas
X-CSRF-Token: <session csrf>
Content-Type: application/json

{"accessToken":"<personal token>"}
```

The endpoint validates the Canvas profile, encrypts the credential for that WickCentral user, imports the first snapshot, and returns counts. The same user can call `POST /api/canvas/sync` or `DELETE /api/canvas`.

## Shape

`server/canvas.mjs` owns token validation, exact-origin enforcement, encrypted storage, Canvas pagination, response parsing, sync scheduling, and local disconnect. Its public functions are:

```js
connectCanvasAccessToken(db, env, userId, input, dependencies)
syncCanvas(db, env, userId, dependencies)
disconnectCanvas(db, env, userId)
canvasConnectionView(db, env, userId)
```

Credentials are sealed as `{kind: 'personal_access_token', accessToken}` with `canvas:<userId>` as authenticated associated data. The database uses `user_id` as the connection key, so one student's token cannot replace or decrypt another student's token.

The Canvas origin comes only from `CANVAS_ORIGIN`. Requests reject redirects and pagination outside that origin or outside `/api/v1/`. Non-admin bootstrap responses omit the origin. Canvas wire objects stay inside the adapter, while `server/academic-store.mjs` receives normalized snapshots and replaces only Canvas rows.

User routes require a valid session, exact request origin, and CSRF token. The old `/api/admin/canvas` paths remain as compatibility aliases and still sit behind the administrator guard.

## Tradeoffs

- Each student must create and rotate a personal token because there is no OAuth refresh flow.
- WickCentral stores multiple encrypted secrets so students can keep separate Canvas identities and permissions.
- Disconnect is local. Students must revoke the source token in Canvas when it should stop working everywhere.
- The operator enables one Canvas tenant for the deployment. Students cannot supply or override its URL.

## Risks

The operator must confirm that school policy permits students to create personal Canvas tokens. If the institution supplies an OAuth developer key later, OAuth should replace manual token entry while preserving the same per-user connection boundary.
