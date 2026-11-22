#!/usr/bin/env python3
"""Mechanical checks for buy-side view rows (zhirun-views/v1).

    python3 -B scripts/views/check_views.py                 # every file in content/private/views/rows/
    python3 -B scripts/views/check_views.py ZR-MU-01        # selected video ids

What is checked (spec: docs/specs/view_v1.md):
  * fields, enums, unique ids, the video is in the manifest and has a transcript;
  * anchor_zh appears verbatim (ignoring spaces and punctuation) in the transcript
    sentences that overlap [t_start_ms - 5 s, t_end_ms + 5 s];
  * timestamps lie inside the audio; claim_zh is a paraphrase (<= 60 chars,
    shares at most 12 consecutive characters with the anchor);
  * two_edges rows carry a condition; verified rows say who verified them.
Exit code 1 when any error is found.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path("content/private/views")
MANIFEST = ROOT / "manifest.json"
ROWS = ROOT / "rows"
TRANSCRIPTS = ROOT / "transcripts"
ENTITIES = ROOT / "entities.json"

POLARITY = {"tailwind", "headwind", "two_edges", "neutral", "easing", "manageable"}
ATTRIBUTION = {"own_view", "reported_sell_side", "reported_market", "reported_expert", "reported_management", "scenario"}
STANCE = {"thesis", "debate", "risk", "method"}
STATUS = {"draft", "verified"}
REQUIRED = ["id", "video_id", "entity", "factor", "scope", "polarity", "attribution", "horizon",
            "t_start_ms", "t_end_ms", "anchor_zh", "claim_zh", "stance", "status"]
FALLBACK_ENTITIES = {"MU", "META", "MSFT", "GOOGL", "NVDA", "TSM", "INTC", "ORCL", "ADBE", "NOW", "LULU",
                     "TSLA", "UNH", "PYPL", "ONON", "ALAB", "STZ", "DPZ", "EL", "OXY", "MEMORY", "AI", "MKT",
                     "MACRO", "SK-HYNIX", "SAMSUNG"}
WINDOW_MS = 5000
PUNCT = re.compile(r"[\s，。、？！：；“”‘’（）《》【】…—\-,.?!:;\"'()\[\]]+")
TRAP = re.compile(r"^T(0[1-9]|1[0-9]|20)$")


def norm(s: str) -> str:
    return PUNCT.sub("", s or "")


def lcs_len(a: str, b: str) -> int:
    """Length of the longest common substring (small strings only)."""
    best = 0
    prev = [0] * (len(b) + 1)
    for ca in a:
        cur = [0] * (len(b) + 1)
        for j, cb in enumerate(b, 1):
            if ca == cb:
                cur[j] = prev[j - 1] + 1
                best = max(best, cur[j])
        prev = cur
    return best


def window_text(sentences: list[dict], a: int, b: int) -> str:
    return "".join(s["text"] for s in sentences if s["end_ms"] >= a - WINDOW_MS and s["start_ms"] <= b + WINDOW_MS)


def check_file(path: Path, manifest: dict, entities: set[str]) -> tuple[list[str], list[str], int]:
    err, warn = [], []
    d = json.loads(path.read_text(encoding="utf-8"))
    if d.get("schema") != "zhirun-views/v1":
        err.append("schema is not zhirun-views/v1")
    vid = d.get("video_id") or path.stem
    item = manifest.get(vid)
    if not item:
        return err + [f"video_id {vid} not in manifest"], warn, 0
    tpath = TRANSCRIPTS / f"{vid}.json"
    if not tpath.exists():
        return err + [f"no transcript for {vid}"], warn, 0
    t = json.loads(tpath.read_text(encoding="utf-8"))
    sents = t.get("sentences") or []
    dur_ms = int((item.get("duration_s") or 0) * 1000)
    rows = d.get("rows") or []
    if not rows:
        warn.append("no rows")
    seen = set()
    for r in rows:
        rid = r.get("id", "?")
        tag = f"{rid}:"
        for k in REQUIRED:
            if r.get(k) in (None, ""):
                err.append(f"{tag} missing {k}")
        if rid in seen:
            err.append(f"{tag} duplicate id")
        seen.add(rid)
        if not str(rid).startswith(vid + "-V"):
            err.append(f"{tag} id must start with {vid}-V")
        if r.get("video_id") != vid:
            err.append(f"{tag} video_id differs from file")
        if r.get("entity") not in entities:
            err.append(f"{tag} unknown entity {r.get('entity')!r}")
        if r.get("polarity") not in POLARITY:
            err.append(f"{tag} polarity {r.get('polarity')!r} not in {sorted(POLARITY)}")
        if r.get("attribution") not in ATTRIBUTION:
            err.append(f"{tag} attribution {r.get('attribution')!r} not in {sorted(ATTRIBUTION)}")
        if r.get("stance") not in STANCE:
            err.append(f"{tag} stance {r.get('stance')!r} not in {sorted(STANCE)}")
        if r.get("status") not in STATUS:
            err.append(f"{tag} status {r.get('status')!r} not in {sorted(STATUS)}")
        if r.get("polarity") == "two_edges" and not (r.get("condition_zh") or "").strip():
            err.append(f"{tag} two_edges needs condition_zh")
        if r.get("status") == "verified" and not (r.get("verified_by") or "").strip():
            err.append(f"{tag} verified rows need verified_by")
        a, b = r.get("t_start_ms"), r.get("t_end_ms")
        if not isinstance(a, int) or not isinstance(b, int) or a > b:
            err.append(f"{tag} bad t_start_ms/t_end_ms")
            continue
        if dur_ms and b > dur_ms + 3000:
            err.append(f"{tag} t_end_ms {b} beyond audio length {dur_ms}")
        if b - a > 180000:
            warn.append(f"{tag} span longer than 3 minutes")
        anchor = norm(r.get("anchor_zh", ""))
        if not (6 <= len(anchor) <= 40):
            err.append(f"{tag} anchor_zh must be 6-40 characters (now {len(anchor)})")
        elif anchor not in norm(window_text(sents, a, b)):
            err.append(f"{tag} anchor_zh not found verbatim in the transcript between {a/1000:.0f}s and {b/1000:.0f}s")
        claim = r.get("claim_zh", "")
        if len(norm(claim)) > 60:
            err.append(f"{tag} claim_zh longer than 60 characters")
        if anchor and lcs_len(norm(claim), anchor) > 12:
            err.append(f"{tag} claim_zh copies more than 12 consecutive characters of the anchor; paraphrase it")
        for tp in r.get("traps") or []:
            if not TRAP.match(tp):
                err.append(f"{tag} trap code {tp!r} not T01-T20")
        terms = r.get("en_terms") or []
        if len(terms) > 6:
            err.append(f"{tag} more than 6 en_terms")
        for term in terms:
            if not re.fullmatch(r"[A-Za-z0-9 ./&%'()-]{2,40}", term):
                err.append(f"{tag} en_term {term!r} is not a short English term")
    return err, warn, len(rows)


def main(argv: list[str]) -> int:
    manifest = {i["id"]: i for i in json.loads(MANIFEST.read_text(encoding="utf-8"))["items"]}
    entities = FALLBACK_ENTITIES
    if ENTITIES.exists():
        entities = {e["id"] for e in json.loads(ENTITIES.read_text(encoding="utf-8")).get("entities", [])} or entities
    files = sorted(ROWS.glob("*.json")) if not argv else [ROWS / f"{x}.json" for x in argv]
    total_err = total_rows = 0
    for f in files:
        if not f.exists():
            print(f"✗ {f.stem}: file not found")
            total_err += 1
            continue
        err, warn, n = check_file(f, manifest, entities)
        total_rows += n
        print(f"{'✗' if err else ('⚠' if warn else '✓')} {f.stem}: {n} rows")
        for e in err:
            print("   ✗", e)
        for w in warn:
            print("   ⚠", w)
        total_err += len(err)
    print(f"\n{len(files)} file(s), {total_rows} rows, {total_err} error(s)")
    return 1 if total_err else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
