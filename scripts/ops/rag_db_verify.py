#!/usr/bin/env python3
"""Read-only verification of the research-library SQLite database (rag_data/reports.db).

Never opens the source database with SQLite. It copies reports.db, -wal and -shm together into a
destination directory (md5-checked per 256 MiB segment, resumable), then checks the COPY read-only.

Steps (each run stops before --budget seconds, so it fits short shells; rerun to continue):
  python3 scripts/ops/rag_db_verify.py copy    --src /Volumes/NAMEZY/外资研报/rag_data --dst ~/rag_db_copy
  python3 scripts/ops/rag_db_verify.py check   --dst ~/rag_db_copy        # quick_check + per-table integrity_check + counts
  python3 scripts/ops/rag_db_verify.py headers --src /Volumes/NAMEZY/外资研报/rag_data   # header vs file size of every *.db

The destination must NOT be FAT32 (4 GiB file limit). Checking needs about 6.5 GB free.
To consolidate the WAL on a proper volume after a successful check, open the copy read-write there and run
`PRAGMA wal_checkpoint(TRUNCATE);` followed by `PRAGMA integrity_check;` — do this only on the copy.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import struct
import sys
import time
from pathlib import Path

FILES = ["reports.db", "reports.db-wal", "reports.db-shm"]
BLOCK = 16 * 1024 * 1024
SEGMENT = 256 * 1024 * 1024


def _state_path(dst: Path) -> Path:
    return dst / "verify_state.json"


def _load_state(dst: Path) -> dict:
    p = _state_path(dst)
    return json.loads(p.read_text()) if p.exists() else {"file": 0, "offset": 0, "segments": [], "src_stat": {}, "checks": {}}


def _save_state(dst: Path, st: dict) -> None:
    _state_path(dst).write_text(json.dumps(st, ensure_ascii=False, indent=1))


def cmd_copy(src: Path, dst: Path, budget: float) -> int:
    dst.mkdir(parents=True, exist_ok=True)
    st = _load_state(dst)
    if not st["src_stat"]:
        for name in FILES:
            s = (src / name).stat()
            st["src_stat"][name] = [s.st_size, int(s.st_mtime)]
    t0 = time.time()
    while st["file"] < len(FILES) and time.time() - t0 < budget:
        name = FILES[st["file"]]
        size = (src / name).stat().st_size
        if st["offset"] >= size:
            st["file"] += 1
            st["offset"] = 0
            continue
        length = min(SEGMENT, size - st["offset"])
        h_src = hashlib.md5()
        out_path = dst / name
        with open(src / name, "rb") as fi, open(out_path, "r+b" if out_path.exists() else "wb") as fo:
            fi.seek(st["offset"])
            fo.seek(st["offset"])
            left = length
            while left:
                block = fi.read(min(BLOCK, left))
                if not block:
                    raise SystemExit(f"short read: {name} at {st['offset']}")
                h_src.update(block)
                fo.write(block)
                left -= len(block)
            fo.flush()
            os.fsync(fo.fileno())
        h_dst = hashlib.md5()
        with open(out_path, "rb") as fv:
            fv.seek(st["offset"])
            left = length
            while left:
                block = fv.read(min(BLOCK, left))
                h_dst.update(block)
                left -= len(block)
        ok = h_src.hexdigest() == h_dst.hexdigest()
        st["segments"].append([name, st["offset"], length, h_src.hexdigest(), ok])
        if not ok:
            _save_state(dst, st)
            raise SystemExit(f"MISMATCH {name} at {st['offset']}")
        st["offset"] += length
    unchanged = all([(src / n).stat().st_size, int((src / n).stat().st_mtime)] == v for n, v in st["src_stat"].items())
    st["source_unchanged"] = unchanged
    _save_state(dst, st)
    done = sum(s[2] for s in st["segments"])
    total = sum(v[0] for v in st["src_stat"].values())
    print(json.dumps({"copied_gb": round(done / 1e9, 2), "total_gb": round(total / 1e9, 2), "complete": st["file"] >= len(FILES),
                      "segments": len(st["segments"]), "all_segments_ok": all(s[4] for s in st["segments"]),
                      "source_unchanged": unchanged}, ensure_ascii=False))
    return 0


def cmd_check(dst: Path, budget: float) -> int:
    st = _load_state(dst)
    if st.get("file", 0) < len(FILES):
        raise SystemExit("copy not complete; run the copy step first")
    con = sqlite3.connect(f"file:{dst / 'reports.db'}?mode=ro", uri=True)
    checks = st.setdefault("checks", {})
    if "counts" not in checks:
        checks["page_count"] = con.execute("pragma page_count").fetchone()[0]
        checks["counts"] = {t: con.execute(f'select count(*) from "{t}"').fetchone()[0] for t in ("reports", "chunks")}
    t_start = time.time()

    def run(label: str, sql: str) -> None:
        t0 = time.time()
        con.set_progress_handler(lambda: 1 if time.time() - t0 > max(budget - 10, 30) else 0, 100000)
        try:
            rows = [r[0] for r in con.execute(sql).fetchall()][:20]
            checks[label] = {"result": rows, "seconds": round(time.time() - t0, 1)}
        except sqlite3.OperationalError as exc:
            checks[label] = {"error": str(exc), "seconds": round(time.time() - t0, 1)}
        _save_state(dst, st)

    if "quick_check" not in checks or "error" in checks["quick_check"]:
        run("quick_check", "pragma quick_check")
    tables = [r[0] for r in con.execute("select name from sqlite_master where type='table' and sql not like 'CREATE VIRTUAL%' order by name")]
    for t in tables:
        label = f"integrity_check:{t}"
        if label in checks and "error" not in checks[label]:
            continue
        if time.time() - t_start > budget * 0.3:
            break
        run(label, f'pragma integrity_check("{t}")')
    pending = [t for t in tables if f"integrity_check:{t}" not in checks or "error" in checks[f"integrity_check:{t}"]]
    print(json.dumps({"checks": checks, "pending_tables": pending}, ensure_ascii=False))
    return 0


def cmd_headers(src: Path) -> int:
    rows = []
    for p in sorted(src.glob("*.db")):
        if p.name.startswith("._"):
            continue
        with open(p, "rb") as fh:
            head = fh.read(100)
        size = p.stat().st_size
        page_size = struct.unpack(">H", head[16:18])[0]
        page_size = 65536 if page_size == 1 else page_size
        if not head.startswith(b"SQLite format 3\x00") or page_size == 0:
            rows.append({"file": p.name, "size": size, "status": "header missing or zeroed"})
            continue
        change, pages, valid = (struct.unpack(">I", head[o:o + 4])[0] for o in (24, 28, 92))
        file_pages = size // page_size
        status = "ok" if change != valid or pages <= file_pages else "truncated: header pages > file pages"
        rows.append({"file": p.name, "size": size, "header_pages": pages, "file_pages": file_pages, "status": status,
                     "wal_bytes": (p.with_name(p.name + "-wal").stat().st_size if p.with_name(p.name + "-wal").exists() else None)})
    print(json.dumps(rows, ensure_ascii=False, indent=1))
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["copy", "check", "headers"])
    ap.add_argument("--src", type=Path, default=Path("/Volumes/NAMEZY/外资研报/rag_data"))
    ap.add_argument("--dst", type=Path, default=Path.home() / "rag_db_copy")
    ap.add_argument("--budget", type=float, default=150.0, help="seconds per run (rerun to continue)")
    a = ap.parse_args(argv)
    if a.step == "copy":
        return cmd_copy(a.src.expanduser(), a.dst.expanduser(), a.budget)
    if a.step == "check":
        return cmd_check(a.dst.expanduser(), a.budget)
    return cmd_headers(a.src.expanduser())


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
