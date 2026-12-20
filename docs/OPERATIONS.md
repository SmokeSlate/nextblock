# Operations

## Requirements

Use Node 22.16 or newer for direct execution, or Docker with Compose. For direct use, run `npm ci --ignore-scripts --omit=dev` first. The Docker setup script installs these dependencies for you. Public deployments require HTTPS and must run at the origin root.

Use one Node process with one local SQLite volume. Do not point multiple app instances at the same database file.

## Secrets and roles

Keep `.env`, `TOKEN_ENCRYPTION_KEY`, and `APPS_SCRIPT_SHARED_SECRET` outside Git. Keep the matching Apps Script property private. Rotate the bridge secret only as a coordinated change in both places.

`ADMIN_EMAILS` grants administrative access to the specified, verified school accounts. It does not grant Google Workspace or Classroom roles. Use `VERIFIED_STUDENT_EMAILS` only for operator-verified exceptions when an approved student has no active Classroom course.

## Privacy policy and terms

Release `server/guides.mjs` with `docs/site/` and restart the Node application. The policies are assembled once at startup. Verify `/privacy` and `/terms` without a session. Check that `/docs` and `/docs/api` return 404. Update the policy dates when their contents change.

## Health and logs

```sh
docker compose -f compose.mb1.yml ps
docker compose -f compose.mb1.yml logs --tail=100 app
curl --fail http://127.0.0.1:3010/healthz
curl --fail http://127.0.0.1:11435/health
```

The app health endpoint checks Node and SQLite. It does not call Apps Script, Classroom, Calendar, school feeds, or llama.cpp. The second command checks the native model process separately.

Application logs are newline-delimited JSON. Every HTTP request includes a random `X-Request-ID`, and its log record includes the method, route path, status, and duration. Query strings and request bodies are never logged. Unexpected failures also create a deduplicated record in the administrator Bug reports panel. Ask a user for the trace ID shown with a server error rather than for screenshots containing school data.

Browser and Apps Script reports are enabled per user by default and can be disabled in Settings. Stored reports contain scrubbed error text, source, app/runtime version, route path, timestamps, occurrence count, and a one-way account fingerprint. They exclude emails, tokens, query strings, bridge payloads, classes, assignments, and lunch content. Resolved reports expire after 30 days; unresolved reports expire after 90 days.

Do not log bridge request bodies, signatures, pairing states, private calendar paths, or `.env`. Raw bridge cycles can contain school email and assignment text.

## Persistence and backups

### Windows cold standby

Keep the PowerShell scripts, SQLite verifier and health check in `ops/` together. Install `snapshot-sqlite-primary.py` under the primary server's `/opt/wickcentral-ha/production/` directory. For an existing standby, run `backup-sqlite-fallback.ps1 -Source <ssh-user@primary>`. It verifies each backup before replacing `current.db` and retains the previous verified copy.

Take the primary offline and prevent it from restarting before activating the standby. On the standby run `activate-sqlite-fallback.ps1 -PrimaryFenced -EnvFile <protected-env> -AppImage <tested-image>`. If verification fails for `current.db`, the script checks `previous.db`.

### Manual backups

SQLite uses WAL mode and foreign keys. Back up before upgrades.

For direct Node execution:

```sh
node --env-file-if-exists=.env scripts/backup.mjs /secure/backups/nextblock-2026-12-15.db
```

For Docker:

```sh
docker compose -f compose.mb1.yml exec app node scripts/backup.mjs /data/manual-backup.db
docker compose -f compose.mb1.yml cp app:/data/manual-backup.db ./nextblock-backup.db
```

Use a new filename for every backup. Store backups on encrypted media and retain the matching `TOKEN_ENCRYPTION_KEY` separately. Snapshots contain private academic data.

To restore, stop every process using the database, restore a consistent backup and its matching encryption key, clear old sessions before reopening access, then test the Apps Script bridge with one account.

## Updates

Before rebuilding:

```sh
npm run check
npm test
```

Back up the database and `.env`. Rebuild with the same Compose project and volumes. Bump the shell cache version in `public/sw.js` when changing cached assets. Keep the private snapshot cache name stable.

Apps Script deployments are versioned separately. After changing `Code.gs` or the manifest, create or update the web app deployment and verify the `/exec` URL still matches `.env`.

## Monitoring

Watch:

- Apps Script pairing and last-cycle time;
- per-user trigger failures and quotas;
- Classroom snapshot age;
- lunch-model errors;
- dedicated-calendar status;
- school feed age;
- database size and backup results;
- unresolved bug-report count and repeated trace IDs;
- host, Docker image, Python, Poppler, llama.cpp binary, and model updates.

The verified-student badge proves only a recent active-course snapshot or an operator allowlist entry. It does not prove every assignment, timetable, or menu is current.

## Disconnect and deletion

Disconnecting the bridge in Next Block rejects later cycles, removes imported Classroom data, disables automation, and revokes private feed links. It does not delete the Google-owned Apps Script trigger or secondary calendar.

Remove the student's `syncWickCentral` trigger in Apps Script and revoke the script under the Google account when access should end at the source. Account deletion removes active Next Block records, but operator backups expire under the backup retention policy.

## Scale

The Node side is a small single-process application. Apps Script triggers run under individual accounts and have Google quotas and timing jitter. Test expected enrollment and mail volume before school-wide use. A one-minute trigger is a target interval, not a delivery guarantee.
