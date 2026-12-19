import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import renew


class RenewalTests(unittest.TestCase):
    def test_idle_wal_and_active_writer(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "test.db"
            writer = sqlite3.connect(path)
            writer.execute("pragma journal_mode=wal")
            writer.execute("create table checks(value integer)")
            writer.close()
            connect = sqlite3.connect

            def readonly(source, **options):
                if source.startswith(path.as_uri()) and not Path(str(path) + "-wal").exists():
                    error = sqlite3.OperationalError("cannot create WAL")
                    error.sqlite_errorcode = sqlite3.SQLITE_CANTOPEN
                    raise error
                return connect(source, **options)

            def count(db, *_):
                return db.execute("select count(*) from checks").fetchone()[0]

            with patch.object(renew, "due", count), patch.object(sqlite3, "connect", readonly):
                self.assertEqual(renew.read_due(path, "", "", 0), 0)
                writer = connect(path)
                try:
                    writer.execute("insert into checks values(42)")
                    writer.commit()
                    self.assertEqual(renew.read_due(path, "", "", 0), 1)
                finally:
                    writer.close()
