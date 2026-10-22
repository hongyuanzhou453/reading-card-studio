#!/usr/bin/env python3
"""Check only a byte-verified target copy, optionally checkpoint and split it."""

import argparse
import fcntl
import os
from pathlib import Path
import re
import sqlite3

from migrate_common import (MigrationError, check_volume, cli_error, inside,
                            json_read, json_write, load_plan, matches, plan_id,
                            sha256, signature, timestamp, tree_path, volume_info,
                            writable_path)


def quote(value):
    return '"' + value.replace('"', '""') + '"'


def checks(connection, expected_reports, expected_chunks):
    connection.execute("BEGIN")
    try:
        result = {"quick_check": [r[0] for r in connection.execute("PRAGMA quick_check")],
                  "integrity_check": [r[0] for r in connection.execute("PRAGMA integrity_check")],
                  "reports": connection.execute("SELECT count(*) FROM reports").fetchone()[0],
                  "chunks": connection.execute("SELECT count(*) FROM chunks").fetchone()[0]}
    finally:
        connection.rollback()
    result["expected_reports"] = expected_reports
    result["expected_chunks"] = expected_chunks
    result["passed"] = (result["quick_check"] == ["ok"] and result["integrity_check"] == ["ok"]
                        and result["reports"] == expected_reports and result["chunks"] == expected_chunks)
    return result


def columns(connection, table):
    rows = list(connection.execute("PRAGMA table_xinfo(" + quote(table) + ")"))
    if not rows or any(r[6] != 0 for r in rows):
        raise MigrationError("Split supports ordinary, non-generated columns only: " + table)
    return [r[1] for r in rows]


def split_years(connection, directory, source, database, *, year_column,
                report_id_column, chunk_report_column, probe=volume_info):
    """A rehearsal for reports/chunks only; it is not a replacement full RAG DB."""
    directory = writable_path(directory, source)
    if directory.exists() or inside(directory, database.parent):
        raise MigrationError("Split output must be a fresh directory outside the target DB directory")
    report_cols, chunk_cols = columns(connection, "reports"), columns(connection, "chunks")
    if year_column not in report_cols or report_id_column not in report_cols or chunk_report_column not in chunk_cols:
        raise MigrationError("Split column missing; inspect the target schema and pass explicit column names")
    schemas = {}
    for table in ("reports", "chunks"):
        row = connection.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
        if not row or not row[0] or "CREATE VIRTUAL TABLE" in row[0].upper():
            raise MigrationError("Split requires ordinary reports/chunks tables")
        schemas[table] = row[0]
        if any(r[2] not in ("reports", "chunks") for r in connection.execute("PRAGMA foreign_key_list(" + quote(table) + ")")):
            raise MigrationError("Split schema references another table; a schema-specific plan is required")
    rid, cid = quote(report_id_column), quote(chunk_report_column)
    if connection.execute("SELECT 1 FROM reports WHERE " + rid + " IS NULL LIMIT 1").fetchone():
        raise MigrationError("Null report ID cannot be reconciled")
    if connection.execute("SELECT 1 FROM reports GROUP BY " + rid + " HAVING count(*) > 1 LIMIT 1").fetchone():
        raise MigrationError("Duplicate report IDs cannot be reconciled")
    orphans = connection.execute("SELECT count(*) FROM chunks c LEFT JOIN reports r ON c."
                                 + cid + "=r." + rid + " WHERE r." + rid + " IS NULL").fetchone()[0]
    if orphans:
        raise MigrationError("Orphan chunks prevent splitting: " + str(orphans))
    year_expr = "substr(CAST(r." + quote(year_column) + " AS TEXT),1,4)"
    years = [r[0] for r in connection.execute("SELECT DISTINCT " + year_expr + " FROM reports r ORDER BY 1")]
    if not years or any(not isinstance(y, str) or not re.fullmatch(r"[0-9]{4}", y) for y in years):
        raise MigrationError("Missing/invalid year; use a year or ISO date column with a four-digit prefix")
    budget = (database.stat().st_size
              + (database.with_name(database.name + "-wal").stat().st_size
                 if database.with_name(database.name + "-wal").exists() else 0)) * 2 + 64 * 1024 ** 2
    check_volume(probe(directory), budget)
    directory.mkdir(parents=True, exist_ok=False)
    result = {"scope": "reports/chunks ordinary tables only; other tables, FTS, explicit indexes, triggers and views excluded",
              "directory": str(directory), "years": [], "passed": False}
    for year in years:
        output = directory / ("reports-" + year + ".db")
        with output.open("xb"):
            pass
        dest = sqlite3.connect(output.as_uri() + "?mode=rw", uri=True)
        try:
            dest.execute("PRAGMA foreign_keys=ON")
            for table in ("reports", "chunks"):
                dest.execute(schemas[table])
            for table, cols, query in (
                    ("reports", report_cols, "SELECT r.* FROM reports r WHERE " + year_expr + "=?"),
                    ("chunks", chunk_cols, "SELECT c.* FROM chunks c JOIN reports r ON c." + cid
                     + "=r." + rid + " WHERE " + year_expr + "=?")):
                insert = ("INSERT INTO " + quote(table) + " (" + ",".join(map(quote, cols))
                          + ") VALUES (" + ",".join("?" for _ in cols) + ")")
                cursor = connection.execute(query, (year,))
                while True:
                    batch = cursor.fetchmany(1000)
                    if not batch:
                        break
                    dest.executemany(insert, batch)
            dest.commit()
            expected_reports = connection.execute("SELECT count(*) FROM reports r WHERE " + year_expr + "=?", (year,)).fetchone()[0]
            expected_chunks = connection.execute("SELECT count(*) FROM chunks c JOIN reports r ON c."
                                                  + cid + "=r." + rid + " WHERE " + year_expr + "=?", (year,)).fetchone()[0]
            checked = checks(dest, expected_reports, expected_chunks)
            checked["foreign_key_check"] = list(dest.execute("PRAGMA foreign_key_check"))
            if not checked["passed"] or checked["foreign_key_check"]:
                raise MigrationError("Split integrity/count reconciliation failed: " + year)
            result["years"].append({"year": year, "file": str(output), **checked})
        finally:
            dest.close()
    result["reports"] = sum(y["reports"] for y in result["years"])
    result["chunks"] = sum(y["chunks"] for y in result["years"])
    result["passed"] = (result["reports"] == connection.execute("SELECT count(*) FROM reports").fetchone()[0]
                        and result["chunks"] == connection.execute("SELECT count(*) FROM chunks").fetchone()[0])
    if not result["passed"]:
        raise MigrationError("Split totals do not reconcile")
    return result


def run_check(plan_path, database_relative, expected_reports, expected_chunks, *,
              checkpoint=False, split_dir=None, year_column=None,
              report_id_column=None, chunk_report_column=None, output=None, probe=volume_info):
    plan, source, target, work = load_plan(plan_path)
    identity = plan_id(plan)
    units = [u for u in plan["units"] if u["kind"] == "database" and u["paths"][0] == database_relative]
    if len(units) != 1:
        raise MigrationError("Database must be the main file of a planned reports.db three-file unit")
    if expected_reports < 0 or expected_chunks < 0:
        raise MigrationError("Expected counts must be nonnegative")
    if split_dir and not all((year_column, report_id_column, chunk_report_column)):
        raise MigrationError("Split requires all three explicit column arguments")
    database = tree_path(target, database_relative)
    output = writable_path(output or work / "db-check.json", source)
    if inside(output, target) or output.exists() or output.name in ("owner.json", "copy-receipt.json", "session.lock", "database-opened.json"):
        raise MigrationError("DB report requires a fresh output path outside the target tree")
    if json_read(work / "owner.json").get("plan_id") != identity:
        raise MigrationError("Work directory does not match plan")
    lock = work / "session.lock"
    if lock.is_symlink():
        raise MigrationError("Unexpected lock symlink")
    with lock.open("a+b") as lock_handle:
        try:
            fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise MigrationError("Another process holds this plan") from exc
        receipt = json_read(work / "copy-receipt.json")
        if receipt.get("status") != "VERIFIED" or receipt.get("plan_id") != identity:
            raise MigrationError("A successful copy receipt is required before opening SQLite")
        opened = work / "database-opened.json"
        if opened.exists():
            raise MigrationError("Target already opened by SQLite; use a fresh target/plan for another rehearsal")
        for relative in units[0]["paths"]:
            item = next(i for i in plan["files"] if i["path"] == relative)
            dest = tree_path(target, relative)
            src = tree_path(source, relative)
            if not matches(dest, item):
                raise MigrationError("Target triplet differs from verified manifest: " + relative)
            if os.path.samestat(dest.lstat(), src.lstat()):
                raise MigrationError("Target is a hard link to source; refusing SQLite")
        check_volume(probe(target), plan["wal_headroom_bytes"] + plan["reserve_bytes"])
        report = {"status": "CHECKING", "plan_id": identity, "target_database": str(database),
                  "started_at": timestamp(), "checkpoint_requested": checkpoint}
        # Durable gate before SQLite may update SHM. No later copy may mistake
        # these changed bytes for an interrupted byte-for-byte migration.
        json_write(opened, {"plan_id": identity, "database": database_relative, "at": timestamp()}, exclusive=True)
        json_write(output, report, exclusive=True)
        connection = None
        try:
            connection = sqlite3.connect(database.as_uri() + ("?mode=rw" if checkpoint else "?mode=ro"),
                                         uri=True, isolation_level=None, timeout=5)
            connection.execute("PRAGMA busy_timeout=5000")
            report["before"] = checks(connection, expected_reports, expected_chunks)
            if not report["before"]["passed"]:
                raise MigrationError("Integrity/count check failed; checkpoint and splitting not performed")
            if checkpoint:
                result = list(connection.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone())
                report["wal_checkpoint"] = {"busy": result[0], "log_frames": result[1], "checkpointed_frames": result[2]}
                wal = database.with_name(database.name + "-wal")
                if result[0] != 0 or (wal.exists() and wal.stat().st_size != 0):
                    raise MigrationError("WAL checkpoint incomplete/busy; keep source and target")
                report["after"] = checks(connection, expected_reports, expected_chunks)
                if not report["after"]["passed"]:
                    raise MigrationError("Post-checkpoint check failed")
            if split_dir:
                connection.execute("BEGIN")
                try:
                    report["split"] = split_years(connection, split_dir, source, database,
                                                   year_column=year_column, report_id_column=report_id_column,
                                                   chunk_report_column=chunk_report_column, probe=probe)
                finally:
                    connection.rollback()
            report.update(status="PASS", finished_at=timestamp())
        except BaseException as exc:
            report.update(status="FAIL", error=str(exc), finished_at=timestamp())
            raise
        finally:
            if connection is not None:
                connection.close()
            report["target_files_after_close"] = {
                relative: ({"bytes": tree_path(target, relative).stat().st_size,
                            "sha256": sha256(tree_path(target, relative))}
                           if tree_path(target, relative).exists() else None)
                for relative in units[0]["paths"]}
            json_write(output, report)
        return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("--database", required=True, help="Main DB path relative to target root")
    parser.add_argument("--expected-reports", required=True, type=int)
    parser.add_argument("--expected-chunks", required=True, type=int)
    parser.add_argument("--checkpoint", action="store_true")
    parser.add_argument("--split-by-year", type=Path)
    parser.add_argument("--year-column")
    parser.add_argument("--report-id-column")
    parser.add_argument("--chunk-report-column")
    parser.add_argument("--out", type=Path, help="Fresh report path; default <work>/db-check.json")
    args = parser.parse_args()
    try:
        result = run_check(args.plan, args.database, args.expected_reports, args.expected_chunks,
                           checkpoint=args.checkpoint, split_dir=args.split_by_year,
                           year_column=args.year_column, report_id_column=args.report_id_column,
                           chunk_report_column=args.chunk_report_column, output=args.out)
    except sqlite3.Error as exc:
        raise MigrationError("Target SQLite check failed: " + str(exc)) from exc
    print("%s: reports=%d chunks=%d checkpoint=%s split=%s" % (
        result["status"], result["before"]["reports"], result["before"]["chunks"],
        "after" in result, "split" in result))
    return 0


if __name__ == "__main__":
    raise SystemExit(cli_error(main))
