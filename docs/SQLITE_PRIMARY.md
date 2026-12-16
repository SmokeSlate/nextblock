# SQLite standby and legacy routing

As checked on December 16, 2026, the primary host runs the only writer, the Docker container
`wc-sqlite-primary`. It listens on loopback port 3010. The production database
is `/opt/wickcentral-ha/sqlite-primary/wickcentral.db`.

## Routes

- The [Next Block gateway](../ops/next-block-edge.mjs) forwards port 3005 to
  3010 and redirects former beta traffic on 3015. See [production routing](NEXT_BLOCK_BETA.md).
- The old wc tunnel still serves installed clients and calendar subscriptions.
  On the primary host, [wickcentral-edge.service](../ops/wickcentral-edge.service) runs
  [edge-proxy.mjs](../ops/edge-proxy.mjs) from `/usr/local/lib/wickcentral-edge/`
  with [sqlite-edge-production.json](../ops/sqlite-edge-production.json) installed
  as `/etc/wickcentral-edge.json`. It forwards loopback port 3012 to 3010.
- On the standby PC, the scheduled task `WickCentral native edge` uses
  [run-native-edge.ps1](../ops/run-native-edge.ps1) and the same proxy in
  `C:\ProgramData\WickCentral-Edge`. Its normal `edge.json` has the same listener
  and health check, but its only backend is `http://<primary tailnet IPv4>:3014`.
  The loopback configuration is for local failover only on this machine.

On the primary host, [wickcentral-sqlite-tailnet.service](../ops/wickcentral-sqlite-tailnet.service)
uses socat to forward standby traffic to port 3010. The installed unit has literal
addresses. The repository template uses a dedicated dynamic user and requires
`/etc/wickcentral-tailnet.env` with `PRIMARY_TAILNET_IP` set to the primary host's Tailscale
IPv4 address and `STANDBY_TAILNET_IP` set to the standby PC's. Set both before replacing
the installed unit. Keep the listener bound to the primary's tailnet address.

## Check the standby

The Windows task `WickCentral SQLite standby backup` runs every minute while
the user is signed in. It requests a consistent snapshot from the primary host, copies it
over SSH and rotates two copies under `C:\ProgramData\WickCentral-Backup`.
Check the timestamp as well as the task result. A valid file can be stale.

```powershell
Get-ScheduledTaskInfo -TaskName 'WickCentral SQLite standby backup'
Get-Content C:\ProgramData\WickCentral-Backup\last-success.txt
python ops/verify-sqlite-snapshot.py C:\ProgramData\WickCentral-Backup\current.db
```

The repository scripts are newer than the installed Windows copies. When
updating, install the backup and activation scripts together with
`sqlite-standby-files.ps1`, `verify-sqlite-snapshot.py` and `sqlite-healthcheck.mjs`.
Pass the primary SSH destination as `-Source` to the backup script. The remote
snapshot script belongs at `/opt/wickcentral-ha/production/snapshot-sqlite-primary.py`.

## Verified recovery archives

The separate Windows task `WickCentral verified recovery copy` runs every five
minutes. Its legacy name and entry point are intentional. The old exporter
failed after the dqlite containers on the standby PC and mb-1 were retired. The
[replacement job](../ops/recovery/recovery.cjs) runs independently of the
one-minute standby. Set `NEXT_BLOCK_RECOVERY_SSH` in the private job environment
to the SSH destination, for example `backup@primary.example`.

Each archive contains a consistent SQLite snapshot, the running container's
`/app` tree with dependencies, the data-volume health check, Docker runtime
configuration and a manifest with the image ID and database digest. It does
not include the Docker base image, the host OS, external model weights or
Cloudflare configuration. Preserve those separately.

The job encrypts each archive with AES-256-GCM and verifies the saved bytes
before publishing. It restores into a private temporary directory, checks the
database digest, loads the bundled application configuration and opens the
copy with the bundled schema code. It checks SQLite integrity and foreign keys
before and after schema initialization. No web server, sync worker or second
production writer starts. This rehearsal does not exercise external providers
or boot the production image.

### Installation and checks

The job runs as the Windows user in
`$HOME\Documents\WickCentral-Recovery`. Restrict that directory to the task
user, Administrators and SYSTEM before copying the files in
[ops/recovery](../ops/recovery/) there. Keep it outside the repository and
cloud sync. The existing task invokes Node on `pull-wickcentral.cjs`. Keep
the five-minute interval and prevent overlapping runs. It needs Node 22.16+
with SQLite, Windows tar, and existing noninteractive SSH access to the primary host.
The host needs Python 3 and Docker. No exporter installation on the primary host is needed.

```powershell
$root = Join-Path $HOME 'Documents\WickCentral-Recovery'
Get-ScheduledTaskInfo -TaskName 'WickCentral verified recovery copy'
Get-Content "$root\status.json"
node "$root\verify-recovery.cjs"
```

Expect result zero, a recent UTC `last_success` and a matching archive in
`restore-check.json`. To test an older backup, run
`node "$root\recovery.cjs" --verify <archive-basename>`. The task keeps all
copies for 24 hours and one per UTC day for seven days in `next-block-backups`.
The old dqlite archive directory is excluded from rotation.

### Recovery material

The first run creates `next-block-recovery.key` in the restricted job directory.
Store a protected copy separately from the archives. Losing the key makes all
of its archives unreadable. Never commit the key, extracted files or archives.
The job keeps its local key outside the archive directory. Losing the standby PC can
still lose both unless they are backed up independently.

For an offline restore, copy the job files, key and chosen encrypted archive to
an isolated restricted directory with the same layout. Verify it there first.
The exported `unseal(archiveBytes, keyBytes)` function in `recovery.cjs` returns a
gzip tar only after authentication. Extract into an empty private directory.
The application is in `application.tar`, the database in `wickcentral.db` and
the protected deployment settings in `runtime.json`. Treat the restored files
as production data. Rebuild from the archived application and review host
paths, image and configuration before starting any service. Follow the
single-writer procedure below. A restored copy must never sync alongside a
live primary.

## Manual failover

1. Fence the primary host and prevent the primary from restarting. Never run both writers.
2. Confirm a recent verified snapshot, a matching Next Block image and the
   production environment file are available. Use the repository version of
   [activate-sqlite-fallback.ps1](../ops/activate-sqlite-fallback.ps1) with
   `-PrimaryFenced`, `-EnvFile` and `-AppImage`. It stops backup rotation and
   switches the standby legacy edge to the local standby after a health check.
3. Check the public route separately. This script does not redirect the
   nextblock.fyi tunnel on the primary host. AI background sync is disabled on standby.
4. Before returning to the primary host, stop the standby writer, transfer and verify the
   latest database, then start the primary. Restore the standby PC's remote backend,
   resume backups and check that the success timestamp advances.
