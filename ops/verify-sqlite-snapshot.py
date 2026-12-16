import sqlite3
import sys
from pathlib import Path

snapshot = Path(sys.argv[1]).resolve()
try:
    with sqlite3.connect(snapshot.as_uri() + '?mode=ro', uri=True) as database:
        tables = database.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','settings')").fetchall()
        if len(tables) != 2:
            raise SystemExit('WickCentral tables are missing from the snapshot')
        if database.execute('PRAGMA integrity_check').fetchone() != ('ok',):
            raise SystemExit('SQLite integrity check failed')
        if database.execute('PRAGMA foreign_key_check').fetchone() is not None:
            raise SystemExit('SQLite foreign key check failed')
except sqlite3.DatabaseError as error:
    raise SystemExit(str(error)) from error
