"""Stream a consistent Next Block recovery bundle to the Windows archive job."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tarfile
import tempfile

os.umask(0o077)
name = "wc-sqlite-primary"


def docker(*args):
    return subprocess.check_output(["docker", *args], timeout=60)


container = json.loads(docker("inspect", name))[0]
mount, = container["Mounts"]
assert_path = "/opt/wickcentral-ha/sqlite-primary"
if (not container["State"]["Running"] or mount["Destination"] != "/data"
        or mount["Source"] != assert_path or container["Config"]["WorkingDir"] != "/app"):
    raise RuntimeError("Unexpected primary layout")

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    source = Path(mount["Source"]) / "wickcentral.db"
    db = root / source.name
    with sqlite3.connect(source.as_uri() + "?mode=ro", uri=True) as reader:
        with sqlite3.connect(db) as writer:
            reader.backup(writer)
    reader.close()
    writer.close()
    manifest = dict(created_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    database_sha256=hashlib.sha256(db.read_bytes()).hexdigest(),
                    image=container["Image"], container_id=container["Id"])
    (root / "manifest.json").write_text(json.dumps(manifest))
    # Keep the runtime configuration inside the protected bundle only.
    (root / "runtime.json").write_text(json.dumps({
        "Config": container["Config"], "HostConfig": container["HostConfig"]}))
    instance = container["Id"]
    (root / "healthcheck.mjs").write_bytes(docker("exec", instance, "cat", "/data/healthcheck.mjs"))
    with (root / "application.tar").open("wb") as output:
        subprocess.run(["docker", "exec", instance, "tar", "-chf", "-", "-C", "/app", "."],
                       stdout=output, check=True, timeout=60)
    if docker("inspect", "-f", "{{.Id}} {{.State.Running}}", name).decode().strip() != instance + " true":
        raise RuntimeError("Deployment changed during export")
    with tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz", compresslevel=3) as archive:
        for file in root.iterdir():
            archive.add(file, arcname=file.name)
