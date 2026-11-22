#!/usr/bin/env python3
"""Mechanical checks for 智润 transcripts (zhirun-transcript/v1), whichever engine made them.

    python3 -B scripts/views/check_transcripts.py            # all canonical transcripts
    python3 -B scripts/views/check_transcripts.py ZR-MU-01   # selected ids
    python3 -B scripts/views/check_transcripts.py --alt      # comparison copies in transcripts/alt/
    python3 -B scripts/views/check_transcripts.py path/to/file.json

Accepted engines (model_tag): funasr:… (gold pilot), gemini:… (transcribe_gemini.py),
dashscope:… (transcribe_dashscope.py), import:<tool> (import_transcript.py).
Errors (✗) mean the file must be redone; warnings (⚠) are for a human to look at.
Exit code 1 when any error is found. Reads only content/private/views/.
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

import tx_common as tx
from zh_norm import plain

# Thresholds (Mandarin lecture speech). Tuned on the ZR-MU-01..03 pilot.
MIN_CHARS_PER_MIN = 120
MAX_CHARS_PER_MIN = 420
MIN_SPEECH_COVERAGE = 0.55     # share of the audio covered by sentence spans
MAX_GAP_S_WARN = 120           # silence or music longer than this is flagged
END_TOLERANCE_MS = 3000
COARSE_WARN_S = 20             # median sentence longer than this: paragraph-level timing
COARSE_ERR_S = 120             # too coarse to anchor view rows


def check_one(t: dict, item: dict | None) -> tuple[list[str], list[str], dict]:
    err, warn = [], []
    if t.get("schema") != tx.SCHEMA:
        err.append("schema is not zhirun-transcript/v1")
    if item is None:
        err.append("id not in manifest")
        return err, warn, {}
    if t.get("fingerprint") != item["fingerprint"]:
        err.append("fingerprint differs from manifest (audio changed or wrong file)")
    tag = t.get("model_tag") or ""
    if not tx.accepted_tag(tag):
        err.append(f"model_tag {tag!r} is not funasr:/gemini:/dashscope:/import:")
    if not tag.startswith("funasr:") and not isinstance(t.get("engine"), dict):
        err.append("cloud or imported transcript without an engine record")
    if t.get("timing") == "segment-llm":
        warn.append("timestamps written by a general language model: check drift against a gold transcript")
    if tag.startswith("import:"):
        warn.append("imported export: the recording is asserted by id, not measured; coverage and rate are the check")
    s = t.get("sentences") or []
    if not s:
        err.append("no sentences")
        return err, warn, {}
    dur_ms = int((item.get("duration_s") or 0) * 1000)
    win = t.get("window")
    lo, hi = (int(win[0] * 1000), int(win[1] * 1000)) if win else (0, dur_ms)
    span_ms = hi - lo
    prev_start, covered, max_gap, prev_end, empty = -1, 0, 0, lo, 0
    for k, x in enumerate(s):
        a, b, txt = x.get("start_ms"), x.get("end_ms"), x.get("text", "")
        if not isinstance(a, int) or not isinstance(b, int) or a >= b:
            err.append(f"sentence {k}: bad timestamps {a}..{b}")
            continue
        if a < prev_start:
            err.append(f"sentence {k}: starts before sentence {k - 1}")
        if dur_ms and b > dur_ms + END_TOLERANCE_MS:
            err.append(f"sentence {k}: ends at {b / 1000:.0f}s, after the audio ends ({dur_ms / 1000:.0f}s)")
        if win and (a < lo - END_TOLERANCE_MS or b > hi + END_TOLERANCE_MS):
            err.append(f"sentence {k}: {a / 1000:.0f}-{b / 1000:.0f}s outside the window {win}")
        if len(plain(txt)) == 0:
            empty += 1
        covered += b - a
        max_gap = max(max_gap, a - prev_end)
        prev_start, prev_end = a, max(prev_end, b)
    if len(err) > 20:
        err = err[:20] + [f"... {len(err) - 20} more"]
    med = statistics.median((x["end_ms"] - x["start_ms"]) / 1000 for x in s if x.get("end_ms", 0) > x.get("start_ms", 0)) \
        if s else 0
    if med > COARSE_ERR_S:
        err.append(f"median segment {med:.0f}s: too coarse to anchor view rows (need timestamps every ≤{COARSE_ERR_S}s)")
    elif med > COARSE_WARN_S:
        warn.append(f"median segment {med:.0f}s: paragraph-level timing, view rows get wide spans")
    if span_ms > 0:
        cov = covered / span_ms
        cpm = sum(len(plain(x.get("text", ""))) for x in s) / (span_ms / 60000)
        tail_gap = hi - prev_end
        if cov < MIN_SPEECH_COVERAGE:
            err.append(f"speech coverage {cov:.0%} < {MIN_SPEECH_COVERAGE:.0%} (missing audio?)")
        if not (MIN_CHARS_PER_MIN <= cpm <= MAX_CHARS_PER_MIN):
            err.append(f"{cpm:.0f} chars/min outside {MIN_CHARS_PER_MIN}-{MAX_CHARS_PER_MIN}")
        if max(max_gap, tail_gap) / 1000 > MAX_GAP_S_WARN:
            warn.append(f"longest silent gap {max(max_gap, tail_gap) / 1000:.0f}s")
    else:
        cov = cpm = None
        warn.append("manifest has no duration; coverage not checked")
    if empty > 0.1 * len(s):
        warn.append(f"{empty} sentences without any words (music or silence transcribed as punctuation)")
    stats = {"engine": tag.split(":")[0], "sentences": len(s), "median_s": round(med, 1),
             "coverage": round(cov, 3) if cov is not None else None,
             "chars_per_min": round(cpm) if cpm is not None else None, "max_gap_s": round(max_gap / 1000)}
    if win:
        stats["window"] = win
    return err, warn, stats


def main(argv: list[str]) -> int:
    manifest = tx.load_manifest()
    by_id = {i["id"]: i for i in manifest["items"]}
    alt = "--alt" in argv
    args = [x for x in argv if x != "--alt"]
    folder = tx.ALT_DIR if alt else tx.TX_DIR
    if args:
        files = [Path(x) if x.endswith(".json") else folder / f"{x}.json" for x in args]
    else:
        files = sorted(folder.glob("*.json"))
    n_err = 0
    for f in files:
        if not f.exists():
            print(f"✗ {f}: no transcript file")
            n_err += 1
            continue
        t = json.loads(f.read_text(encoding="utf-8"))
        err, warn, st = check_one(t, by_id.get(t.get("id") or f.stem.split(".")[0]))
        mark = "✗" if err else ("⚠" if warn else "✓")
        print(f"{mark} {f.name if alt or args else f.stem} {json.dumps(st, ensure_ascii=False)}")
        for e in err:
            print("   ✗", e)
        for w in warn:
            print("   ⚠", w)
        n_err += bool(err)
    todo = [i["id"] for i in manifest["items"] if i["priority"] != "SKIP" and not tx.is_done(i)]
    print(f"\nchecked {len(files)} file(s); {n_err} with errors; {len(todo)} manifest item(s) without a canonical transcript")
    return 1 if n_err else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
