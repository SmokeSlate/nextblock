# Next Block Canvas authentication and sync

For registration and callback details see [Canvas setup](CANVAS_SETUP.md). A Next Block API token grants access to Next Block resources and cannot be used to authenticate to Canvas.

Canvas uses the OAuth authorization code flow against the configured school origin. `server/provider-auth.mjs` owns the callback, browser-bound state, and account lookup. Next Block identifies Canvas users by origin and stable Canvas user ID. Users link Canvas to an existing account from an authenticated session. Canvas profile email determines school-domain eligibility for new accounts. Google verifies the school identity for email-based administrator access.

`server/canvas.mjs` exchanges authorization codes and refresh tokens, fetches the token owner's profile, and imports Canvas courses, assignments, and submission state. It encrypts access and refresh tokens with associated data tied to the Next Block user. The server refreshes credentials before expiration and checks the connection revision to keep an in-progress sync from overwriting a replacement or disconnection. The academic store replaces only that user's Canvas records.

The OAuth client requests the profile, courses, and assignments read scopes. API requests reject redirects and cross-origin pagination. The server uses the configured school origin for authorization, token exchange, and token refresh.

Previously saved personal tokens use the same encrypted storage and sync. Signed-in callers can use `POST /api/canvas/sync` to refresh coursework or `DELETE /api/canvas` to stop sync and erase the stored credentials. The latter preserves the user's Canvas sign-in. Removing a course creates a local record that stops subsequent imports from restoring it.
