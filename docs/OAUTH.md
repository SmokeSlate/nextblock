# OAuth 2.0 for apps

Register your app in [Settings → App access](https://nextblock.fyi/#settings/access), then use authorization code with S256 PKCE. Public apps get a client ID and no client secret.

## 1. Register a redirect URI

Use an HTTPS callback, a reverse-domain app scheme such as `com.example.planner:/oauth2redirect`, or `http://127.0.0.1/oauth2redirect` for a desktop loopback listener. Desktop apps may supply any free port when authorizing.

## 2. Open the browser

Generate a fresh random `code_verifier` of 43 to 128 URL-safe characters. Set `code_challenge` to base64url(SHA-256(verifier)), without padding. Generate a separate random `state` for each attempt.

Choose permissions when registering the app. Pass a space-separated subset in `scope`. For example, use `schedule:read tasks:write` to view a schedule and manage tasks. Write permissions include reading the same resource. Check [OAuth metadata](https://nextblock.fyi/.well-known/oauth-authorization-server) for the current list. Legacy `api` grants cover the full personal API.

```http
GET /oauth/authorize?response_type=code&client_id=YOUR_CLIENT_ID&redirect_uri=YOUR_REGISTERED_URI&scope=schedule%3Aread&code_challenge=YOUR_CHALLENGE&code_challenge_method=S256&state=YOUR_RANDOM_STATE
```

Use the system browser or a platform browser authentication session. Next Block asks the signed in user to allow access, then redirects to your URI with `code` and `state`. Verify state before exchanging the code.

## 3. Exchange the code

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&client_id=YOUR_CLIENT_ID&redirect_uri=THE_EXACT_URI_USED_ABOVE&code=THE_CODE&code_verifier=YOUR_VERIFIER
```

The response contains `access_token`, `refresh_token`, `token_type`, `expires_in`, and `scope`. Use `Authorization: Bearer ACCESS_TOKEN` on [the versioned API](https://nextblock.fyi/api/v1/openapi.json). Access tokens expire after 15 minutes.

## 4. Keep the session

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&client_id=YOUR_CLIENT_ID&refresh_token=CURRENT_REFRESH_TOKEN
```

Each refresh returns a new access token and refresh token. Save the replacement refresh token in secure device storage before using the new access token. Reusing an old refresh token revokes that app connection. Refresh tokens expire after 30 days without use.

To disconnect, send the current refresh token to `POST /oauth/revoke` with `client_id` and `token`. Never put tokens in URLs or logs. The [metadata document](https://nextblock.fyi/.well-known/oauth-authorization-server) lists the endpoints.
