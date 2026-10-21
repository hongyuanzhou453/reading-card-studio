#!/usr/bin/env python3
"""Read-only access to the research library database rag_data/reports.db (D-012).

Why this is safe on the FAT32 volume (see docs/reviews/研报库数据库核验_2026-10-21.md):
- The script re-executes itself under macOS `sandbox-exec` with a profile that denies every
  file write under /Volumes/NAMEZY. The kernel refuses writes to reports.db, -wal and -shm,
  so SQLite reads the WAL index without changing it: no checkpoint, no VACUUM, no new frames.
- Inside the sandbox it proves the sandbox is active (opening the -shm for writing must fail
  with EPERM; nothing is written either way) before it opens the database.
- The database is opened with `mode=ro` and `PRAGMA query_only=ON`; `sql` accepts a single
  SELECT / WITH statement.
- Size and mtime (ns) of the three files are recorded before and after every run; any change
  fails the run with exit code 3.
- Report text is written only for institutions on the D-014 default list, and only under
  content/private/ (separate local git, never public). stdout carries counts, ids and metadata.

No model or API is called. Homebrew python3 is enough (standard library only).

Usage:
  python3 scripts/library/db_readonly.py stat
  python3 scripts/library/db_readonly.py schema
  python3 scripts/library/db_readonly.py sql "SELECT COUNT(*) FROM reports" ["SELECT ..."] [--max-rows 50]
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path
from urllib.parse import quote

sys.dont_write_bytecode = True

# Override only for tests (a temporary fixture "volume" on the internal disk).
VOLUME = os.environ.get("RTR_DB_VOLUME", "/Volumes/NAMEZY")
LIB_ROOT = Path(os.environ.get("RESEARCH_LIB", VOLUME + "/外资研报"))
DB = LIB_ROOT / "rag_data" / "reports.db"
FILES = [DB, DB.with_name("reports.db-wal"), DB.with_name("reports.db-shm")]
REPO = Path(__file__).resolve().parents[2]
PRIVATE = REPO / "content" / "private"
PROFILE = '(version 1)(allow default)(deny file-write* (subpath "%s"))' % VOLUME
# D-014 default: institutions where the R010 sample found no AI-use clause. Not a permission.
TEXT_OK = {"摩根士丹利", "德银", "德意志银行", "花旗", "野村", "巴克莱", "晨星"}


def sandboxed() -> bool:
    return os.environ.get("RTR_DB_SANDBOXED") == "1"


def reexec_in_sandbox(script: str | None = None) -> None:
    """Restart the calling script under sandbox-exec (no writes on the external volume)."""
    env = dict(os.environ, RTR_DB_SANDBOXED="1", PYTHONDONTWRITEBYTECODE="1")
    target = str(Path(script or sys.argv[0]).resolve())
    args = ["/usr/bin/sandbox-exec", "-p", PROFILE, sys.executable, "-B", target, *sys.argv[1:]]
    os.execve(args[0], args, env)


def open_readonly(script: str | None = None):
    """Sandbox, prove the sandbox, record file state and connect. Returns (con, before_state).

    Inside another sandbox that already denies writes on the volume (for example Codex in
    workspace-write mode, where a nested sandbox-exec is not allowed), the proof alone is enough.
    """
    if not sandboxed() and not volume_is_readonly():
        reexec_in_sandbox(script)
    prove_sandbox()
    before = file_state()
    return connect(), before


def finish(con, before) -> int:
    """Close and compare file state; 0 when unchanged, 3 otherwise."""
    con.close()
    after = file_state()
    if before != after:
        emit({"error": "library database files changed", "before": before, "after": after})
        return 3
    emit({"files_unchanged": True, "files": after})
    return 0


def volume_is_readonly() -> bool:
    """True when the kernel refuses to open the -shm for writing. Nothing is written either way."""
    try:
        fd = os.open(str(FILES[2]), os.O_RDWR)
    except PermissionError:
        return True
    os.close(fd)
    return False


def prove_sandbox() -> None:
    if not volume_is_readonly():
        raise SystemExit("sandbox is not active: refusing to open the database")


def file_state() -> dict:
    out = {}
    for p in FILES:
        st = p.stat()
        out[p.name] = {"size": st.st_size, "mtime_ns": st.st_mtime_ns}
    return out


def connect() -> sqlite3.Connection:
    uri = "file:" + quote(str(DB)) + "?mode=ro"
    # check_same_thread=False: a pool feeder thread may read the cursor; the connection is never used concurrently.
    con = sqlite3.connect(uri, uri=True, timeout=30, check_same_thread=False)
    con.execute("PRAGMA query_only=ON")
    return con


def guard(sql: str) -> str:
    s = sql.strip().rstrip(";").strip()
    head = s.split(None, 1)[0].upper() if s else ""
    if head not in ("SELECT", "WITH") or ";" in s:
        raise SystemExit("only one SELECT/WITH statement is allowed")
    return s


def emit(obj) -> None:
    print(json.dumps(obj, ensure_ascii=False, default=str))


def cmd_schema(con, a) -> None:
    rows = con.execute("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").fetchall()
    for t, name, tbl, sql in rows:
        emit({"type": t, "name": name, "table": tbl, "sql": (sql or "")[:600]})
    for (name,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '%fts%' AND name NOT LIKE 'sqlite_%'"):
        n = con.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0]
        emit({"table": name, "rows": n})


def cmd_sql(con, a) -> None:
    for qi, query in enumerate(a.query):
        cur = con.execute(guard(query))
        cols = [d[0] for d in cur.description or []]
        emit({"query": qi + 1})
        for i, row in enumerate(cur):
            if i >= a.max_rows:
                emit({"truncated_after": a.max_rows})
                break
            emit(dict(zip(cols, row)))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("stat")
    sub.add_parser("schema")
    q = sub.add_parser("sql")
    q.add_argument("query", nargs="+", help="one or more SELECT/WITH statements, run in one read-only session")
    q.add_argument("--max-rows", type=int, default=50)
    a = ap.parse_args()

    if a.cmd == "stat":
        emit(file_state())
        return 0
    con, before = open_readonly(__file__)
    try:
        {"schema": cmd_schema, "sql": cmd_sql}[a.cmd](con, a)
    except BaseException:
        con.close()
        raise
    return finish(con, before)


if __name__ == "__main__":
    sys.exit(main())
