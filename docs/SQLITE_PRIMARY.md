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

The separate five-minute task `WickCentral verified recovery copy` last succeeded
on November 10. It expects retired dqlite containers on the standby PC and mb-1.
Its archives included application files and configuration. The SQLite task
backs up the database only. Keep the matching application image and protected
environment configuration available separately. A passing SQLite check alone
does not demonstrate a full application restore.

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
