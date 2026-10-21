#!/usr/bin/env python3
"""E-019 regression tests; all SQLite writes are to a disposable local WAL fixture.

Run: PYTHONDONTWRITEBYTECODE=1 python3 scripts/library/test_db_readonly.py
No external database is opened. The fixture writer stays alive to retain WAL/SHM.
An outer sandbox that forbids nested sandbox-exec causes one explicit skip.
"""
from __future__ import annotations

import contextlib
import errno
import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"

import db_readonly as db


REPO = Path(__file__).resolve().parents[2]
FIXTURES = REPO / "tmp/codex_runs/E-019/fixture"
SCRIPT = Path(db.__file__).resolve()


class ReexecRequested(Exception):
    pass


class ReadonlyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        FIXTURES.mkdir(parents=True, exist_ok=True)
        cls.temp = tempfile.TemporaryDirectory(prefix="run-", dir=FIXTURES)
        cls.root = Path(cls.temp.name)
        cls.volume = cls.root / "volume"
        cls.library = cls.volume / "library"
        cls.database = cls.library / "rag_data/reports.db"
        cls.database.parent.mkdir(parents=True)
        # sqlite3 is used directly ONLY to create this task's disposable fixture.
        # Every read under test uses db_readonly.open_readonly / its CLI.
        cls.writer = sqlite3.connect(cls.database)
        assert cls.writer.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
        cls.writer.execute("PRAGMA wal_autocheckpoint=0")
        cls.writer.execute("CREATE TABLE reports (id INTEGER PRIMARY KEY, filepath TEXT, text_length INTEGER)")
        cls.writer.executemany("INSERT INTO reports VALUES (?, ?, ?)",
                               [(1, "2025年/a.pdf", 1000), (2, "2026年/b.pdf", 0)])
        cls.writer.commit()
        cls.files = [cls.database, cls.database.with_name("reports.db-wal"),
                     cls.database.with_name("reports.db-shm")]
        assert all(p.exists() for p in cls.files)
        cls.env = dict(os.environ, RTR_DB_VOLUME=str(cls.volume), RESEARCH_LIB=str(cls.library),
                       PYTHONDONTWRITEBYTECODE="1")
        cls.env.pop("RTR_DB_SANDBOXED", None)

    @classmethod
    def tearDownClass(cls):
        cls.writer.close()
        # Only the unique directory created by this test run is removed.
        cls.temp.cleanup()

    def setUp(self):
        self.patches = mock.patch.multiple(
            db, VOLUME=str(self.volume), LIB_ROOT=self.library, DB=self.database,
            FILES=self.files, PROFILE='(version 1)(allow default)(deny file-write* (subpath "%s"))' % self.volume)
        self.patches.start()
        self.addCleanup(self.patches.stop)

    @contextlib.contextmanager
    def readonly_fixture(self):
        modes = [p.stat().st_mode & 0o777 for p in self.files]
        try:
            for p in self.files:
                p.chmod(0o444)
            # A real kernel refusal is required; no safety function is bypassed.
            self.assertTrue(db.volume_is_readonly())
            yield
        finally:
            for p, mode in zip(self.files, modes):
                p.chmod(mode)

    def cli(self, *args):
        return subprocess.run([sys.executable, "-B", str(SCRIPT), *args], env=self.env,
                              capture_output=True, text=True, timeout=30)

    def test_guard_accepts_single_select_and_with(self):
        for query in ("SELECT 1", " select 1; ", "WITH n AS (SELECT 1 AS x) SELECT x FROM n"):
            with self.subTest(query=query):
                self.assertIsInstance(db.guard(query), str)

    def test_guard_rejects_disallowed_heads_and_multiple_statements(self):
        for query in ("", "INSERT INTO reports VALUES (3, 'x', 0)",
                      "UPDATE reports SET text_length=1", "DELETE FROM reports",
                      "ATTACH DATABASE ':memory:' AS other", "PRAGMA query_only=OFF",
                      "SELECT 1; SELECT 2", "WITH n AS (SELECT 1) SELECT * FROM n; DELETE FROM reports"):
            with self.subTest(query=query), self.assertRaises(SystemExit):
                db.guard(query)

    def test_schema_cli_preserves_all_three_files(self):
        with self.readonly_fixture():
            before = db.file_state()
            result = self.cli("schema")
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertIn({"table": "reports", "rows": 2}, rows)
            self.assertEqual(rows[-1], {"files_unchanged": True, "files": before})
            self.assertEqual(before, db.file_state())

    def test_select_and_with_cli_preserve_all_three_files(self):
        with self.readonly_fixture():
            for query in ("SELECT COUNT(*) AS n FROM reports",
                          "WITH n AS (SELECT COUNT(*) AS n FROM reports) SELECT n FROM n"):
                with self.subTest(query=query):
                    before = db.file_state()
                    result = self.cli("sql", query)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    rows = [json.loads(line) for line in result.stdout.splitlines()]
                    self.assertIn({"n": 2}, rows)
                    self.assertEqual(rows[-1], {"files_unchanged": True, "files": before})
                    self.assertEqual(before, db.file_state())

    def test_cli_rejects_mutations_and_multiple_statements(self):
        queries = (
            "INSERT INTO reports VALUES (3, 'x', 0)", "UPDATE reports SET text_length=1",
            "DELETE FROM reports", "ATTACH DATABASE ':memory:' AS other", "PRAGMA query_only=OFF",
            "SELECT 1; SELECT 2",
            "WITH n AS (SELECT 1) INSERT INTO reports VALUES (3, 'x', 0)",
            "WITH n AS (SELECT 1) UPDATE reports SET text_length=1",
            "WITH n AS (SELECT 1) DELETE FROM reports",
        )
        with self.readonly_fixture():
            before = db.file_state()
            for query in queries:
                with self.subTest(query=query):
                    result = self.cli("sql", query)
                    self.assertNotEqual(result.returncode, 0, result.stdout)
                    expected = "readonly database" if query.startswith("WITH") else "only one SELECT/WITH"
                    self.assertIn(expected, result.stderr)
                    self.assertEqual(before, db.file_state())
            result = self.cli("sql", "SELECT COUNT(*) AS n FROM reports")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn({"n": 2}, [json.loads(line) for line in result.stdout.splitlines()])

    def test_writable_volume_requests_reexec_before_connect(self):
        self.assertFalse(db.volume_is_readonly())
        with mock.patch.dict(os.environ, {"RTR_DB_SANDBOXED": "0"}), \
             mock.patch.object(db, "reexec_in_sandbox", side_effect=ReexecRequested) as reexec, \
             mock.patch.object(db, "connect") as connect:
            with self.assertRaises(ReexecRequested):
                db.open_readonly("fixture_probe.py")
            reexec.assert_called_once_with("fixture_probe.py")
            connect.assert_not_called()

    def test_reexec_command_preserves_environment_and_target(self):
        with mock.patch.object(sys, "argv", ["coverage.py", "--example"]), \
             mock.patch.object(os, "execve", side_effect=ReexecRequested) as execve:
            with self.assertRaises(ReexecRequested):
                db.reexec_in_sandbox(str(SCRIPT))
        executable, args, env = execve.call_args.args
        self.assertEqual(executable, "/usr/bin/sandbox-exec")
        self.assertEqual(args[:3], [executable, "-p", db.PROFILE])
        self.assertEqual(args[3:], [sys.executable, "-B", str(SCRIPT), "--example"])
        self.assertEqual(env["RTR_DB_SANDBOXED"], "1")
        self.assertEqual(env["PYTHONDONTWRITEBYTECODE"], "1")

    def test_already_readonly_volume_opens_without_reexec(self):
        with self.readonly_fixture(), mock.patch.dict(os.environ, {"RTR_DB_SANDBOXED": "0"}), \
             mock.patch.object(db, "reexec_in_sandbox") as reexec:
            con, before = db.open_readonly()
            try:
                self.assertEqual(con.execute(db.guard("SELECT COUNT(*) FROM reports")).fetchone()[0], 2)
                reexec.assert_not_called()
            finally:
                with contextlib.redirect_stdout(io.StringIO()):
                    code = db.finish(con, before)
            self.assertEqual(code, 0)

    def test_sandbox_marker_alone_cannot_bypass_proof(self):
        self.assertFalse(db.volume_is_readonly())
        with mock.patch.dict(os.environ, {"RTR_DB_SANDBOXED": "1"}), \
             mock.patch.object(db, "connect") as connect:
            with self.assertRaisesRegex(SystemExit, "sandbox is not active"):
                db.open_readonly()
            connect.assert_not_called()

    def test_nested_sandbox_denies_fixture_writes_with_eperm(self):
        if not Path("/usr/bin/sandbox-exec").exists():
            self.skipTest("sandbox-exec is unavailable on this platform")
        self.assertFalse(db.volume_is_readonly())
        probe = self.root / "sandbox_probe.py"
        probe.write_text(textwrap.dedent(f"""\
            import errno, json, os, sys
            from pathlib import Path
            sys.dont_write_bytecode = True
            sys.path.insert(0, {str(SCRIPT.parent)!r})
            import db_readonly as db
            con, before = db.open_readonly(__file__)
            try:
                assert db.sandboxed()
                try:
                    fd = os.open({str(self.volume / 'write_must_fail')!r}, os.O_WRONLY | os.O_CREAT, 0o600)
                except OSError as exc:
                    assert exc.errno == errno.EPERM, exc
                    print(json.dumps({{'sandboxed': True, 'write_errno': exc.errno}}))
                else:
                    os.close(fd)
                    raise AssertionError('sandbox allowed a fixture write')
                assert con.execute(db.guard('SELECT COUNT(*) FROM reports')).fetchone()[0] == 2
            finally:
                code = db.finish(con, before)
            sys.exit(code)
            """), encoding="utf-8")
        before = db.file_state()
        result = subprocess.run([sys.executable, "-B", str(probe)], env=self.env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(before, db.file_state())
        if result.returncode != 0 and "sandbox-exec: sandbox_apply: Operation not permitted" in result.stderr:
            self.skipTest("outer Codex sandbox prohibits nested sandbox-exec: sandbox_apply EPERM")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertIn({"sandboxed": True, "write_errno": errno.EPERM}, rows)
        self.assertEqual(rows[-1], {"files_unchanged": True, "files": before})

    def test_finish_returns_three_for_changed_file_state(self):
        before = db.file_state()
        for filename in before:
            for field in ("size", "mtime_ns"):
                with self.subTest(filename=filename, field=field):
                    # Simulate the mismatch; never mutate a real database for this test.
                    after = {name: dict(state) for name, state in before.items()}
                    after[filename][field] += 1
                    con = mock.Mock()
                    captured = io.StringIO()
                    with mock.patch.object(db, "file_state", return_value=after), \
                         contextlib.redirect_stdout(captured):
                        self.assertEqual(db.finish(con, before), 3)
                    con.close.assert_called_once_with()
                    self.assertEqual(json.loads(captured.getvalue()), {
                        "error": "library database files changed", "before": before, "after": after})


if __name__ == "__main__":
    unittest.main(verbosity=2)
