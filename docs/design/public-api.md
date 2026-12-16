# Next Block API design

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Caller usage

1. A signed-in student creates a named API token in Settings.
2. Next Block shows the token once and stores only its SHA-256 hash.
3. A client sends `Authorization: Bearer wc_pat_...` to `/api/v1/*`.
4. Reads return only that student's data. Writes use the same validation and ownership rules as the web app.
5. The student can revoke each token from Settings. Account deletion removes every token through the database foreign key.

## Chosen shape

`server/public-api.mjs` owns token issuance, bearer authentication, API resource projection, and versioned routing. `server/app.mjs` keeps browser sessions and hands authenticated API calls to that module. This keeps bearer authentication out of the browser route tree and avoids copying it into every endpoint.

The API exposes profile, schedule, courses, assignments, personal tasks, lunch menus, notices, notification preferences, settings, classmates, and calendar export. It does not expose Google, Canvas, push-subscription, mailbox, or administrative credentials.

## Alternatives considered

One option was to make every existing `/api/*` route accept either cookies or bearer tokens. That is compact, but it mixes CSRF rules with bearer authentication and makes later versioning painful.

Another option was a second server with its own data layer. That isolates transport concerns but duplicates ownership, validation, and schedule rules. The selected module keeps one process and one database while preserving a clear authentication boundary.

## Contracts

```text
issueApiToken(db, userId, input) -> { token, record }
listApiTokens(db, userId) -> TokenRecord[]
revokeApiToken(db, userId, tokenId) -> { revoked }
authenticateApiToken(db, authorization) -> { user, tokenId }
apiV1Route(context) -> handled HTTP response
openApiSpec(origin) -> OpenAPI 3.1 document
```

All collection endpoints return `{ data, meta }`. Dates use `YYYY-MM-DD`; instants use ISO 8601. The default list limit is 100 and the maximum is 500. API tokens expire after one year unless the creator chooses a shorter or longer lifetime, up to ten years.
