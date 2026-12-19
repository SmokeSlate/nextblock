"""Follow a JAS app-only profile refresh with a full renewal for WidgetKit."""

import base64
import io
import json
import os
import plistlib
import sqlite3
import tempfile
from contextlib import closing
import time
import urllib.parse
import urllib.request
import uuid
import zipfile
from pathlib import Path

BASE = "gg.smke.wickcentral"
DAY = 86400
IPA = Path("/var/lib/jas/ipas") / (BASE + ".ipa")


def due(db, device, bundle, now):
    # JAS keeps installed_at on a fast refresh and resets it on an IPA update.
    # A successful full fallback already signed every extension.
    return db.execute("""
        SELECT a.account_id, a.version FROM apps a
        WHERE a.device_id = ? AND a.bundle_id = ? AND a.refresh_enabled = 1
          AND a.ipa_path = ? AND a.account_id IS NOT NULL
          AND a.last_refreshed - a.installed_at >= ?
          AND a.last_refreshed BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM jobs j WHERE j.app_id = a.id
                      AND j.kind = 'refresh' AND j.status = 'done'
                      AND j.stage = 'refreshing'
                      AND abs(j.finished_at - a.last_refreshed) <= 5)
          AND NOT EXISTS (
            SELECT 1 FROM jobs j JOIN apps b ON b.id = j.app_id
            WHERE b.device_id = a.device_id AND
              (j.status IN ('queued', 'running') OR
               (b.bundle_id IN (?, ?) AND j.kind = 'install' AND j.finished_at > ?))
          )
        """, (device, bundle, str(IPA), 3 * DAY, now - 3 * DAY, now,
              BASE, bundle, now - 7200)).fetchone()


def validate(ipa, bundle, version):
    with zipfile.ZipFile(io.BytesIO(ipa)) as archive:
        root = "Payload/Next Block.app/"
        for path, suffix in [(root, ""), (root + "PlugIns/NextBlockWidgets.appex/", ".widget")]:
            info = plistlib.loads(archive.read(path + "Info.plist"))
            if (info["CFBundleIdentifier"] != BASE + suffix
                    or info["CFBundleShortVersionString"] != version
                    or info["NextBlockGroup"] != "group." + bundle):
                raise ValueError("Stored IPA does not match the installed Next Block app and widget")


def read_due(path, device, bundle, now):
    def query(source):
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as db:
            return due(db, device, bundle, now)

    try:
        return query(path)
    except sqlite3.OperationalError as error:
        if getattr(error, "sqlite_errorcode", None) != sqlite3.SQLITE_CANTOPEN:
            raise
        # After the last writer exits, SQLite may need to recreate WAL sidecars.
        # Only copy a stable, checkpointed database into our private directory.
        wal = path.with_name(path.name + "-wal")
        before = path.stat()
        if wal.exists():
            raise
        with tempfile.TemporaryDirectory() as directory:
            snapshot = Path(directory) / "jas.db"
            snapshot.write_bytes(path.read_bytes())
            after = path.stat()
            if wal.exists() or before.st_ino != after.st_ino or before.st_ctime_ns != after.st_ctime_ns:
                return query(path)
            return query(snapshot)


def main():
    device = str(uuid.UUID(os.environ["JAS_DEVICE"]))
    bundle = BASE + "." + os.environ["JAS_TEAM"]
    row = read_due(Path("/var/lib/jas/jas.db"), device, bundle, int(time.time()))
    if row is None:
        print("No Next Block widget renewal due.")
        return
    account, version = row
    ipa = IPA.read_bytes()
    validate(ipa, bundle, version)
    body = urllib.parse.urlencode(dict(
        account_id=account, device_id=device, store="true",
        ipa_bytes_b64=base64.b64encode(ipa).decode("ascii"),
    )).encode()
    route = os.environ["JAS_INSTALL_ROUTE"]
    if not route.startswith("install_ipa") or not route[len("install_ipa"):].isdigit():
        raise ValueError("Expected a JAS install_ipa endpoint")
    request = urllib.request.Request("http://127.0.0.1:3000/api/" + route, body,
                                     headers={"Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=45) as response:
        job = str(uuid.UUID(json.load(response)))
    print("Queued Next Block and widget renewal through JAS", job)


if __name__ == "__main__":
    main()
