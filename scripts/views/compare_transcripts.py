#!/usr/bin/env python3
"""Compare two transcripts of the same audio (acceptance of a new engine, spot checks).

    python3 -B scripts/views/compare_transcripts.py GOLD.json CANDIDATE.json
    python3 -B scripts/views/compare_transcripts.py GOLD.json CANDIDATE.json --window 0 600 --min-sim 0.85
    python3 -B scripts/views/compare_transcripts.py GOLD.json CANDIDATE.json --terms auto --json

Text is compared after zh_norm.norm (numbers, case, punctuation, filler syllables), so 二零二七年
and 2027年 count as the same and 呃/嗯/啊 do not count. The two texts are aligned in 3-minute windows (characters carry times interpolated
inside their sentence), which keeps the run fast and works whatever the segment lengths are.

Reports
  similarity     2·matched / (chars_a + chars_b), like difflib's ratio
  drift          time difference between aligned characters (median and 90th percentile)
  term recall    with --terms: how many occurrences of key terms in A are also in B
                 (auto = hot words of the item's company plus general finance terms)
PASS when similarity ≥ --min-sim (default 0.90) and median drift ≤ --max-drift (default 2.0 s).
Exit code 1 on FAIL.
"""
from __future__ import annotations

import argparse
import bisect
import difflib
import json
import statistics
import sys

from zh_norm import char_times, norm

WIN_S = 180.0
PAD_S = 20.0


def load(path: str, window: tuple[float, float] | None) -> dict:
    t = json.load(open(path, encoding="utf-8"))
    s = t["sentences"]
    if window:
        a, b = window[0] * 1000, window[1] * 1000
        s = [x for x in s if x["end_ms"] >= a and x["start_ms"] <= b]
    t["sentences"] = s
    return t


def align(ta: str, tma: list[float], tb: str, tmb: list[float]) -> tuple[int, list[float]]:
    """Matched character count and drift samples (seconds), aligning window by window."""
    if not ta or not tb:
        return 0, []
    matched, drifts = 0, []
    t0, t_end = tma[0], tma[-1]
    while t0 <= t_end:
        t1 = t0 + WIN_S
        ia, ja = bisect.bisect_left(tma, t0), bisect.bisect_left(tma, t1)
        ib, jb = bisect.bisect_left(tmb, t0 - PAD_S), bisect.bisect_left(tmb, t1 + PAD_S)
        if ja > ia and jb > ib:
            sm = difflib.SequenceMatcher(None, ta[ia:ja], tb[ib:jb], autojunk=False)
            for blk in sm.get_matching_blocks():
                matched += blk.size
                if blk.size >= 4:
                    for d in range(0, blk.size, 8):
                        drifts.append(abs(tma[ia + blk.a + d] - tmb[ib + blk.b + d]))
        t0 = t1
    return matched, drifts


def term_list(spec: str, item_id: str | None) -> list[str]:
    if spec != "auto":
        return [x.strip() for x in spec.split(",") if x.strip()]
    from tx_common import BASE_HOTWORDS, ENTITY_HOTWORDS
    entity = (item_id or "").split("-")[1] if item_id and item_id.count("-") >= 2 else ""
    extra = "毛利率 营收 利润 指引 估值 市盈率 目标价 资本开支 自由现金流 同比 环比 季度 美联储 降息 关税 AI"
    seen, out = set(), []
    for w in (ENTITY_HOTWORDS.get(entity, "") + " " + BASE_HOTWORDS + " " + extra).split():
        if w not in seen and len(norm(w)) >= 2:
            seen.add(w)
            out.append(w)
    return out


def term_recall(terms: list[str], ta: str, tb: str) -> dict:
    hit = total = 0
    missing = {}
    for w in terms:
        n = norm(w)
        ca, cb = ta.count(n), tb.count(n)
        if ca:
            total += ca
            hit += min(ca, cb)
            if cb < ca:
                missing[w] = f"{cb}/{ca}"
    return {"recall": round(hit / total, 3) if total else None, "occurrences": total, "short": missing}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("a", help="reference (gold) transcript")
    ap.add_argument("b", help="candidate transcript")
    ap.add_argument("--window", nargs=2, type=float, metavar=("START_S", "END_S"))
    ap.add_argument("--min-sim", type=float, default=0.90)
    ap.add_argument("--max-drift", type=float, default=2.0)
    ap.add_argument("--terms", default=None, help="auto, or a comma list of terms")
    ap.add_argument("--raw", action="store_true", help="keep numerals and fillers as written (old behaviour)")
    ap.add_argument("--json", action="store_true", help="print only the JSON line")
    x = ap.parse_args()
    w = tuple(x.window) if x.window else None
    A, B = load(x.a, w), load(x.b, w)
    ta, tma = char_times(A["sentences"], digits=not x.raw, fillers=not x.raw)
    tb, tmb = char_times(B["sentences"], digits=not x.raw, fillers=not x.raw)
    matched, drifts = align(ta, tma, tb, tmb)
    sim = 2 * matched / (len(ta) + len(tb)) if (ta or tb) else 1.0
    med = statistics.median(drifts) if drifts else None
    p90 = statistics.quantiles(drifts, n=10)[-1] if len(drifts) >= 10 else (max(drifts) if drifts else None)
    res = {"a": A.get("model_tag"), "b": B.get("model_tag"), "chars_a": len(ta), "chars_b": len(tb),
           "similarity": round(sim, 3), "drift_samples": len(drifts),
           "median_drift_s": None if med is None else round(med, 2),
           "p90_drift_s": None if p90 is None else round(p90, 2)}
    if x.terms:
        res["terms"] = term_recall(term_list(x.terms, A.get("id")), ta, tb)
    ok = sim >= x.min_sim and (med is None or med <= x.max_drift)
    res["verdict"] = "PASS" if ok else "FAIL"
    print(json.dumps(res, ensure_ascii=False))
    if not x.json:
        print(res["verdict"])
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
