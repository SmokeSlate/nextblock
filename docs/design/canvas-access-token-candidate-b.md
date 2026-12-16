# Canvas access-token candidate B

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Caller experience

This candidate is for a private, single-student deployment or a live API trial before Canvas OAuth approval. The operator and the Canvas token owner are the same person.

The operator creates a manual Canvas access token, stores it as a server secret, and binds it to one exact Next Block school email. That student continues to sign in through Apps Script. They do not paste a Canvas token into the browser.

After sign-in, Settings shows one of these states:

- `Canvas is ready for your account`, with Sync and Disable controls.
- `Canvas needs attention`, when the token is invalid or belongs to a different pinned Canvas account.
- No Canvas controls for every other Next Block user.

The first sync reads `/api/v1/users/self/profile`, pins that Canvas user ID to the signed-in Next Block account, then imports active student courses and assignments. Later syncs refuse a token whose Canvas user ID differs from the pinned ID.

Course controls keep their current local meaning:

- Hide keeps the course and assignments in SQLite but omits them from normal views and generated calendars.
- Remove deletes the local course and assignments. A small tombstone prevents provider sync from bringing the course back.
- Restore removes the tombstone and permits the next Canvas or Classroom sync to import the course.

None of these actions call a Canvas course mutation or unenroll the student.

## Decision

Use one deployment-held manual token for one named Next Block account. Do not collect a token from each student, and do not share one administrator token across students.

Canvas says applications used by multiple users must use OAuth and that asking another user to generate and enter a manual token violates its API policy. It describes manual tokens as a testing option. See [Canvas OAuth2, Manual Token Generation](https://canvas.instructure.com/doc/api/file.oauth.html#manual-token-generation).

That makes this candidate intentionally narrow. It removes the need for a Canvas developer key during a private deployment or integration trial, but it is not the production multi-user replacement for the OAuth design.

## Configuration and boundaries

Production-like deployment configuration:

```dotenv
CANVAS_ORIGIN=https://school.instructure.com
CANVAS_TOKEN_MODE=single-owner
CANVAS_TOKEN_OWNER_EMAIL=student@north.example
CANVAS_ACCESS_TOKEN_FILE=/run/secrets/wickcentral_canvas_token
```

`CANVAS_ACCESS_TOKEN` may exist for local development, but the Docker deployment should prefer a mounted secret file. The token is password-equivalent. It must not appear in Compose command arguments, logs, URLs, browser data, account exports, or SQLite.

The server accepts one exact HTTPS Canvas origin with no path, query, credentials, or wildcard. API redirects fail. Every Canvas pagination link must remain on that origin and under `/api/v1/`.

The Apps Script identity remains authoritative for Next Block login. `CANVAS_TOKEN_OWNER_EMAIL` must exactly match the normalized email on the current Next Block user. Canvas profile data cannot create an account, switch accounts, or grant administrator access.

The server must never use this token with Canvas masquerading endpoints or an administrator's broad account APIs. A deployment token represents one Canvas user. Reusing an admin token to fetch different students would collapse every user's privacy boundary into one credential and make one leak school-wide.

## Domain shape

These are JSDoc domain types. Canvas response objects remain private to the Canvas adapter.

```ts
type CanvasAccess =
  | { kind: 'unconfigured' }
  | { kind: 'not-owner' }
  | { kind: 'available'; ownerEmail: string }
  | {
      kind: 'connected';
      ownerEmail: string;
      canvasUserId: string;
      canvasName: string;
      lastSync: number | null;
      error: string | null;
    }
  | {
      kind: 'disabled';
      ownerEmail: string;
      canvasUserId: string | null;
    };

type CanvasToken = Branded<string, 'CanvasToken'>;

type AcademicSnapshot = {
  courses: AcademicCourse[];
  assignments: AcademicAssignment[];
  warnings: string[];
};

type CourseDisposition = 'visible' | 'hidden' | 'removed';
```

The important invariant is simple: only `connected` access can produce a Canvas token for a sync. Callers never receive the token.

## Interfaces

```js
// server/canvas-token.mjs
export function canvasAccessView(db, env, user): CanvasAccess;
export async function initializeCanvasToken(db, env, userId, deps): Promise<SyncReport>;
export async function syncCanvasWithToken(db, env, userId, deps): Promise<SyncReport>;
export function setCanvasTokenEnabled(db, env, userId, enabled): CanvasAccess;

// Private to server/canvas-token.mjs
function resolveOwnerToken(env, user): CanvasToken;
function verifyPinnedCanvasIdentity(db, userId, profile): void;
function fetchCanvasSnapshot(origin, token, fetcher): Promise<AcademicSnapshot>;

// Existing shared storage boundary
export function replaceAcademicSnapshot(db, userId, 'canvas', snapshot, options): SyncReport;
export function setCourseDisposition(db, userId, courseId, disposition, options): Result;
```

`syncCanvasWithToken` owns authorization, profile pinning, exact-origin requests, pagination, response parsing, mapping, and storage. The HTTP routes should not coordinate those steps.

## Data

Replace OAuth credential rows with metadata only:

```sql
CREATE TABLE canvas_token_bindings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  canvas_user_id TEXT,
  canvas_name TEXT,
  token_fingerprint TEXT,
  disabled_at INTEGER,
  connected_at INTEGER NOT NULL,
  last_sync INTEGER,
  sync_error TEXT
);
```

`token_fingerprint` is an HMAC made with `TOKEN_ENCRYPTION_KEY`. It detects operator token rotation without exposing a reusable hash. The token itself stays in the process environment or secret file.

Keep the source-aware `courses`, `assignments`, and `course_preferences` tables already used by `academic-store.mjs`. Canvas course IDs remain installation-qualified. Removed-course tombstones retain only source, canonical course ID, last name, and update time. That retained identity is required to suppress later imports.

## Request and sync flow

1. `POST /api/integrations/canvas/enable` checks the local session and CSRF token. It returns 404 unless the user's email equals `CANVAS_TOKEN_OWNER_EMAIL`.
2. The server reads the token secret, calls `GET /api/v1/users/self/profile`, and pins the Canvas user ID. A prior binding with a different Canvas user ID fails closed.
3. The server fetches active student courses and assignments with `include[]=submission`. It sends the token only in the `Authorization: Bearer` header and requests Canvas string IDs.
4. The Canvas adapter validates and normalizes the complete response, then calls `replaceAcademicSnapshot` for source `canvas`. Removed tombstones suppress matching courses. Classroom rows remain untouched.
5. `POST /api/integrations/canvas/sync` repeats the same identity check before importing.
6. `DELETE /api/integrations/canvas` disables the binding and removes Canvas course data if the user chooses that option. It cannot revoke or erase the deployment secret. The operator must remove the secret and revoke the token in Canvas.

A 401 marks the binding as needing a new token. There is no refresh flow. A changed token with the same pinned Canvas user may resume after successful profile verification. A token for another Canvas user remains blocked until the operator explicitly deletes the old binding and reconfigures the owner.

The background worker may sync only the exact owner account. Other users never enter the Canvas work queue, even if they know Canvas course IDs.

## Files

- `server/canvas-token.mjs` replaces Canvas OAuth state, code exchange, and refresh with the single-owner token capability.
- `server/config.mjs` parses the all-or-nothing token mode and secret-file configuration.
- `server/app.mjs` removes Canvas OAuth routes and adds enable, sync, and disable routes.
- `server/academic-store.mjs` remains the provider-scoped import and hide/remove/restore boundary.
- `server/db.mjs` adds `canvas_token_bindings` and removes the need for `canvas_oauth_states` in this mode.
- `public/app.js` renders owner-only Canvas status and never renders a token input.
- `scripts/check.mjs` checks token mode, owner email, secret-file readability, and exact Canvas origin without printing the secret.

## Tests

- Only the configured Apps Script email can enable or sync Canvas.
- A second Next Block user receives no Canvas availability or metadata.
- The token never appears in SQLite, bootstrap, account export, logs, URLs, or thrown errors.
- A token for a different Canvas user fails after profile pinning and does not replace stored courses.
- Token rotation for the same Canvas user succeeds and changes only the HMAC fingerprint.
- A 401 records a reconnect error and preserves the last good snapshot.
- Cross-origin redirects and pagination links fail before the token is sent.
- Canvas sync cannot delete Classroom rows.
- Hidden and removed courses retain their local behavior across both provider syncs.
- A removed course's assignments stay deleted until restoration.
- Disable stops background sync. It does not claim to revoke the Canvas token.

## Risks and tradeoffs

- We avoid a Canvas administrator dependency, but accept a single-user limit and manual token rotation.
- Manual tokens may have broad, long-lived access. Secret-file handling and exact owner binding reduce exposure but do not make them equivalent to scoped OAuth tokens.
- Canvas throttles a token as one user. A shared token would also make one user's traffic consume another user's quota, which is another reason not to support multi-user sharing.
- The operator can read the Canvas token and the data Next Block imports. This matches the existing self-hosted trust model, but it needs to be explicit in setup and privacy text.
- This candidate must refuse multi-user token collection. If more than one student needs Canvas, candidate A's institution-issued OAuth developer key is the supported design.

## Alternative rejected

Per-user token entry looks safer because each token has one student's Canvas permissions. It still asks other users to manually generate and give their tokens to the application, which Canvas explicitly forbids for multi-user apps. It also adds password fields, token recovery, revocation instructions, and encrypted credential rows for every student. Candidate B keeps the only policy-compatible manual-token case: the operator uses their own token on their own private deployment.

## First implementation step

Build `canvasAccessView` and `resolveOwnerToken` with tests that prove every non-owner account receives no Canvas capability before changing the sync code.
