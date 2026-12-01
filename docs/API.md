# WickCentral API

WickCentral exposes a versioned API at `/api/v1`. Create a personal token in **Settings → Developer API**. The token appears once.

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
| `GET` | `/api/v1/assignments` | List assignments |
| `GET`, `POST` | `/api/v1/tasks` | List or create personal tasks |
| `GET`, `PATCH`, `DELETE` | `/api/v1/tasks/{id}` | Read, update, or delete one task |
| `GET` | `/api/v1/lunch?start=YYYY-MM-DD&days=7` | Read North and South Campus menus |
| `GET` | `/api/v1/announcements?date=YYYY-MM-DD` | Read notices, optionally active on one date |
| `GET`, `PATCH` | `/api/v1/notifications` | Read or update notification categories |
| `GET`, `PATCH` | `/api/v1/settings` | Read or update profile and schedule settings |
| `GET` | `/api/v1/calendar.ics` | Download an authenticated calendar snapshot |

Assignment filters are `status=upcoming|completed|all`, `courseId`, `dueFrom`, and `dueThrough`. Due dates are inclusive Eastern calendar dates. Lunch accepts `school=north|south`.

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

Tokens grant access to the owner's WickCentral data and personal write actions. Store them as passwords, never put them in URLs, and revoke unused tokens in Settings. WickCentral stores only each token's SHA-256 hash. Tokens do not expose Google, Canvas, mailbox, push-subscription, or server credentials. They cannot call operator administration routes.
