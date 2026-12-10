# WickCentral API

WickCentral exposes a versioned API at `/api/v1`. Apps should use OAuth 2.0 authorization code with PKCE. Personal tokens remain available for your own scripts and shortcuts in **Settings → Developer API**. A personal token appears once.

## OAuth 2.0 for apps

Register a public client in **Settings → Developer API → Register an app**. Enter its name and one to five redirect URIs. WickCentral returns a client ID. There is no client secret. The first-party native app uses the built-in client ID `wickcentral-native`.

Supported redirects are HTTPS, a reverse-domain private scheme such as `com.example.planner:/oauth2redirect`, and loopback `http://127.0.0.1/oauth2redirect`. For loopback, register the URI without a port; the app can choose an available port for each attempt. Redirects must have a path and cannot have a query or fragment. WickCentral checks exact registration, except for the loopback port.

1. Generate a fresh random PKCE verifier of 43 to 128 URL-safe characters, `code_challenge = BASE64URL(SHA256(verifier))` without padding, and a separate random state of at least 16 characters.
2. Open `/oauth/authorize?response_type=code&client_id=CLIENT_ID&redirect_uri=ENCODED_REDIRECT&scope=api&code_challenge=CHALLENGE&code_challenge_method=S256&state=STATE` in the system browser. The user signs in and approves the request. The redirect returns a single-use code and the state. Verify state.
3. POST a form to `/oauth/token` with `grant_type=authorization_code`, `client_id`, the exact `redirect_uri` used above, `code`, and `code_verifier`.
4. Send the returned access token as `Authorization: Bearer ...` to `/api/v1`. It lasts 15 minutes. Refresh with a form POST to `/oauth/token` containing `grant_type=refresh_token`, `client_id`, and the current `refresh_token`. Save the replacement refresh token securely. Each use rotates it; replay revokes the connection. A refresh token expires after 30 days without use.
5. On disconnect, POST `client_id` and `token` to `/oauth/revoke`. Revoking an app registration in Settings also revokes its active grants.

The supported endpoints and PKCE method are published at `/.well-known/oauth-authorization-server`. WickCentral serves a [browser guide](https://wc.smke.gg/oauth-guide.html). OAuth scope `api` grants the user's `/api/v1` access, including personal writes. It does not grant operator administration or expose third-party credentials. Use the system browser for sign in and secure device storage for refresh tokens. [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html) covers native app browser redirects; [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html) covers PKCE and refresh rotation.

```sh
curl https://wc.smke.gg/api/v1/me \
  -H "Authorization: Bearer wc_pat_YOUR_TOKEN"
```

Every JSON collection uses this shape:

```json
{
  "data": [],
  "meta": { "count": 0, "limit": 100, "offset": 0 }
}
```

Use `limit` from 1 to 500 and `offset` from 0 to 10000. API responses are not cached. Browser clients may call the API through CORS without cookies.

## Resources

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1` | Discover API resources |
| `GET` | `/api/v1/me` | Read the token owner's profile |
| `GET` | `/api/v1/schedule?start=YYYY-MM-DD&days=7` | Read 1 to 90 schedule days |
| `GET` | `/api/v1/courses` | List visible and hidden courses, block mappings, and removed courses |
| `PATCH` | `/api/v1/courses/{id}` | Set `block` or `disposition` |
| `GET` | `/api/v1/courses/{id}/classmates` | Read eligible, opted-in classmates |
| `GET`, `POST` | `/api/v1/courses/{id}/chat` | Read or send messages in an approved class chat; current verified membership is required |
| `GET` | `/api/v1/clubs` | Discover published clubs and your membership status |
| `GET` | `/api/v1/clubs/{id}` | Read club details |
| `POST`, `DELETE` | `/api/v1/clubs/{id}/membership` | Join, request to join, cancel a request, or leave |
| `GET` | `/api/v1/clubs/{id}/members` | Read a club roster as a leader |
| `PATCH` | `/api/v1/clubs/{id}/members/{userId}` | Manage a club member as a leader |
| `GET` | `/api/v1/assignments` | List assignments |
| `GET`, `POST` | `/api/v1/tasks` | List or create personal tasks |
| `GET`, `PATCH`, `DELETE` | `/api/v1/tasks/{id}` | Read, update, or delete one task |
| `GET` | `/api/v1/lunch?start=YYYY-MM-DD&days=7` | Read North and South Campus menus |
| `GET` | `/api/v1/announcements?date=YYYY-MM-DD` | Read notices, optionally active on one date |
| `GET`, `PATCH` | `/api/v1/notifications` | Read or update notification categories |
| `GET`, `PATCH` | `/api/v1/settings` | Read or update profile and schedule settings |
| `GET` | `/api/v1/calendar.ics` | Download an authenticated calendar snapshot |

Assignment filters are `status=upcoming|completed|all`, `courseId`, `dueFrom`, and `dueThrough`. Due dates are inclusive Eastern calendar dates. Lunch accepts `school=north|south`, `start`, `days` (1–90), and `end` (with `start` for up to 367 days, or alone with `days` to read backward from that date). Past menus are retained on the server as they are synced.

Create a task:

```sh
curl https://wc.smke.gg/api/v1/tasks \
  -H "Authorization: Bearer wc_pat_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"title":"Finish lab","due_date":"2026-09-20","notes":"Bring the notebook","notify":true}'
```

The machine-readable OpenAPI 3.1 document is available at [https://wc.smke.gg/api/v1/openapi.json](https://wc.smke.gg/api/v1/openapi.json).

Tasks accept optional `notes` of up to 2,000 characters and a boolean `notify`, which defaults to false. Notifications require a due date and a registered push device. An incomplete task is eligible for one push per device starting at 8 a.m. Eastern on its due date. PATCH leaves omitted fields as saved. Clearing a due date also clears its notification.

## Security

Bearer tokens grant access to the owner's WickCentral data and personal write actions. Store them as passwords and never put them in URLs. WickCentral stores only SHA-256 hashes of personal, OAuth access, and OAuth refresh tokens. Revoke unused personal tokens and app connections in Settings. These tokens do not expose Google, Canvas, mailbox, push-subscription, or server credentials. They cannot call operator administration routes.
