# Next Block preview

`https://nb.smke.gg` routes through the Next Block Cloudflare Tunnel to `127.0.0.1:3005` on the primary host. Compose uses a separate project and SQLite volume. The current preview uses fictional accounts and schedules.

The server environment file is `/etc/next-block-preview/app.env`. Keep it readable only by the operator. Use `BETA_MODE=true` for the demo and leave live credentials out of that configuration.

Run from the preview source directory on the primary host.

```sh
docker compose -f compose.next-block-preview.yml up -d --build
curl --fail http://127.0.0.1:3005/healthz
curl --fail https://nb.smke.gg/healthz
```

## School sign-in

The Google OAuth web client needs `https://nb.smke.gg/auth/google/callback`. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in the server environment file.

The Canvas developer key needs `https://nb.smke.gg/auth/canvas/callback`. Configure `CANVAS_ORIGIN`, `CANVAS_OAUTH_CLIENT_ID`, and `CANVAS_OAUTH_CLIENT_SECRET`. The required Canvas scopes are in [Canvas setup](CANVAS_SETUP.md).

For live testing, use `BETA_MODE=false`, a fresh `DATABASE_PATH` within `/data`, and a separately generated 32-byte base64 `TOKEN_ENCRYPTION_KEY`. Configure the approved school domains before enabling access, then recreate the preview container. Use preview-specific provider registrations and a test account from the school. Add a preview-specific Apps Script deployment only if Classroom or Calendar sync is needed for the test.
