#!/usr/bin/env python3
"""Offline synthetic rehearsals. Retain every artifact below E-048/sandbox/."""

# Do not let this directory's copy.py shadow the standard-library copy module
# imported by unittest.mock. Load the migration modules by explicit file path.
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
sys.path[:] = [p for p in sys.path if Path(p or ".").resolve() != TOOLS]

import importlib.util
import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, TOOLS / filename)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


common = load("migrate_common", "migrate_common.py")
planner = load("e048_plan", "plan.py")
copier = load("e048_copy", "copy.py")
checker = load("e048_db_check", "db_check.py")
SANDBOX = TOOLS.parents[2] / "tmp/codex_runs/E-048/sandbox"
RUN = None
DB = "rag_data/reports.db"


def snapshot(root):
    return {p: {"bytes": (root / p).stat().st_size,
                "mtime_ns": (root / p).stat().st_mtime_ns,
                "sha256": common.sha256(root / p)}
            for p in sorted(common.inventory(root))}


def fake_volume(filesystem="APFS", free_bytes=10 ** 12):
    return lambda path: {"filesystem": filesystem, "free_bytes": free_bytes,
                         "probe_path": str(path), "synthetic": True}


class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.case = RUN / self.id().split(".")[-1]
        self.case.mkdir()
        self.source = self.case / "source"
        self.target = self.case / "target"
        self.manifest = self.case / "manifest.tsv"
        self.plan_path = self.case / "plan.json"
        self.work = self.case / "target.migration-work"
        self.make_fixture()
        self.before = snapshot(self.source)
        common.json_write(self.case / "source-before.json", self.before)

    def tearDown(self):
        after = snapshot(self.source)
        common.json_write(self.case / "source-after.json", after)
        self.assertEqual(self.before, after, "Synthetic source bytes/mtime/hash changed")

    def make_fixture(self):
        (self.source / "rag_data").mkdir(parents=True)
        (self.source / "pdfs").mkdir()
        for name, size in (("placeholder-2024.pdf", 70000), ("占位-2026.pdf", 90000)):
            header = b"%PDF-1.4\n% synthetic placeholder; no real report\n"
            (self.source / "pdfs" / name).write_bytes(header + b"x" * size + b"\n%%EOF\n")
        (self.source / ".hidden").write_bytes(b"synthetic hidden file\n")
        (self.source / "pdfs/._placeholder-2024.pdf").write_bytes(b"synthetic AppleDouble\n")

        # Hold a WAL writer in a generator directory, then freeze byte copies.
        # SQLite never opens anything under source/, even when building fixtures.
        builder = self.case / "generator"
        builder.mkdir()
        db = builder / "reports.db"
        connection = sqlite3.connect(db)
        try:
            self.assertEqual(connection.execute("PRAGMA journal_mode=WAL").fetchone()[0], "wal")
            connection.execute("PRAGMA wal_autocheckpoint=0")
            connection.executescript("""
                CREATE TABLE reports (id INTEGER PRIMARY KEY, report_date TEXT NOT NULL, title TEXT);
                CREATE TABLE chunks (id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL
                                     REFERENCES reports(id), body TEXT);
            """)
            connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            for rid, year in enumerate((2024, 2024, 2025, 2025, 2026, 2026), 1):
                connection.execute("INSERT INTO reports VALUES (?, ?, ?)",
                                   (rid, str(year) + "-06-01", "synthetic report " + str(rid)))
                for part in range(3):
                    connection.execute("INSERT INTO chunks VALUES (?, ?, ?)",
                                       (rid * 10 + part, rid, "synthetic " * 600))
            connection.commit()
            # Prove that rows are in unmerged WAL pages, rather than only asserting
            # a nonempty WAL file. This immutable connection is on generator/.
            main_only = sqlite3.connect(db.as_uri() + "?immutable=1", uri=True)
            try:
                self.assertEqual(main_only.execute("SELECT count(*) FROM reports").fetchone()[0], 0)
            finally:
                main_only.close()
            self.assertEqual(connection.execute("SELECT count(*) FROM reports").fetchone()[0], 6)
            for suffix in ("", "-wal", "-shm"):
                original = db.with_name("reports.db" + suffix)
                frozen = self.source / (DB + suffix)
                frozen.write_bytes(original.read_bytes())
            self.assertGreater((self.source / (DB + "-wal")).stat().st_size, 32)
            common.json_write(self.case / "fixture.json", {
                "synthetic": True, "reports": 6, "chunks": 18, "main_without_wal_reports": 0,
                "wal_bytes": (self.source / (DB + "-wal")).stat().st_size})
        finally:
            connection.close()
        self.write_manifest()

    def write_manifest(self, prefix=""):
        with self.manifest.open("w", encoding="utf-8") as handle:
            handle.write("sha256\tbytes\tmtime\tpath\n")
            for relative in sorted(common.inventory(self.source)):
                path = self.source / relative
                digest = ("SYMLINK->" + os.readlink(path)) if path.is_symlink() else common.sha256(path)
                st = path.lstat()
                handle.write("%s\t%d\t%d\t%s%s\n" %
                             (digest, st.st_size, int(st.st_mtime), prefix, relative))

    def plan(self, **kwargs):
        return planner.create_plan(self.source, self.target, self.manifest, self.plan_path, **kwargs)

    def copy(self, **kwargs):
        return copier.run_copy(self.plan_path, execute=True, **kwargs)

    def assert_verified(self):
        plan = common.json_read(self.plan_path)
        self.assertEqual(common.inventory(self.target), {i["path"] for i in plan["files"]})
        for item in plan["files"]:
            self.assertTrue(common.matches(self.target / item["path"], item), item["path"])

    def cli(self, script, *arguments, expected=0):
        result = subprocess.run([sys.executable, "-B", str(TOOLS / script), *map(str, arguments)],
                                capture_output=True, text=True, timeout=60)
        log = self.case / (script + ".cli.log")
        with log.open("a", encoding="utf-8") as handle:
            handle.write("ARGS " + repr(arguments) + "\n" + result.stdout + result.stderr
                         + "EXIT " + str(result.returncode) + "\n")
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result

    def test_end_to_end_cli_checkpoint_split(self):
        self.cli("plan.py", self.source, self.target, self.manifest, "--out", self.plan_path)
        self.assertFalse(self.target.exists())
        self.assertFalse(self.work.exists())
        self.cli("copy.py", self.plan_path)
        self.assertFalse(self.target.exists())
        self.cli("copy.py", self.plan_path, "--execute")
        self.assert_verified()
        self.cli("db_check.py", self.plan_path, "--database", DB,
                 "--expected-reports", 6, "--expected-chunks", 18, "--checkpoint",
                 "--split-by-year", self.case / "years", "--year-column", "report_date",
                 "--report-id-column", "id", "--chunk-report-column", "report_id")
        report = common.json_read(self.work / "db-check.json")
        self.assertEqual(report["status"], "PASS")
        for phase in ("before", "after"):
            self.assertTrue(report[phase]["passed"])
            self.assertEqual(report[phase]["quick_check"], ["ok"])
            self.assertEqual(report[phase]["integrity_check"], ["ok"])
        self.assertEqual(report["wal_checkpoint"]["busy"], 0)
        self.assertTrue(report["split"]["passed"])
        self.assertEqual([(y["year"], y["reports"], y["chunks"]) for y in report["split"]["years"]],
                         [("2024", 2, 6), ("2025", 2, 6), ("2026", 2, 6)])
        self.cli("copy.py", self.plan_path, "--execute", expected=2)

    def test_target_readonly_check(self):
        self.plan()
        self.copy()
        result = checker.run_check(self.plan_path, DB, 6, 18)
        self.assertEqual(result["status"], "PASS")
        self.assertNotIn("after", result)
        with self.assertRaisesRegex(common.MigrationError, "already opened"):
            checker.run_check(self.plan_path, DB, 6, 18, output=self.case / "second.json")

    def interrupt(self):
        def interrupt(relative, offset):
            if relative == DB + "-wal" and offset >= 16384:
                raise KeyboardInterrupt("synthetic interruption")
        with patch.object(copier, "BLOCK", 16384):
            with self.assertRaises(KeyboardInterrupt):
                self.copy(progress=interrupt)
        self.assertEqual(common.json_read(self.work / "copy-receipt.json")["status"], "INCOMPLETE")
        self.assertFalse((self.target / DB).exists(), "Never promote an incomplete triplet")

    def test_interrupted_copy_resume(self):
        self.plan()
        self.interrupt()
        with patch.object(copier, "BLOCK", 16384):
            receipt = self.copy()
        self.assertEqual(receipt["status"], "VERIFIED")
        self.assertTrue(any(e["event"] == "resumed" and e["path"] == DB + "-wal"
                            and e["bytes"] == 16384 for e in receipt["events"]))
        self.assert_verified()

    def test_corrupt_resume_prefix_refused(self):
        plan = self.plan()
        self.interrupt()
        index = next(n for n, i in enumerate(plan["files"]) if i["path"] == DB + "-wal")
        stage = self.work / (str(index) + ".part")
        with stage.open("r+b") as handle:
            handle.write(b"bad-prefix")
        with self.assertRaisesRegex(common.MigrationError, "prefix corrupted"):
            self.copy()
        self.assertFalse((self.target / DB).exists())

    def test_interrupted_triplet_promotion_resume(self):
        self.plan()
        rename = copier.os.rename

        def interrupt_second_member(source, target):
            if target == self.target / (DB + "-wal"):
                raise KeyboardInterrupt("synthetic promotion interruption")
            return rename(source, target)

        with patch.object(copier.os, "rename", interrupt_second_member):
            with self.assertRaises(KeyboardInterrupt):
                self.copy()
        self.assertTrue((self.target / DB).exists())
        with self.assertRaisesRegex(common.MigrationError, "successful copy receipt"):
            checker.run_check(self.plan_path, DB, 6, 18)
        self.assertEqual(self.copy()["status"], "VERIFIED")
        self.assert_verified()

    def test_database_manifest_hash_failure_never_promotes_unit(self):
        lines = self.manifest.read_text().splitlines()
        for n, line in enumerate(lines):
            if line.endswith("\t" + DB + "-wal"):
                fields = line.split("\t")
                fields[0] = "0" * 64
                lines[n] = "\t".join(fields)
        self.manifest.write_text("\n".join(lines) + "\n")
        self.plan()
        with self.assertRaisesRegex(common.MigrationError, "SHA256 mismatch"):
            self.copy()
        for suffix in ("", "-wal", "-shm"):
            self.assertFalse((self.target / (DB + suffix)).exists())

    def test_manifest_hash_mismatch(self):
        lines = self.manifest.read_text().splitlines()
        fields = lines[1].split("\t")
        fields[0] = "0" * 64
        lines[1] = "\t".join(fields)
        self.manifest.write_text("\n".join(lines) + "\n")
        self.plan()
        with self.assertRaisesRegex(common.MigrationError, "SHA256 mismatch"):
            self.copy()
        self.assertEqual(common.json_read(self.work / "copy-receipt.json")["status"], "INCOMPLETE")
        with self.assertRaisesRegex(common.MigrationError, "successful copy receipt"):
            checker.run_check(self.plan_path, DB, 6, 18)

    def test_stale_manifest_size(self):
        lines = self.manifest.read_text().splitlines()
        fields = lines[1].split("\t")
        fields[1] = str(int(fields[1]) + 1)
        lines[1] = "\t".join(fields)
        self.manifest.write_text("\n".join(lines) + "\n")
        with self.assertRaisesRegex(common.MigrationError, "Stale manifest"):
            self.plan()
        self.assertFalse(self.target.exists())

    def test_manifest_changed_after_plan(self):
        self.plan()
        with self.manifest.open("a") as handle:
            handle.write("\n")
        with self.assertRaisesRegex(common.MigrationError, "Manifest changed"):
            self.copy()
        self.assertFalse(self.work.exists())

    def test_insufficient_space_plan_and_copy(self):
        with self.assertRaisesRegex(common.MigrationError, "Insufficient target space"):
            self.plan(probe=fake_volume(free_bytes=0))
        self.assertFalse(self.plan_path.exists())
        self.plan()
        for execute in (False, True):
            with self.subTest(execute=execute):
                with self.assertRaisesRegex(common.MigrationError, "Insufficient target space"):
                    copier.run_copy(self.plan_path, execute=execute, probe=fake_volume(free_bytes=0))
        self.assertFalse(self.target.exists())
        self.assertFalse(self.work.exists())

    def test_fat32_plan_and_copy(self):
        for filesystem in ("FAT32", "MS-DOS FAT32", "msdos", "vfat", "unknown"):
            with self.subTest(filesystem=filesystem):
                with self.assertRaisesRegex(common.MigrationError, "filesystem refused"):
                    self.plan(probe=fake_volume(filesystem))
        self.plan()
        for execute in (False, True):
            with self.assertRaisesRegex(common.MigrationError, "filesystem refused"):
                copier.run_copy(self.plan_path, execute=execute, probe=fake_volume("MS-DOS"))
        self.assertFalse(self.target.exists())

    def test_space_lost_mid_copy_can_resume(self):
        self.plan()
        calls = []

        def probe(path):
            calls.append(str(path))
            return fake_volume(free_bytes=0 if len(calls) >= 3 else 10 ** 12)(path)

        with self.assertRaisesRegex(common.MigrationError, "Insufficient target space"):
            self.copy(probe=probe)
        self.assertEqual(common.json_read(self.work / "copy-receipt.json")["status"], "INCOMPLETE")
        self.assertEqual(self.copy()["status"], "VERIFIED")
        self.assert_verified()

    def test_exfat_allowed_for_regular_files(self):
        self.plan(probe=fake_volume("exFAT"))
        self.assertEqual(self.copy(probe=fake_volume("exFAT"))["status"], "VERIFIED")
        self.assert_verified()

    def test_full_drive_manifest_prefix(self):
        self.write_manifest("外资研报/")
        with self.manifest.open("a", encoding="utf-8") as handle:
            handle.write("%s\t1\t1\tother/unselected.txt\n" % ("a" * 64))
        plan = self.plan(manifest_prefix="外资研报")
        self.assertEqual(len(plan["files"]), len(self.before))
        self.assertEqual(self.copy()["status"], "VERIFIED")

    def test_triplet_required(self):
        items = common.read_manifest(self.manifest)
        for suffix in ("", "-wal", "-shm"):
            with self.assertRaisesRegex(common.MigrationError, "requires three"):
                common.units_for([i for i in items if i["path"] != DB + suffix])

    def test_database_source_change_restarts_entire_unit(self):
        self.plan()
        observed = {"main_starts": 0, "inject": False, "injected": False}
        original = copier.signature

        def progress(relative, offset):
            if relative == DB and offset <= 16384:
                observed["main_starts"] += 1
            if relative == DB + "-wal" and not observed["injected"]:
                observed["inject"] = True

        def changed_once(path):
            result = original(path)
            if observed["inject"] and path == self.source / (DB + "-wal"):
                observed.update(inject=False, injected=True)
                return dict(result, ctime_ns=result["ctime_ns"] + 1)
            return result

        # Simulate change detection without writing any source bytes or metadata.
        with patch.object(copier, "BLOCK", 16384), patch.object(copier, "signature", changed_once):
            result = self.copy(progress=progress)
        self.assertEqual(result["status"], "VERIFIED")
        self.assertEqual(observed["main_starts"], 2)
        self.assertTrue(any(e["event"] == "database_unit_restart" for e in result["events"]))
        self.assertFalse(any(e["event"] == "resumed" for e in result["events"]))
        self.assert_verified()

    def test_database_keeps_changing_aborts(self):
        plan = self.plan()
        original = copier.signature

        def changed(path):
            result = original(path)
            return dict(result, ctime_ns=result["ctime_ns"] + 1)

        with patch.object(copier, "signature", changed):
            with self.assertRaisesRegex(common.MigrationError, "kept changing"):
                self.copy(retries=1)
        receipt = common.json_read(self.work / "copy-receipt.json")
        self.assertEqual(receipt["status"], "INCOMPLETE")
        self.assertEqual(len(receipt["events"]), 2)
        for relative in (DB, DB + "-wal", DB + "-shm"):
            self.assertFalse((self.target / relative).exists())
        for index, item in enumerate(plan["files"]):
            if item["path"] in (DB, DB + "-wal", DB + "-shm"):
                stage = self.work / (str(index) + ".part")
                if stage.exists():
                    self.assertEqual(stage.stat().st_size, 0)

    def test_db_count_failure_blocks_checkpoint_and_split(self):
        self.plan()
        self.copy()
        with self.assertRaisesRegex(common.MigrationError, "Integrity/count check failed"):
            checker.run_check(self.plan_path, DB, 7, 18, checkpoint=True,
                              split_dir=self.case / "years", year_column="report_date",
                              report_id_column="id", chunk_report_column="report_id")
        report = common.json_read(self.work / "db-check.json")
        self.assertEqual(report["status"], "FAIL")
        self.assertNotIn("wal_checkpoint", report)
        self.assertFalse((self.case / "years").exists())

    def test_target_tamper_refused_before_sqlite(self):
        self.plan()
        self.copy()
        with (self.target / (DB + "-wal")).open("r+b") as handle:
            handle.write(b"damaged")
        with self.assertRaisesRegex(common.MigrationError, "triplet differs"):
            checker.run_check(self.plan_path, DB, 6, 18, checkpoint=True)
        self.assertFalse((self.work / "database-opened.json").exists())

    def test_hardlink_source_refused(self):
        self.plan()
        self.copy()
        (self.target / DB).rename(self.case / "saved-target.db")
        os.link(self.source / DB, self.target / DB)
        with self.assertRaisesRegex(common.MigrationError, "hard link to source"):
            checker.run_check(self.plan_path, DB, 6, 18, checkpoint=True)
        self.assertFalse((self.work / "database-opened.json").exists())

    def test_source_output_and_unsafe_paths_refused(self):
        with self.assertRaises(common.MigrationError):
            planner.create_plan(self.source, self.source / "destination", self.manifest, self.plan_path)
        with self.assertRaises(common.MigrationError):
            planner.create_plan(self.source, self.target, self.manifest, self.source / "plan.json")
        for relative in (".", "../escape", "/absolute", "a/../b", "a\\tb"):
            with self.subTest(relative=relative), self.assertRaises(common.MigrationError):
                common.safe_relative(relative)

    def test_mount_fallback_detects_actual_deepest_mount(self):
        mount_table = ("/dev/a on / (apfs, local)\n"
                       "/dev/b on " + str(self.case) + " (msdos, local)\n")
        failure = subprocess.CalledProcessError(1, ["diskutil"])
        completed = subprocess.CompletedProcess(["mount"], 0, stdout=mount_table)
        with patch.object(common.sys, "platform", "darwin"), patch.object(
                common.subprocess, "run", side_effect=[failure, completed]):
            info = common.volume_info(self.target)
        self.assertEqual(info["filesystem"], "msdos")
        with self.assertRaisesRegex(common.MigrationError, "filesystem refused"):
            common.check_volume(info, 0)


def main():
    global RUN
    SANDBOX.mkdir(parents=True, exist_ok=True)
    RUN = Path(tempfile.mkdtemp(prefix="run-", dir=SANDBOX))
    print("Synthetic artifacts: " + str(RUN), flush=True)
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(MigrationTests)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    common.json_write(RUN / "suite-result.json", {
        "synthetic_only": True, "python": sys.version, "sqlite": sqlite3.sqlite_version,
        "finished_at": common.timestamp(), "tests": result.testsRun,
        "failures": [(str(case), trace) for case, trace in result.failures],
        "errors": [(str(case), trace) for case, trace in result.errors],
        "passed": result.wasSuccessful(), "artifacts": str(RUN)})
    print("Result: " + str(RUN / "suite-result.json"), flush=True)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
