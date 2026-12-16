"""Make a consistent, immutable backup for the standby cold standby."""
import os
from pathlib import Path
import sqlite3
import time

source = Path('/opt/wickcentral-ha/sqlite-primary/wickcentral.db')
directory = Path('/opt/wickcentral-ha/sqlite-backups')
directory.mkdir(mode=0o700, exist_ok=True)
os.chmod(directory, 0o700)
target = directory / f'wickcentral-{int(time.time())}-{os.getpid()}.db'
with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True) as reader:
    with sqlite3.connect(target) as writer:
        reader.backup(writer)
        if writer.execute('PRAGMA integrity_check').fetchone() != ('ok',):
            raise SystemExit('SQLite integrity check failed')
        if writer.execute('PRAGMA foreign_key_check').fetchone() is not None:
            raise SystemExit('SQLite foreign key check failed')
os.chmod(target, 0o600)
for old in sorted(directory.glob('wickcentral-*.db'), key=lambda p: p.stat().st_mtime, reverse=True)[4:]:
    old.unlink()
print(target)
