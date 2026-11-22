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


FAKE_V2DB_PY = textwrap.dedent("""\
    from __future__ import annotations
    import sqlite3
    from pathlib import Path
    from urllib.parse import quote

    def _ro(path: Path) -> sqlite3.Connection:
        uri = "file:" + quote(str(path)) + "?mode=ro&immutable=1"
        con = sqlite3.connect(uri, uri=True)
        con.execute("PRAGMA query_only=ON")
        return con

    class V2:
        def __init__(self, root=None):
            self.root = Path(root)
            self._meta = _ro(self.root / "meta.db")
            self._facts = _ro(self.root / "facts.db") if (self.root / "facts.db").exists() else None
            self._shards = {}

        def _shard(self, name: str) -> sqlite3.Connection:
            if name not in self._shards:
                self._shards[name] = _ro(self.root / f"text_{name}.db")
            return self._shards[name]

        def close(self) -> None:
            self._meta.close()
            if self._facts is not None:
                self._facts.close()
            for con in self._shards.values():
                con.close()
            self._shards.clear()

        def stats(self) -> dict:
            total = self._meta.execute("SELECT COUNT(*) FROM reports").fetchone()[0]
            with_text = self._meta.execute("SELECT COUNT(*) FROM reports WHERE text_id IS NOT NULL").fetchone()[0]
            unique_text = self._meta.execute("SELECT COUNT(*) FROM reports WHERE text_id = id").fetchone()[0]
            return {"version": "v2", "reports": total, "with_text": with_text, "unique_text": unique_text}

        def text(self, report_id: int) -> str:
            row = self._meta.execute("SELECT text_id, text_shard FROM reports WHERE id = ?", (int(report_id),)).fetchone()
            if not row or row[0] is None or not row[1]:
                return ""
            con = self._shard(row[1])
            parts = [r[0] for r in con.execute(
                "SELECT text FROM chunks WHERE report_id = ? ORDER BY chunk_idx", (row[0],)
            )]
            return "\\n".join(parts)

        def sql(self, query: str, db: str = "meta"):
            if db == "meta":
                con = self._meta
            elif db == "facts":
                assert self._facts is not None
                con = self._facts
            else:
                con = self._shard(db)
            cur = con.execute(query)
            cols = [d[0] for d in cur.description or []]
            return cols, cur.fetchall()
""")


class ReadonlyV2Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        FIXTURES.mkdir(parents=True, exist_ok=True)
        cls.temp = tempfile.TemporaryDirectory(prefix="run-v2-", dir=FIXTURES)
        cls.root = Path(cls.temp.name)
        cls.volume = cls.root / "volume"
        cls.library = cls.volume / "library"
        cls.v2_dir = cls.library / "rag_data" / "v2"
        cls.v2_code = cls.library / "dbv2"
        cls.v2_dir.mkdir(parents=True)
        cls.v2_code.mkdir(parents=True)
        (cls.v2_code / "v2db.py").write_text(FAKE_V2DB_PY, encoding="utf-8")

        # Build synthetic immutable v2 SQLite files (meta.db, 2 shards, facts.db, MANIFEST.json).
        meta = sqlite3.connect(cls.v2_dir / "meta.db")
        meta.execute("""
            CREATE TABLE reports (
                id INTEGER PRIMARY KEY, uid TEXT, sha256 TEXT, rel TEXT,
                shard TEXT, in_old_db INTEGER, dup_n INTEGER, text_source TEXT,
                text_id INTEGER, text_shard TEXT, text_chars INTEGER, n_chunks INTEGER,
                broker TEXT, date TEXT, year TEXT, stock_code TEXT,
                is_industry_report INTEGER, lang TEXT, tier TEXT, pages INTEGER
            )
        """)
        body1 = (
            "We maintain our Overweight rating and raise our price target to $120 from $100. "
            "In our view, operating margin expanded 150 basis points driven by solid demand, "
            "ahead of consensus estimates and above guidance for the quarter. "
        ) * 10
        body2 = (
            "We expect core inflation to remain elevated in the absence of lower energy costs. "
            "Risks are skewed to the upside as tariff headwinds weigh on growth, "
            "with sales up 2 percentage points year-over-year. "
        ) * 10
        meta.executemany(
            "INSERT INTO reports VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
                (1, "u1", "h1", "2025年/a.pdf", "2025Q3", 1, 1, "old_db", 1, "2025Q3", len(body1), 2,
                 "摩根士丹利", "2025-09-10", "2025", "MU.US", 0, "en", "text", 12),
                # Exact duplicate pointing to text_id=1: must be skipped by db_phrase_stats v2!
                (2, "u1", "h1", "2025年/a_dup.pdf", "2025Q3", 1, 2, "dup", 1, "2025Q3", len(body1), 2,
                 "摩根士丹利", "2025-09-10", "2025", "MU.US", 0, "en", "text", 12),
                # New post-June report in 2026Q3, image tier with OCR text
                (26070, "u2", "h2", "2026年/b.pdf", "2026Q3", 0, 1, "new_ocr", 26070, "2026Q3", len(body2), 1,
                 "德银", "2026-08-15", "2026", "", 1, "en", "image", 8),
                # Image PDF with no extracted text
                (26071, "u3", "h3", "2026年/c.pdf", "2026Q3", 0, 1, None, None, None, 0, 0,
                 "花旗", "2026-08-20", "2026", "NVDA.US", 0, "en", "image", 6),
            ],
        )
        meta.commit()
        meta.close()

        sh1 = sqlite3.connect(cls.v2_dir / "text_2025Q3.db")
        sh1.execute("CREATE TABLE chunks (id INTEGER PRIMARY KEY, report_id INTEGER, chunk_idx INTEGER, text TEXT)")
        mid = len(body1) // 2
        sh1.executemany("INSERT INTO chunks VALUES (?,?,?,?)", [
            (100001, 1, 0, body1[:mid]),
            (100002, 1, 1, body1[mid:]),
        ])
        sh1.commit()
        sh1.close()

        sh2 = sqlite3.connect(cls.v2_dir / "text_2026Q3.db")
        sh2.execute("CREATE TABLE chunks (id INTEGER PRIMARY KEY, report_id INTEGER, chunk_idx INTEGER, text TEXT)")
        sh2.execute("INSERT INTO chunks VALUES (?,?,?,?)", (2607000001, 26070, 0, body2))
        sh2.commit()
        sh2.close()

        facts = sqlite3.connect(cls.v2_dir / "facts.db")
        facts.execute("CREATE TABLE ratings (report_id INTEGER PRIMARY KEY, rating_action TEXT, v_rating TEXT, v_target REAL)")
        facts.execute("INSERT INTO ratings VALUES (1, 'upgrade', 'Buy', 120.0)")
        facts.commit()
        facts.close()

        (cls.v2_dir / "MANIFEST.json").write_text(json.dumps({"reports": 4, "chunks": 3}), encoding="utf-8")
        cls.v2_files = [p for p in sorted(cls.v2_dir.iterdir()) if p.is_file()]
        cls.env = dict(os.environ, RTR_DB_VOLUME=str(cls.volume), RESEARCH_LIB=str(cls.library),
                       V2DB_DIR=str(cls.v2_dir), PYTHONDONTWRITEBYTECODE="1")
        cls.env.pop("RTR_DB_SANDBOXED", None)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def setUp(self):
        self.patches = mock.patch.multiple(
            db, VOLUME=str(self.volume), LIB_ROOT=self.library, V2_DIR=self.v2_dir,
            V2_CODE_DIR=self.v2_code,
            PROFILE='(version 1)(allow default)(deny file-write* (subpath "%s"))' % self.volume)
        self.patches.start()
        self.addCleanup(self.patches.stop)

    @contextlib.contextmanager
    def readonly_v2_fixture(self):
        modes = [p.stat().st_mode & 0o777 for p in self.v2_files]
        try:
            for p in self.v2_files:
                p.chmod(0o444)
            self.assertTrue(db.volume_is_readonly_v2())
            yield
        finally:
            for p, mode in zip(self.v2_files, modes):
                p.chmod(mode)

    def cli(self, *args):
        return subprocess.run([sys.executable, "-B", str(SCRIPT), *args], env=self.env,
                              capture_output=True, text=True, timeout=30)

    def test_v2_stat_cli_preserves_all_files(self):
        with self.readonly_v2_fixture():
            before = db.v2_file_state()
            result = self.cli("v2-stat")
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(rows[0], {"version": "v2", "reports": 4, "with_text": 3, "unique_text": 2})
            self.assertEqual(rows[-1], {"files_unchanged": True, "files": before})
            self.assertEqual(before, db.v2_file_state())

    def test_v2_sql_cli_meta_and_facts_preserve_all_files(self):
        with self.readonly_v2_fixture():
            before = db.v2_file_state()
            r_meta = self.cli("v2-sql", "SELECT COUNT(*) AS n FROM reports WHERE text_id = id")
            self.assertEqual(r_meta.returncode, 0, r_meta.stderr)
            rows = [json.loads(line) for line in r_meta.stdout.splitlines()]
            self.assertIn({"n": 2}, rows)
            self.assertEqual(rows[-1]["files_unchanged"], True)

            r_facts = self.cli("v2-sql", "SELECT rating_action, v_target FROM ratings", "--db", "facts")
            self.assertEqual(r_facts.returncode, 0, r_facts.stderr)
            frows = [json.loads(line) for line in r_facts.stdout.splitlines()]
            self.assertIn({"rating_action": "upgrade", "v_target": 120.0}, frows)
            self.assertEqual(before, db.v2_file_state())

    def test_v2_sql_cli_rejects_mutations(self):
        queries = (
            "DELETE FROM reports",
            "UPDATE reports SET broker='x'",
            "SELECT 1; SELECT 2",
            "WITH n AS (SELECT 1) DELETE FROM reports",
        )
        with self.readonly_v2_fixture():
            before = db.v2_file_state()
            for q in queries:
                with self.subTest(query=q):
                    res = self.cli("v2-sql", q)
                    self.assertNotEqual(res.returncode, 0, res.stdout)
                    self.assertEqual(before, db.v2_file_state())

    def test_v2_sandbox_marker_alone_cannot_bypass_proof(self):
        self.assertFalse(db.volume_is_readonly_v2())
        with mock.patch.dict(os.environ, {"RTR_DB_SANDBOXED": "1"}):
            with self.assertRaisesRegex(SystemExit, "sandbox is not active"):
                db.open_v2_readonly()

    def test_v2_nested_sandbox_denies_writes_with_eperm(self):
        if not Path("/usr/bin/sandbox-exec").exists():
            self.skipTest("sandbox-exec is unavailable on this platform")
        before = db.v2_file_state()
        result = self.cli("v2-stat")
        self.assertEqual(before, db.v2_file_state())
        if result.returncode != 0 and "sandbox-exec: sandbox_apply: Operation not permitted" in result.stderr:
            self.skipTest("outer sandbox prohibits nested sandbox-exec")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(rows[0]["reports"], 4)
        self.assertEqual(rows[-1], {"files_unchanged": True, "files": before})

    def test_finish_v2_returns_three_when_new_wal_file_appears(self):
        before = db.v2_file_state()
        after = {name: dict(st) for name, st in before.items()}
        after["meta.db-wal"] = {"size": 4096, "mtime_ns": 1}
        v2 = mock.Mock()
        captured = io.StringIO()
        with mock.patch.object(db, "v2_file_state", return_value=after), \
             contextlib.redirect_stdout(captured):
            self.assertEqual(db.finish_v2(v2, before), 3)
        v2.close.assert_called_once_with()
        self.assertEqual(json.loads(captured.getvalue())["error"], "library v2 database files changed")

    def test_db_phrase_stats_v2_end_to_end_skips_dups_and_preserves_files(self):
        out_dir = self.root / "phrase_out"
        phrase_script = SCRIPT.with_name("db_phrase_stats.py")
        with self.readonly_v2_fixture():
            before = db.v2_file_state()
            result = subprocess.run(
                [sys.executable, "-B", str(phrase_script),
                 "--source", "v2", "--workers", "1", "--min-chars", "100", "--out-dir", str(out_dir)],
                env=self.env, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
            self.assertEqual(before, db.v2_file_state())
        data = json.loads((out_dir / "db_phrase_stats.json").read_text(encoding="utf-8"))
        self.assertEqual(data["schema"], "library/db_phrase_stats/v2")
        self.assertEqual(data["source"], "v2")
        # 4 rows in meta.db -> 1 dup (text_id != id) + 1 no-text => exactly 2 canonical reports scanned
        self.assertEqual(data["reports"], 2)
        self.assertEqual(data["image_pdf_reports"], 1)
        self.assertEqual(data["reports_by_tier"], {"text": 1, "image": 1})
        self.assertEqual(data["reports_by_bank"], {"摩根士丹利": 1, "德银": 1})
        self.assertEqual(data["reports_by_year"], {"2025": 1, "2026": 1})
        self.assertEqual(data["reports_by_kind"], {"single_stock": 1, "industry_or_macro": 1})
        self.assertEqual(data["signals"]["to_new_from_old"]["df"], 1)
        self.assertEqual(data["signals"]["basis_points"]["df"], 1)
        self.assertEqual(data["signals"]["percentage_point"]["df"], 1)
        self.assertTrue((out_dir / "db_phrase_stats.tsv").is_file())


if __name__ == "__main__":
    unittest.main(verbosity=2)
