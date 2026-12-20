# Deploy Next Block

The live site and API share `https://nextblock.fyi`. See [production routing and migration](docs/NEXT_BLOCK_BETA.md) before deploying. Use `APP_ORIGIN=https://nextblock.fyi` for the combined site or `NEXT_BLOCK_SITE=true` to test that layout on a separate local origin. The old beta and preview Compose files are historical. Their ports now serve the main site and redirects.

This deployment runs the Node server and SQLite in Docker. Qwen3-4B runs outside Docker through a native llama.cpp system service. Google Workspace and Canvas sign-in use server-registered OAuth clients. The school Apps Script separately handles Google Classroom and Calendar.

## 1. Prepare the host

Install Docker Engine with the Compose plugin, `curl`, and systemd on an x86-64 Linux host. The stack is CPU-compatible and does not require an NVIDIA GPU. Keep at least 4 GB free for llama.cpp and `Qwen3-4B-Q4_K_M.gguf`, plus room for Docker images, SQLite, and backups.

Generate the configuration:

```sh
npm ci --ignore-scripts --omit=dev
node scripts/setup.mjs
```

The setup script creates a new encryption key, Apps Script shared secret, and Web Push VAPID key pair. It refuses to overwrite an existing `.env`. Keep these values when upgrading. Losing the encryption key makes retained mail and automation secrets unreadable. Rotating the VAPID keys invalidates every device subscription.

Set these values in `.env`:

```dotenv
APP_ORIGIN=https://schedule.your-domain.example
GOOGLE_OAUTH_CLIENT_ID=your-google-web-client-id
GOOGLE_OAUTH_CLIENT_SECRET=your-google-web-client-secret
APPS_SCRIPT_WEB_APP_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
APPS_SCRIPT_SHARED_SECRET=keep-the-generated-value
ALLOWED_GOOGLE_DOMAINS=north.example,south.example
LUNCH_ICS_URL=
SOUTH_LUNCH_URL=
ADMIN_EMAILS=your-school-email@north.example
CLOUDFLARE_TUNNEL_TOKEN=your-named-tunnel-token
AUTOMATION_ENABLED=true
BACKGROUND_SYNC=true
VAPID_PUBLIC_KEY=generated-public-key
VAPID_PRIVATE_KEY=generated-private-key
VAPID_SUBJECT=https://schedule.your-domain.example/
LLAMA_CPP_URL=http://127.0.0.1:11435
LLAMA_CPP_MODEL=qwen3-4b-q4_k_m
DEMO_MODE=false
```

North and South are sample campus names. Replace the example domains with your own in the private `.env` file. Set `LUNCH_ICS_URL` to the North iCalendar feed and `SOUTH_LUNCH_URL` to the South weekly menu endpoint ending in `/menu-type/lunch`. The app appends `/YYYY/MM/DD/` for each Monday. Leave either URL blank to skip that feed.

Existing deployments should back up the database and map the old school keys in `lunch.school` to `north` and `south` before syncing. Update clients that filter menus by school.

Do not commit `.env` or paste its secrets into chat.

Existing deployments created before push notifications need one VAPID key pair. Run `npx web-push generate-vapid-keys`, add both keys and the public HTTPS site URL as `VAPID_SUBJECT`, then recreate the app container. Keep the private key secret and stable.

## 2. Set up sign-in and Classroom

Create a **Web application** OAuth client in Google Cloud. Register the `APP_ORIGIN` followed by `/auth/google/callback` as an authorized redirect URI, and put its client ID and secret in `.env`. Next Block requests `openid email profile` and requires a verified email and an approved Workspace domain. Publish the consent screen or add test users as needed. Each school may need to approve the OAuth client under its Workspace policy. See [Google's OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect).

For Canvas sign-in and coursework, register the `APP_ORIGIN` followed by `/auth/canvas/callback` and configure a scoped developer key. All native apps use these same server callbacks through the system browser. See [Canvas setup](docs/CANVAS_SETUP.md).

Apps Script provides Classroom and secondary calendar sync. Deploy it if you use either integration.

Follow [docs/APPS_SCRIPT_SETUP.md](docs/APPS_SCRIPT_SETUP.md). In short:

1. Create one operator-owned standalone Apps Script project.
2. copy in `google-apps-script/Code.gs` and `google-apps-script/appsscript.json`.
3. Set `WICKCENTRAL_URL` and `WICKCENTRAL_SHARED_SECRET` in Script Properties.
4. Deploy it as a web app that executes as the user accessing it and is limited to the school domain. A North-scoped deployment can sync Classroom only for its own users.
5. Put its `/exec` URL in `APPS_SCRIPT_WEB_APP_URL`.

Students must not receive edit access to the script or its properties. The bridge secret authenticates imported school identity and Classroom membership.

Ask the Workspace administrator to approve the manifest in [Apps Script setup](docs/APPS_SCRIPT_SETUP.md). It requests identity, read-only Classroom access, an app-created calendar, external requests and triggers. It does not request Gmail.

## 3. Create the Cloudflare tunnel

Create a remotely managed named tunnel on a domain you control. Configure its public hostname to use this service on mb-1:

```text
http://localhost:3010
```

For a separate connector host, set `WICKCENTRAL_BIND_HOST` to the private interface reachable by that host. Leave it unset for a local connector.

The mb-1 connector runs as a host service, while the app container uses host networking and binds only to loopback. Copy the tunnel token to `/etc/cloudflared/wickcentral.token` with mode `0600`; do not pass it to application code.

Do not forward router ports or publish port 11435. Create cache-bypass rules for `/auth/*`, `/oauth/*`, `/bridge/*`, `/api/*`, `/calendar/*`, and HTML. Exclude OAuth callback query strings and private calendar URLs from proxy logs.

## 4. Download the model and start

```sh
sudo sh scripts/install-llama-mb1.sh
docker compose -f compose.mb1.yml up -d --build
sudo cp ops/cloudflared-wickcentral.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cloudflared-wickcentral
```

The pinned service uses llama.cpp build `b10930`, the official Qwen `Qwen3-4B-Q4_K_M.gguf` file, six CPU threads, an 8,192-token context, temperature 0, one inference slot, and grammar-constrained JSON. It binds to `127.0.0.1:11435`, so only software on mb-1 can call it.

Check the services:

```sh
docker compose -f compose.mb1.yml ps
docker compose -f compose.mb1.yml logs --tail=80 app
systemctl status llama.cpp-wickcentral cloudflared-wickcentral
curl --fail http://127.0.0.1:3010/healthz
curl --fail http://127.0.0.1:11435/health
```

A healthy endpoint proves only that Node and SQLite answer. Test Apps Script pairing, Classroom posts, model inference, feeds, and the dedicated calendar separately.

## 5. Pair the first account

Open the public Next Block address and choose **Continue with Google**. Existing Apps Script users keep their Next Block data. In Settings, choose **Connect Google Classroom** if the bridge is disconnected. After authorization, the script:

- signs the pairing request;
- installs a one-minute trigger owned by that student;
- imports the first Classroom snapshot;
- returns the browser to Next Block.

Confirm the email and courses. Google accounts with an exact email in `ADMIN_EMAILS` receive calendar administration access. If Canvas is configured, connect it in Settings and verify that Canvas sign-in opens the same Next Block account. The legacy Apps Script sign-in remains available on deployments without Google OAuth.

## 6. Verify the school baseline

Before publishing calendars or enabling automatic changes, confirm:

- school-year start and end dates;
- rotation anchor and index;
- ordinary bell times and lunch variant;
- holidays and special days;
- course-to-block mappings;
- selected bus route names and published times.

The included baseline is not proof of the current school schedule. Leave publication blocked until the operator and student verify it.

## 7. Enable automation

In **Settings → Calendar sync**, choose the schedule and work you want in the calendar. Verify the school year and schedule before publishing.

After a change, check the next successful Classroom sync and verify the resulting events in the dedicated calendar. For permission errors, choose **Repair Google sync** in Connections.

The script creates `Next Block Automatic Schedule` as a secondary calendar. It refuses to modify the primary calendar. Private ICS feeds remain available for Apple Calendar and other clients.

## 8. Backups and upgrades

For a direct Node installation, run the backup from the checkout containing the production `.env` and `DATABASE_PATH`.

```sh
npm run backup -- ./backups/nextblock-YYYY-MM-DD.db
```

For mb-1 Docker installations, back up the database in the container volume. Choose a new filename each time.

```sh
mkdir -p ./backups
docker compose -f compose.mb1.yml exec app node scripts/backup.mjs /data/nextblock-YYYY-MM-DD.db
docker compose -f compose.mb1.yml cp app:/data/nextblock-YYYY-MM-DD.db ./backups/
```

Store the backup on encrypted media and keep the matching `TOKEN_ENCRYPTION_KEY` separately. A database snapshot contains academic records and retained encrypted mail.

Before an upgrade, back up the database and `.env`. Rebuild with the same Compose project and volume. Never regenerate the encryption key or Apps Script shared secret during a normal upgrade.

## 9. Disconnect or remove a student

Disconnecting inside Next Block rejects later bridge cycles, disables automation, revokes private feed links, and removes imported Classroom data. It cannot delete a trigger owned by a Google user.

The student or operator must also remove the `syncWickCentral` trigger in Apps Script. Revoke the script in the Google account if access should end completely.

## Acceptance checklist

Before relying on the app for transport or opening it to other students:

- restore a real database backup in a test environment;
- pair and sync a real approved school account;
- confirm the script runs under the accessing student, not the operator;
- verify that student's one-minute trigger;
- compare imported courses and assignments with Classroom;
- open a Classroom announcement and a material, dismiss an alert and verify the original still appears in the stream;
- apply and undo one reviewed schedule change;
- confirm the secondary calendar updates and the primary calendar does not;
- revoke a private feed link and confirm it stops working;
- disconnect a student and remove the Apps Script trigger;
- verify that the database, secrets, bridge endpoints, and llama.cpp are not publicly exposed.
