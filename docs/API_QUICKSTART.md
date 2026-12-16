# Next Block API quickstart

## Choose an access method

Use a personal access token for your own script. For an app used by other people, register an OAuth app and let each user approve specific permissions. Both options are in [Settings → App access](https://nextblock.fyi/#settings/access).

Use `https://nextblock.fyi/api/v1` as the base URL. Send the token in an `Authorization: Bearer` header. Never put credentials in a URL or a shared frontend bundle.

## Read the schedule

Create a personal token with `schedule:read` and save it securely. With the token in the `NEXT_BLOCK_TOKEN` environment variable, request seven days starting today.

```sh
curl --fail-with-body \
  -H "Authorization: Bearer $NEXT_BLOCK_TOKEN" \
  "https://nextblock.fyi/api/v1/schedule?days=7"
```

Add `start=YYYY-MM-DD` to choose the first day. The schedule accepts 1 to 90 days and uses the school timezone. Paginated lists such as tasks and courses accept `limit` and `offset`. Use `meta.count` to decide whether to request another page.

## Permissions and resources

A write permission includes reading that resource. Course names, block mappings, privacy exclusions and manual classes in settings also require the corresponding course permission. Course access does not automatically include classmates, chat or stream posts. Permissions never override membership checks or grant administrator access.

- **Profile and settings** `GET /me` uses `profile:read`. Use `settings:read` or `settings:write` for `/settings`.
- **Classes** `GET /courses` lists courses with names, blocks and visibility. Use `PATCH /courses/{id}` to change a mapping or visibility.
- **School day** Read `/schedule`, `/lunch` and `/announcements` with their respective read permissions. `/calendar.ics` returns a schedule snapshot.
- **Work** Read imported work at `/assignments`. Create and edit personal work with `/tasks`. Use `/notifications` for notification preferences.
- **Community** Classmates, chat, clubs and club rosters have separate permissions. School and club rules still apply.

See the [OpenAPI reference](https://nextblock.fyi/api/v1/openapi.json) for routes and required scopes, and [authorization metadata](https://nextblock.fyi/.well-known/oauth-authorization-server) for the supported scope list.

## Create and edit tasks

With `tasks:write`, send JSON to `POST /tasks`. Include the `Content-Type: application/json` header.

```json
{
  "title": "Bring the lab notebook",
  "due_date": "2027-01-12",
  "due_time": "08:10",
  "estimate_minutes": 10
}
```

Use the returned ID in `PATCH /tasks/{id}` or `DELETE /tasks/{id}`. Due times use 24-hour Eastern time and require a date. Send `null` to clear a due time or estimate.

## Classroom stream

`GET /stream` requires `stream:read`. The response includes posts in `data`, successfully read course feeds in `feeds` and a `canDismiss` flag. A missing feed can mean that the school script lacks permission or that its latest request failed.

To dismiss alerts, send `PATCH /stream` with `stream:write` and a JSON body such as `{"ids":["POST_ID"]}`. Use up to 500 IDs from the response. Posts stay in history. Campus notices use a separate permission and endpoint.

## Connect an OAuth app

Register an exact callback URI and request only the scopes your app needs. Open the authorization request in the system browser. Use authorization code with S256 PKCE and verify the returned state before exchanging the code.

Access tokens last 15 minutes. Refresh tokens rotate on use and expire after 30 days of inactivity. Serialize refresh requests and store each replacement securely. Reusing a spent refresh token revokes the grant.

Follow the [OAuth walkthrough](https://nextblock.fyi/oauth-guide.html) for request examples and revocation.

## Handle errors

Check the request fields on `400`. For `401`, refresh the OAuth token or reconnect. On `403`, check approved permissions and account eligibility. A `404` can indicate an item is no longer available. On `429`, slow down and retry later.
