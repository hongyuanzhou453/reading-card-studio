#!/usr/bin/env python3
"""List every factor name used in the bank factor tables and view rows (input for Z-002).

    python3 -B scripts/views/list_factor_names.py

Writes tmp/zhipu/Z-002/factor_names.tsv (name, rows, files, two examples of scope and
note) and, if it does not exist yet, seeds content/private/views/factor_dictionary_v1.json
with the canonical factors from factor_canon.py and empty aliases.
"""
from __future__ import annotations

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from factor_canon import CANON  # noqa: E402

SERIES = Path("content/private/series/投行变脸")
ROWS = Path("content/private/views/rows")
DICT = Path("content/private/views/factor_dictionary_v1.json")
OUT = Path("tmp/zhipu/Z-002/factor_names.tsv")


def collect() -> dict[str, dict]:
    names: dict[str, dict] = defaultdict(lambda: {"rows": 0, "files": set(), "examples": []})
    for f in sorted(SERIES.rglob("factors.json")):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for r in d.get("factors", []):
            n = (r.get("factor") or "").strip()
            if not n:
                continue
            e = names[n]
            e["rows"] += 1
            e["files"].add(f.parent.relative_to(SERIES).as_posix())
            if len(e["examples"]) < 2:
                e["examples"].append(f"{r.get('scope') or ''} | {(r.get('note') or r.get('anchor') or '')[:40]}")
    for f in sorted(ROWS.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for r in d.get("rows", []):
            n = (r.get("factor") or "").strip()
            if not n:
                continue
            e = names[n]
            e["rows"] += 1
            e["files"].add("views/" + f.stem)
            if len(e["examples"]) < 2:
                e["examples"].append(f"{r.get('scope') or ''} | {(r.get('claim_zh') or '')[:40]}")
    return names


def main() -> int:
    names = collect()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t")
        w.writerow(["name", "rows", "files", "example_1", "example_2"])
        for n, e in sorted(names.items(), key=lambda kv: (-kv[1]["rows"], kv[0])):
            ex = e["examples"] + ["", ""]
            w.writerow([n, e["rows"], ";".join(sorted(e["files"])), ex[0], ex[1]])
    print(f"{len(names)} distinct factor names, {sum(e['rows'] for e in names.values())} rows -> {OUT}")
    if not DICT.exists():
        DICT.parent.mkdir(parents=True, exist_ok=True)
        seed = {
            "schema": "factor-dictionary/v1",
            "canonical": [{"id": i, "zh": zh, "includes": inc, "excludes": exc} for i, zh, inc, exc in CANON],
            "aliases": {},
            "unmapped": {},
        }
        DICT.write_text(json.dumps(seed, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("seeded", DICT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
