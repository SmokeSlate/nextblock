# Canvas setup

WickCentral uses Canvas's official REST API with a personal access token. Each signed-in student supplies their own token. The server fixes the Canvas site address, so students cannot redirect requests to another host.

## Server setup

Set the school's exact Canvas origin in `.env`:

```dotenv
CANVAS_ORIGIN=https://school.instructure.com
```

Restart WickCentral after changing it. `CANVAS_TOKEN_OWNER_EMAIL` is no longer required.

## Connect Canvas

1. Sign in to WickCentral with an accepted school account.
2. In Canvas, open **Account → Settings → Approved Integrations** and create an access token for WickCentral.
3. In WickCentral, open Settings or the guided setup.
4. Paste the token once and choose **Connect Canvas**.

WickCentral validates the token with `GET /api/v1/users/self/profile`, encrypts it with AES-256-GCM and user-bound associated data, and imports that student's active courses and assignments. The token never appears in a URL, API response, log, or account export.

The server syncs every connected Canvas account every 30 minutes, one account at a time. Temporary failures use increasing delays. An expired or rejected token pauses requests for that account until the student replaces it or starts a manual sync.

Disconnecting Canvas erases WickCentral's encrypted copy. It does not revoke the original token. Students should revoke unused tokens in Canvas too.

## Scope and policy boundary

WickCentral calls read endpoints for the token owner's profile, active courses, assignments, and submission state. Personal tokens can carry all permissions granted to their owner, so treat them like passwords. The deployment administrator should confirm that the school's Canvas policy permits personal tokens before enabling `CANVAS_ORIGIN`.

## Course removal

Hiding keeps a course in WickCentral but omits it from normal views and generated calendars. Removing deletes the local course and assignments and keeps a small tombstone so later syncs do not re-import it. Restoring removes that tombstone. None of these actions unenrolls the student in Canvas.
