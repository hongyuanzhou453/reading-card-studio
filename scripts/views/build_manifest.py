#!/usr/bin/env python3
"""Build the manifest of 智润 lecture audio for the buy-side views pipeline.

Reads the 智润 folder (read only) and writes content/private/views/manifest.json.
Run from the English repo root:

    python3 -B scripts/views/build_manifest.py            # write manifest
    python3 -B scripts/views/build_manifest.py --dry-run  # print summary only

The 智润 folder defaults to /Volumes/NAMEZY/智润; override with --zhirun-root or
the ZHIRUN_ROOT environment variable (e.g. after moving drives).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SCHEMA = "zhirun-manifest/v1"
DEFAULT_ROOT = os.environ.get("ZHIRUN_ROOT", "/Volumes/NAMEZY/智润")
OUT = Path("content/private/views/manifest.json")
MAPPING_REL = "tools/video_report_mapping.json"
AUDIO_DIRS = ("智润（微信付费视频）", "智润（基本知识）")

# report-code prefix in 智润 report filenames -> (id root, entity, group)
PREFIXES = [
    (r"^美光(\d+)", "MU-", "MU", "company"),
    (r"^Meta(\d+)", "META-", "META", "company"),
    (r"^微软(\d+)", "MSFT-", "MSFT", "company"),
    (r"^Google(\d+)", "GOOGL-", "GOOGL", "company"),
    (r"^LULU(\d+)", "LULU-", "LULU", "company"),
    (r"^UNH(\d+)", "UNH-", "UNH", "company"),
    (r"^英特尔(\d+)", "INTC-", "INTC", "company"),
    (r"^台积电(\d+)", "TSM-", "TSM", "company"),
    (r"^ORCL(\d+)", "ORCL-", "ORCL", "company"),
    (r"^NOW(\d+)", "NOW-", "NOW", "company"),
    (r"^ADBE(\d+)", "ADBE-", "ADBE", "company"),
    (r"^PYPL(\d+)", "PYPL-", "PYPL", "company"),
    (r"^ONON(\d+)", "ONON-", "ONON", "company"),
    (r"^ALAB(\d+)", "ALAB-", "ALAB", "company"),
    (r"^STZ(\d+)", "STZ-", "STZ", "company"),
    (r"^DPZ(\d+)", "DPZ-", "DPZ", "company"),
    (r"^EL(\d+)", "EL-", "EL", "company"),
    (r"^NVDA(\d+)", "NVDA-", "NVDA", "company"),
    (r"^TSLA(\d+)", "TSLA-", "TSLA", "company"),
    (r"^AICOURSE(\d+)", "AI-COURSE", "AI", "theme"),
    (r"^AI_BASIC(\d+)", "AI-BASIC", "AI", "basics"),
    (r"^加餐(\d+)", "MKT-", "MKT", "market"),
    (r"^MACRO_ADD(\d+)", "MACRO-ADD", "MACRO", "basics"),
    (r"^MACRO(\d+)", "MACRO-", "MACRO", "basics"),
    (r"^VALUE_ADD(\d+)", "VALUE-ADD", "VALUE", "basics"),
    (r"^VALUE(\d+)", "VALUE-", "VALUE", "basics"),
    (r"^METHOD_ADD(\d+)", "METHOD-ADD", "METHOD", "basics"),
    (r"^QUANT_ADD(\d+)", "QUANT-ADD", "QUANT", "basics"),
    (r"^TRAIN_QA(\d+)", "TRAIN-QA", "TRAIN", "basics"),
    (r"^TRAIN_MINT(\d+)", "TRAIN-MINT", "TRAIN", "basics"),
    (r"^COURSE_FAQ(\d+)", "TRAIN-FAQ", "TRAIN", "basics"),
]

# 加餐 episodes that are mainly about one company (from their titles; confirm after transcription)
MKT_MENTIONS = {
    "ZR-MKT-01": ["ONON"],
    "ZR-MKT-02": ["OXY"],
    "ZR-MKT-04": ["UNH"],
}

# companies whose foreign-bank reports are well covered in the library (2025-09 .. 2026-09)
P1_ENTITIES = {"MU", "META", "MSFT", "GOOGL", "NVDA", "TSM", "INTC", "ORCL", "ADBE", "NOW", "LULU", "TSLA", "AI"}
P1_EXTRA_IDS = {"ZR-MKT-05", "ZR-MKT-06", "ZR-MKT-07"}  # AI cycle / capex commentary

DATE_HINTS = [
    re.compile(r"20\d\d年\d{1,2}月(?:\d{1,2}日)?"),
    re.compile(r"20\d\d\.\d{1,2}(?:\.\d{1,2})?"),
    re.compile(r"(?<![\d年])\d{1,2}月\d{1,2}日"),
]


def ffprobe_duration(path: Path) -> float | None:
    exe = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    try:
        out = subprocess.run(
            [exe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=60,
        ).stdout.strip()
        return round(float(out), 3)
    except Exception:
        return None


def fingerprint(path: Path) -> str:
    """sha256 over size + first MiB + last MiB (fast identity check, not a full hash)."""
    size = path.stat().st_size
    h = hashlib.sha256(str(size).encode())
    with path.open("rb") as f:
        h.update(f.read(1 << 20))
        if size > (2 << 20):
            f.seek(-(1 << 20), os.SEEK_END)
            h.update(f.read(1 << 20))
    return "fp1:" + h.hexdigest()[:32]


def code_to_id(report_filename: str) -> tuple[str, str, str] | None:
    for pat, root, entity, group in PREFIXES:
        m = re.match(pat, report_filename)
        if m:
            return f"ZR-{root}{int(m.group(1)):02d}", entity, group
    return None


def priority(item: dict) -> str:
    if item["group"] == "basics":
        return "P3"
    if item["entity"] in P1_ENTITIES or item["id"] in P1_EXTRA_IDS:
        return "P1"
    return "P2"


def build(root: Path) -> dict:
    mapping_path = root / MAPPING_REL
    mapping = json.loads(mapping_path.read_text(encoding="utf-8")) if mapping_path.exists() else {}
    # video stem (relative, no extension) -> report filenames
    by_stem: dict[str, list[str]] = {}
    for rec in mapping.values():
        stem = os.path.splitext(rec.get("video_rel", ""))[0]
        by_stem.setdefault(stem, []).append(rec.get("report_filename", ""))

    items, problems = [], []
    audio_files = []
    for d in AUDIO_DIRS:
        base = root / d
        if not base.exists():
            problems.append(f"missing folder: {d}")
            continue
        for p in sorted(base.rglob("*.mp3")):
            if p.name.startswith("._"):
                continue
            audio_files.append(p)

    for p in audio_files:
        rel = p.relative_to(root).as_posix()
        stem = os.path.splitext(rel)[0]
        reports = [r for r in by_stem.get(stem, []) if r]
        coded = None
        for r in sorted(reports, key=len):
            coded = code_to_id(r)
            if coded:
                break
        video = Path(stem + ".mp4")
        fp = fingerprint(p)
        item = {
            "id": None,
            "entity": None,
            "group": None,
            "mentions": [],
            "audio_rel": rel,
            "video_rel": video.as_posix() if (root / video).exists() else None,
            "title_zh": p.stem.replace("_xWT111", "").replace("_xWT156", "")[:120],
            "duration_s": ffprobe_duration(p),
            "bytes": p.stat().st_size,
            "fingerprint": fp,
            "zhirun_reports": sorted(reports),
            "downloaded_on": dt.date.fromtimestamp(p.stat().st_mtime).isoformat(),
            "date_hints": sorted({m.group(0) for rx in DATE_HINTS for m in rx.finditer(p.stem)}),
            "recorded_at": None,
            "recorded_at_basis": None,
            "duplicate_of": None,
            "priority": None,
        }
        if coded:
            item["id"], item["entity"], item["group"] = coded
        items.append(item)

    # identical audio (same fingerprint): keep the coded file, mark the others as duplicates
    groups: dict[str, list[dict]] = {}
    for item in items:
        groups.setdefault(item["fingerprint"], []).append(item)
    for members in groups.values():
        if len(members) < 2:
            continue
        canon = next((m for m in members if m["id"]), members[0])
        for m in members:
            if m is canon:
                continue
            m["duplicate_of"] = canon["id"]
            m["entity"], m["group"] = canon["entity"], canon["group"]
            m["id"] = (canon["id"] or "ZR-UNMAPPED") + "-DUP" + m["fingerprint"][4:8]
    for item in items:
        if not item["id"]:
            item["id"] = "ZR-UNMAPPED-" + item["fingerprint"][4:12]
            item["entity"], item["group"] = "UNKNOWN", "unmapped"
            problems.append(f"no zhirun report code for {item['audio_rel']}")
    for item in items:
        item["mentions"] = MKT_MENTIONS.get(item["id"], [])
        item["priority"] = "SKIP" if item["duplicate_of"] else priority(item)

    ids = [i["id"] for i in items]
    dup_ids = sorted({i for i in ids if ids.count(i) > 1})
    if dup_ids:
        problems.append(f"duplicate ids: {dup_ids}")
    items.sort(key=lambda x: (x["priority"], x["id"]))
    return {
        "schema": SCHEMA,
        "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "zhirun_root": str(root),
        "counts": {
            "audio_files": len(items),
            "unique": sum(1 for i in items if i["priority"] != "SKIP"),
            "by_priority": {k: sum(1 for i in items if i["priority"] == k) for k in ("P1", "P2", "P3", "SKIP")},
            "hours": round(sum((i["duration_s"] or 0) for i in items if i["priority"] != "SKIP") / 3600, 2),
        },
        "problems": problems,
        "items": items,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--zhirun-root", default=DEFAULT_ROOT)
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--record-root", default=None,
                    help="root path to record in the manifest when scanning through a different mount point")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    root = Path(a.zhirun_root)
    if not root.exists():
        print(f"智润 folder not found: {root} (set --zhirun-root or ZHIRUN_ROOT)", file=sys.stderr)
        return 2
    m = build(root)
    if a.record_root:
        m["zhirun_root"] = a.record_root
    print(json.dumps(m["counts"], ensure_ascii=False))
    for p in m["problems"]:
        print("problem:", p)
    if a.dry_run:
        return 0
    out = Path(a.out)
    if out.exists():
        old = json.loads(out.read_text(encoding="utf-8"))
        keep = {i["id"]: i for i in old.get("items", [])}
        for i in m["items"]:  # keep human-confirmed recording dates across rebuilds
            prev = keep.get(i["id"])
            if prev and prev.get("recorded_at"):
                i["recorded_at"], i["recorded_at_basis"] = prev["recorded_at"], prev.get("recorded_at_basis")
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(m, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, out)
    print("wrote", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
