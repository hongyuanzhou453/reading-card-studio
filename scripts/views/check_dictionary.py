#!/usr/bin/env python3
"""Check the entity table and the factor dictionary (Z-002).

    python3 -B scripts/views/check_dictionary.py            # both
    python3 -B scripts/views/check_dictionary.py factors    # dictionary only
    python3 -B scripts/views/check_dictionary.py entities   # entity table only

Factor dictionary (content/private/views/factor_dictionary_v1.json):
  * the canonical list equals factor_canon.py (only Claude changes it);
  * every factor name used in the bank factor tables and view rows is either an alias
    or listed as unmapped, never both; aliases point to a canonical id and give a basis;
  * unmapped <= 10 % of names; warns when one canonical factor takes > 30 % of names.
Entity table (content/private/views/entities.json):
  * unique ids, catalog patterns compile and match catalog rows, listed lessons,
    factor files and series folders exist; reports rows matched by two companies.
"""
from __future__ import annotations

import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from factor_canon import IDS  # noqa: E402
from list_factor_names import collect  # noqa: E402

DICT = Path("content/private/views/factor_dictionary_v1.json")
ENT = Path("content/private/views/entities.json")
CATALOG = Path("content/private/library/catalog_v1_1/catalog.sqlite")
LESSON_FILES = ["content/shelf/*.json", "content/private/shelf/*.json", "content/lessons/*.json",
                "content/private/lessons/*.json", "content/private/close_reading/*.json"]


def shares_words(basis: str, source: str) -> bool:
    """True when the basis quotes a 2-character piece of the factor name or its examples."""
    b = re.sub(r"\s+", "", basis or "")
    src = re.sub(r"\s+", "", source or "")
    return any(src[i:i + 2] in b for i in range(len(src) - 1))


def check_factors() -> tuple[list[str], list[str]]:
    err, warn = [], []
    d = json.loads(DICT.read_text(encoding="utf-8"))
    canon = {c["id"] for c in d.get("canonical", [])}
    if canon != IDS:
        err.append(f"canonical list differs from factor_canon.py: extra {sorted(canon - IDS)}, missing {sorted(IDS - canon)}")
    aliases, unmapped = d.get("aliases", {}), d.get("unmapped", {})
    names = collect()
    for n in names:
        if n in aliases and n in unmapped:
            err.append(f"{n!r}: both alias and unmapped")
        elif n not in aliases and n not in unmapped:
            err.append(f"{n!r}: not mapped yet")
    for n, a in aliases.items():
        if n not in names:
            warn.append(f"alias {n!r} is not used in any factor table (stale?)")
        if not isinstance(a, dict) or a.get("to") not in IDS:
            err.append(f"alias {n!r}: 'to' must be one of the canonical ids")
        elif len((a.get("basis") or "").strip()) < 4:
            err.append(f"alias {n!r}: basis missing (say which words in the name, scope or note decided it)")
        elif n in names and not shares_words(a["basis"], n + " ".join(names[n]["examples"])):
            err.append(f"alias {n!r}: basis must quote at least two characters from the name or its examples")
    for n, reason in unmapped.items():
        if len((reason or "").strip()) < 4:
            err.append(f"unmapped {n!r}: give a reason")
    if names:
        share = len([n for n in names if n in unmapped]) / len(names)
        if share > 0.10:
            err.append(f"unmapped share {share:.0%} > 10%")
        cnt = Counter(a.get("to") for a in aliases.values() if isinstance(a, dict))
        for cid, k in cnt.most_common(3):
            if k / len(names) > 0.30:
                warn.append(f"{cid} takes {k} names ({k/len(names):.0%}); check it is not a catch-all")
        mapped = sum(1 for n in names if n in aliases)
        print(f"factors: {len(names)} names, {mapped} mapped, {len([n for n in names if n in unmapped])} unmapped; "
              f"top canonical: {cnt.most_common(5)}")
    return err, warn


def lesson_ids() -> set[str]:
    ids = set()
    for pat in LESSON_FILES:
        for f in Path(".").glob(pat):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            if isinstance(d, dict):
                for l in d.get("lessons", []) or []:
                    if l.get("id"):
                        ids.add(l["id"])
                if d.get("id"):
                    ids.add(d["id"])
    return ids


def check_entities() -> tuple[list[str], list[str]]:
    err, warn = [], []
    d = json.loads(ENT.read_text(encoding="utf-8"))
    ents = d.get("entities", [])
    ids = [e.get("id") for e in ents]
    for i, k in Counter(ids).items():
        if k > 1:
            err.append(f"duplicate entity id {i}")
    known_lessons = lesson_ids()
    rows = []
    if CATALOG.exists():
        con = sqlite3.connect(f"file:{CATALOG}?mode=ro", uri=True)
        rows = con.execute("select filepath, company_name, filename from catalog").fetchall()
    hits_by_row: dict[str, set[str]] = {}
    for e in ents:
        tag = e.get("id")
        for p in e.get("peers", []):
            if p not in ids:
                err.append(f"{tag}: peer {p} is not an entity")
        for l in e.get("lessons", []):
            if l not in known_lessons:
                err.append(f"{tag}: lesson {l} not found in shelf, lesson or close-reading files")
        for f in e.get("factor_files", []):
            if not Path(f).exists():
                err.append(f"{tag}: factor file {f} not found")
        for s in e.get("series_dirs", []):
            if not (Path("content/private/series/投行变脸") / s).exists():
                err.append(f"{tag}: series folder {s} not found")
        pat = e.get("catalog_regex")
        if e.get("type") == "company" and not pat:
            warn.append(f"{tag}: company without catalog_regex")
        if pat and rows:
            try:
                rx = re.compile(pat, re.I)
            except re.error as ex:
                err.append(f"{tag}: catalog_regex does not compile: {ex}")
                continue
            n = 0
            for rid, cname, fname in rows:
                if rx.search(cname or "") or rx.search(fname or ""):
                    n += 1
                    hits_by_row.setdefault(rid, set()).add(tag)
            if n == 0:
                warn.append(f"{tag}: catalog_regex matches no catalog row")
            e["_hits"] = n
    if rows:
        clash = Counter(tuple(sorted(v)) for v in hits_by_row.values() if len(v) > 1)
        for combo, k in clash.most_common(8):
            warn.append(f"{k} catalog rows match {' + '.join(combo)} (check the patterns, or it is a multi-company report)")
        print("entities:", len(ents), "; catalog hits:", {e['id']: e.get('_hits') for e in ents if e.get('_hits') is not None})
    else:
        warn.append("catalog not found; patterns not checked")
    return err, warn


def main(argv: list[str]) -> int:
    which = argv[0] if argv else "all"
    err, warn = [], []
    if which in ("all", "factors") and DICT.exists():
        e, w = check_factors(); err += e; warn += w
    elif which in ("all", "factors"):
        err.append(f"{DICT} missing: run scripts/views/list_factor_names.py first")
    if which in ("all", "entities"):
        e, w = check_entities(); err += e; warn += w
    for x in err[:200]:
        print("✗", x)
    if len(err) > 200:
        print(f"✗ … and {len(err) - 200} more")
    for x in warn:
        print("⚠", x)
    print(f"\n{len(err)} error(s), {len(warn)} warning(s)")
    return 1 if err else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
