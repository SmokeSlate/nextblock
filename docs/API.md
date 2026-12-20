# Next Block API

Next Block exposes a versioned API at `/api/v1`. Apps should use OAuth 2.0 authorization code with PKCE. Personal tokens remain available for your own scripts and shortcuts in **Settings → App access**. A personal token appears once.

## OAuth 2.0 for apps

Register a public client in **Settings → App access → Register an app**. Enter its name and one to five redirect URIs. Next Block returns a client ID. There is no client secret. Register your own app even if you also use the official client.

Supported redirects are HTTPS, a reverse-domain private scheme such as `com.example.planner:/oauth2redirect`, and loopback `http://127.0.0.1/oauth2redirect`. For loopback, register the URI without a port; the app can choose an available port for each attempt. Redirects must have a path and cannot have a query or fragment. Next Block checks exact registration, except for the loopback port.

1. Generate a fresh random PKCE verifier of 43 to 128 URL-safe characters, `code_challenge = BASE64URL(SHA256(verifier))` without padding, and a separate random state of at least 16 characters.
2. Open `/oauth/authorize?response_type=code&client_id=CLIENT_ID&redirect_uri=ENCODED_REDIRECT&scope=schedule%3Aread&code_challenge=CHALLENGE&code_challenge_method=S256&state=STATE` in the system browser. The user signs in and approves the request. The redirect returns a single-use code and the state. Verify state.
3. POST a form to `/oauth/token` with `grant_type=authorization_code`, `client_id`, the exact `redirect_uri` used above, `code`, and `code_verifier`.
4. Send the returned access token as `Authorization: Bearer ...` to `/api/v1`. It lasts 15 minutes. Refresh with a form POST to `/oauth/token` containing `grant_type=refresh_token`, `client_id`, and the current `refresh_token`. Save the replacement refresh token securely. Each use rotates it; replay revokes the connection. A refresh token expires after 30 days without use.
5. On disconnect, POST `client_id` and `token` to `/oauth/revoke`. Revoking an app registration in Settings also revokes its active grants.

The supported endpoints and PKCE method are published at `/.well-known/oauth-authorization-server`. See the [OAuth walkthrough](OAUTH.md). The legacy `api` permission grants full access to the personal API, including writes. It does not grant operator administration or expose third-party credentials. Use the system browser for sign in and secure device storage for refresh tokens. [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html) covers native app browser redirects; [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html) covers PKCE and refresh rotation.

```sh
curl https://nextblock.fyi/api/v1/me \
  -H "Authorization: Bearer wc_pat_YOUR_TOKEN"
```

Paginated collections such as courses and tasks return this shape. The Classroom stream returns `data`, `feeds` and `canDismiss` with no pagination.

```json
{
  "data": [],
  "meta": { "count": 0, "limit": 100, "offset": 0 }
}
```

Use `limit` from 1 to 500 and `offset` from 0 to 10000. API responses are not cached. Browser clients may call the API through CORS without cookies.

## Permissions and account settings

In Settings, open App access and choose permissions for each token or OAuth app. OAuth clients can request a space-separated subset of their registration. For example, `scope=schedule%3Aread%20tasks%3Awrite` lets a planner read the calendar and manage personal tasks. Approval shows the requested permissions. Token exchange and refresh keep those permissions. Disconnect an app or revoke a token to stop access.

The metadata field `scopes_supported` lists available permissions. Each operation in [OpenAPI](https://nextblock.fyi/api/v1/openapi.json) names its required scope. A write permission includes reads for that resource. Missing access returns HTTP 403.

Use `settings:read` for `GET /api/v1/settings` and `settings:write` for `PATCH /api/v1/settings`. Send the fields you want to change as JSON. For example, `{"displayName":"Alex","grade":"10","lunchVariant":"variant1"}` changes a name, grade and lunch period. Grades are strings from 9 to 12. Use `variant1` for later lunch, `variant2` for earlier lunch, or an empty string for the school default. Device appearance and Keychain credentials remain local.

In `PATCH /api/v1/settings`, send only changed entries in `rooms`, `blockNames` and `courseBlocks`. Omitted keys keep their current values. An empty string clears an override or unlinks a course.

To change lunch for one day, send `{"lunchOrderEdit":{"date":"2026-09-09","order":"eat_then_meet"}}` to `PATCH /api/v1/settings` with `settings:write`. Set `order` to `meet_then_eat` for the reverse order or `null` to restore the default for that date. The response includes the updated `lunchOrderDays` map. Sending that map replaces all dates, so use only one of these fields per request.

Use `manualClassEdits` in the settings PATCH to change individual manual classes by ID. Send an array of objects containing `id` and the changed fields. Include `create: true` with a new ID and name to add a class or `remove: true` to delete it. Editing a deleted class returns 409. The older `manualClasses` field replaces the entire list. Send only one of these fields per request. Both require `settings:write` and `courses:write`.

Course fields in settings require both permissions. To read `courseNames`, `courseBlocks` and `manualClasses`, request `settings:read` and `courses:read`. Changes to those fields require `settings:write` and `courses:write`. A settings-only response omits them.

To rename an imported class, update its entry in `courseNames`. A class without a provider goes in `manualClasses` with a unique `id` of `manual:` followed by a lowercase UUID, a `name` and optional `block` and `room`. Submit up to 100 manual classes. Read settings first and preserve other entries when sending an updated list or name map. Manual classes also appear under `GET /courses` with `source` set to `manual`.

Personal scripts and OAuth apps use bearer credentials. Creating tokens, registering apps and revoking connections require the signed-in account settings session and CSRF protection. Existing full-access tokens and registrations retain `api` for compatibility.

## Resources

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1` | Discover API resources |
| `GET` | `/api/v1/me` | Read the token owner's profile |
| `GET` | `/api/v1/schedule?start=YYYY-MM-DD&days=7` | Read 1 to 90 schedule days |
| `GET` | `/api/v1/courses` | List visible and hidden courses, block mappings, and removed courses |
| `PATCH` | `/api/v1/courses/{id}` | Set `block` or `disposition` |
| `GET` | `/api/v1/assignments` | List assignments |
| `PATCH` | `/api/v1/assignments/{courseId}/{assignmentId}/estimate` | Set or clear the signed-in user's time estimate |
| `GET`, `POST` | `/api/v1/tasks` | List or create personal tasks |
| `GET`, `PATCH`, `DELETE` | `/api/v1/tasks/{id}` | Read, update, or delete one task |
| `GET` | `/api/v1/lunch?start=YYYY-MM-DD&days=7` | Read North and South Campus menus |
| `GET` | `/api/v1/announcements?date=YYYY-MM-DD` | Read notices, optionally active on one date |
| `GET` | `/api/v1/stream` | Read your visible Classroom posts with `stream:read`. Each post includes its ID, course ID, kind, title, body, posting time, original link and dismissal state. |
| `PATCH` | `/api/v1/stream` | Dismiss up to 500 alerts with `stream:write`. Send `{"ids":["POST_ID"]}`. Dismissal keeps the post in the stream and leaves Classroom unchanged. |
| `GET`, `PATCH` | `/api/v1/notifications` | Read or update notification categories |
| `GET`, `PATCH` | `/api/v1/settings` | Read or update profile and schedule settings |
| `GET` | `/api/v1/calendar.ics` | Download an authenticated calendar snapshot |

Assignment filters are `status=upcoming|completed|all`, `courseId`, `dueFrom`, and `dueThrough`. Due dates are inclusive Eastern calendar dates. Lunch accepts `school=north|south`, `start`, `days` (1–90), and `end` (with `start` for up to 367 days, or alone with `days` to read backward from that date). Past menus are retained on the server as they are synced.

Create a task:

```sh
curl https://nextblock.fyi/api/v1/tasks \
  -H "Authorization: Bearer wc_pat_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"title":"Finish lab","due_date":"2026-09-20","due_time":"14:30","notes":"Bring the notebook","notify":true}'
```

The machine-readable OpenAPI 3.1 document is available at [https://nextblock.fyi/api/v1/openapi.json](https://nextblock.fyi/api/v1/openapi.json).

For an offline create, generate a UUID v4 once and send it as `client_id` in the POST body. Reuse that value if the response is lost. The server returns the existing task for the same account without overwriting later changes. Use the returned `id` in PATCH or DELETE requests. An ID that was deleted or belongs to another account returns HTTP 409. Omitting `client_id` lets the server generate a new ID for each request.

For a timed deadline, send `due_date` as YYYY-MM-DD and `due_time` as 24-hour HH:MM in Eastern time. Send `due_time: null` to keep the date and remove the time. Clearing the date also clears the time. For a one-time import, include `if_time_unset_on` with the expected date in a PATCH request. The API returns 409 if the date changed or the task already has a due time. Older servers omit `due_time` from responses.

Personal tasks and imported assignments return `estimate_minutes`. Send a whole number from 1 to 1440 to set it or `null` to remove it. Use the task POST or PATCH endpoint for personal tasks and the assignment estimate endpoint for imported work. Estimates stay private to the account and do not change the assignment in Canvas or Classroom.

Tasks accept optional `notes` of up to 2,000 characters and a boolean `notify`, which defaults to false. Personal reminders use Web Push. They require a due date and a browser registered under **Settings → App & notifications**. Native device alerts do not deliver these reminders. An incomplete task is eligible for one push per device starting at 8 a.m. Eastern on its due date. PATCH leaves omitted fields as saved. Clearing a due date also clears its notification.

## Security

Bearer tokens grant access to the owner's Next Block data and personal write actions. Store them as passwords and never put them in URLs. Next Block stores only SHA-256 hashes of personal, OAuth access, and OAuth refresh tokens. Revoke unused personal tokens and app connections in Settings. These tokens do not expose Google, Canvas, mailbox, push-subscription, or server credentials. They cannot call operator administration routes.

## Study plans

`GET /api/v1/study` returns classes and upcoming assessments with scheduled sessions, subtasks and matched materials. Requires courses, assignments and stream read permissions plus task write access. Dates follow the school time zone.

Send JSON to `POST /api/v1/study` with an `action`. Use `add` with `course` (class ID), `title`, `kind` (Test or Quiz) and `date` (YYYY-MM-DD). All other actions need the assessment ID in `id`. Use `step` with a title, `check` with a step ID in `step` and the string "true" or "false" in `done`, `date` to supply a missing date, `match` to run local AI search, or `remove` to dismiss the plan. Removing a plan leaves the original assignment intact.
