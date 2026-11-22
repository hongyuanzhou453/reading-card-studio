#!/usr/bin/env python3
"""Read-only access to the research library databases: legacy reports.db (D-012) and v2 (G-022).

Why this is safe on the FAT32 volume (see docs/reviews/研报库数据库核验_2026-10-21.md):
- The script re-executes itself under macOS `sandbox-exec` with a profile that denies every
  file write under /Volumes/NAMEZY. The kernel refuses writes to reports.db, -wal, -shm and
  rag_data/v2/*, so SQLite reads without changing anything: no checkpoint, no VACUUM, no new frames.
- Inside the sandbox it proves the sandbox is active (opening the target file for writing must fail
  with EPERM; nothing is written either way) before it opens any database.
- Legacy v1 is opened with `mode=ro` and `PRAGMA query_only=ON`; v2 delegates to `dbv2/v2db.py`
  (`immutable=1` read-only). `sql` / `v2-sql` accept only a single SELECT / WITH statement.
- Size and mtime (ns) of all tracked files are recorded before and after every run; any change
  (including newly created -wal / -shm files) fails the run with exit code 3.
- Report text is written only for institutions on the D-014 default list, and only under
  content/private/ (separate local git, never public). stdout carries counts, ids and metadata.

No model or API is called. Homebrew python3 is enough (standard library only).

Usage:
  python3 -B scripts/library/db_readonly.py stat
  python3 -B scripts/library/db_readonly.py schema
  python3 -B scripts/library/db_readonly.py sql "SELECT COUNT(*) FROM reports" ["SELECT ..."] [--max-rows 50]
  python3 -B scripts/library/db_readonly.py v2-stat
  python3 -B scripts/library/db_readonly.py v2-sql "SELECT COUNT(*) FROM reports" [--db meta] [--max-rows 50]
"""
from __future__ import annotations

import argparse
import importlib.util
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
V2_DIR = Path(os.environ.get("V2DB_DIR", str(LIB_ROOT / "rag_data" / "v2")))
V2_CODE_DIR = LIB_ROOT / "dbv2"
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


def volume_is_readonly_v2() -> bool:
    """True when the kernel refuses to open v2 meta.db for writing. Nothing is written either way."""
    meta = V2_DIR / "meta.db"
    try:
        fd = os.open(str(meta), os.O_RDWR)
    except PermissionError:
        return True
    os.close(fd)
    return False


def prove_sandbox_v2() -> None:
    if not volume_is_readonly_v2():
        raise SystemExit("sandbox is not active: refusing to open the v2 database")


def v2_file_state() -> dict[str, dict[str, int]]:
    """Snapshot every regular file in rag_data/v2/ so any edit or new -wal/-shm fails."""
    if not V2_DIR.is_dir():
        raise FileNotFoundError(f"v2 database directory not found: {V2_DIR}")
    out: dict[str, dict[str, int]] = {}
    for p in sorted(V2_DIR.iterdir()):
        if p.name.startswith("._") or not p.is_file():
            continue
        st = p.stat()
        out[p.name] = {"size": st.st_size, "mtime_ns": st.st_mtime_ns}
    if "meta.db" not in out:
        raise FileNotFoundError(f"meta.db not found under {V2_DIR}")
    return out


def load_v2db():
    """Load the library's dbv2/v2db.py read-only client without writing bytecode."""
    v2_script = V2_CODE_DIR / "v2db.py"
    if not v2_script.is_file():
        raise FileNotFoundError(f"v2db.py not found: {v2_script}")
    code_dir = str(V2_CODE_DIR)
    added = False
    if code_dir not in sys.path:
        sys.path.insert(0, code_dir)
        added = True
    try:
        spec = importlib.util.spec_from_file_location("_rtr_v2db", v2_script)
        if spec is None or spec.loader is None:
            raise ImportError(f"cannot load spec for {v2_script}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        if added and code_dir in sys.path:
            sys.path.remove(code_dir)


def open_v2_readonly(script: str | None = None):
    """Sandbox, prove the sandbox against v2 meta.db, snapshot files, and open v2db.V2."""
    if not sandboxed() and not volume_is_readonly_v2():
        reexec_in_sandbox(script)
    prove_sandbox_v2()
    before = v2_file_state()
    v2mod = load_v2db()
    try:
        v2 = v2mod.V2(str(V2_DIR))
    except TypeError:
        v2 = v2mod.V2()
    return v2, before


def finish_v2(v2, before: dict[str, dict[str, int]]) -> int:
    """Close v2 client (if closable) and verify every file under rag_data/v2/ is unchanged."""
    close = getattr(v2, "close", None)
    if callable(close):
        close()
    after = v2_file_state()
    if before != after:
        emit({"error": "library v2 database files changed", "before": before, "after": after})
        return 3
    emit({"files_unchanged": True, "files": after})
    return 0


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


def cmd_v2_stat(v2, a) -> None:
    emit(v2.stats())


def cmd_v2_sql(v2, a) -> None:
    for qi, query in enumerate(a.query):
        q = guard(query)
        cols, rows = v2.sql(q, db=a.db)
        emit({"query": qi + 1, "db": a.db})
        for i, row in enumerate(rows):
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
    sub.add_parser("v2-stat", help="read-only stats from rag_data/v2 via dbv2/v2db.py")
    q2 = sub.add_parser("v2-sql", help="read-only SELECT/WITH against rag_data/v2 via dbv2/v2db.py")
    q2.add_argument("query", nargs="+", help="one or more SELECT/WITH statements")
    q2.add_argument("--db", default="meta", help="v2 target database: meta, facts, or shard name (default: meta)")
    q2.add_argument("--max-rows", type=int, default=50)
    a = ap.parse_args()

    if a.cmd == "stat":
        emit(file_state())
        return 0
    if a.cmd in ("v2-stat", "v2-sql"):
        v2, before = open_v2_readonly(__file__)
        try:
            {"v2-stat": cmd_v2_stat, "v2-sql": cmd_v2_sql}[a.cmd](v2, a)
        except BaseException:
            close = getattr(v2, "close", None)
            if callable(close):
                close()
            raise
        return finish_v2(v2, before)
    con, before = open_readonly(__file__)
    try:
        {"schema": cmd_schema, "sql": cmd_sql}[a.cmd](con, a)
    except BaseException:
        con.close()
        raise
    return finish(con, before)


if __name__ == "__main__":
    sys.exit(main())
