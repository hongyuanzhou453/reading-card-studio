#!/usr/bin/env python3
"""Expression statistics over the whole research database (C-008).

Reads reports.full_text read-only through db_readonly (sandbox-exec denies writes on the external
volume; mode=ro; file size and mtime are compared before and after). For every report with text it
keeps the first 30,000 characters (to stay clear of the disclosure pages at the end), splits them
into sentences, drops disclosure boilerplate and table rows with the rules of phrase_mine.py, and
counts in how many reports each candidate phrase appears: overall, by bank, by year, in
single-stock versus industry or macro reports, and on the front page (first 6,000 characters).

Candidates: the phrases R010 mined from 1,956 sampled reports (phrase_stats.tsv), the expression
bank bank_v1.json, and a short list of phrases the lessons use. Regex "signals" count teaching
patterns such as to [new] from [old] versus from [old] to [new], percentage point versus bp, and
how each bank names its price target.

Deterministic: no model or API. Only phrases and counts are written, to content/private/library/
(db_phrase_stats.json and .tsv). No sentence, file name or report id leaves this script.

Usage:
  python3 -B scripts/library/db_phrase_stats.py [--source v2|v1] [--workers 6] [--limit 0] [--out-dir PATH]
"""
from __future__ import annotations

import argparse
import collections
import json
import re
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import db_readonly as D  # noqa: E402
from phrase_mine import DISC, PLACE, SENT, TOKEN, norm_token  # noqa: E402
sys.path[:] = [x for x in sys.path if x != str(D.LIB_ROOT)]  # phrase_mine adds the library root; keep it off the path

PRIVATE = D.PRIVATE / "library"
HEAD_CHARS = 30_000
FRONT_CHARS = 6_000

LESSON_PHRASES = """price target|price objective|target price|fair value|we expect|we now expect|we believe|we think|we see|
we estimate|in our view|we maintain|we reiterate|we raise|we lower|we cut|in line with|ahead of consensus|below consensus|
above consensus|ahead of our|below our|in line with consensus|beat consensus|missed consensus|percentage point|percentage points|
basis points|on the back of|partially offset by|offset by|driven by|due to|owing to|led by|supported by|headwind|headwinds|
tailwind|tailwinds|remains elevated|remain elevated|at a modest pace|at a solid pace|would be expected to|in the absence of|
data dependent|dot plot|median dot|risks are skewed|skewed to the upside|skewed to the downside|base case|bull case|bear case|
our estimate|our estimates|street estimates|consensus estimates|guidance|raised its guidance|raises guidance|reiterated its guidance|
comparable sales|comp sales|same-store sales|operating margin|gross margin|advance estimate|seasonally adjusted|
not adjusted for|percent change|rate cut|rate cuts|rate hike|rate hikes|the committee|target range|federal funds rate|
labor market|core inflation|the fed|upside risk|downside risk|upside risks|downside risks|key takeaways|bottom line|
what's new|investment thesis|market share|tariff|tariffs|constant currency|top end of|e-commerce""".replace("\n", "")

SIGNALS = {
    "to_new_from_old": r"\bto\s+[$€£¥]?\d[\d,]*(?:\.\d+)?\s?(?:%|bps?|x|bn|mn|m|tn|k)?\s+from\s+[$€£¥]?\d",
    "from_old_to_new": r"\bfrom\s+[$€£¥]?\d[\d,]*(?:\.\d+)?\s?(?:%|bps?|x|bn|mn|m|tn|k)?\s+to\s+[$€£¥]?\d",
    "percentage_point": r"\bpercentage[- ]points?\b|\bppts?\b|\d\s?pp\b",
    "basis_points": r"\b\d+(?:\.\d+)?\s?bps?\b|\bbasis[- ]points?\b",
    "yoy": r"\by/y\b|\byoy\b|\byear[- ]over[- ]year\b|\byear[- ]on[- ]year\b",
    "qoq": r"\bq/q\b|\bqoq\b|\bquarter[- ]over[- ]quarter\b|\bquarter[- ]on[- ]quarter\b",
    "annualized": r"\bannuali[sz]ed\b|\bsaar\b|\bat an annual rate\b",
    "vs_consensus": r"\b(?:above|below|ahead of|in line with|vs\.?|versus|beat|beats|missed|misses)\s+(?:the\s+)?(?:street|consensus)\b",
    "vs_our_estimate": r"\b(?:above|below|ahead of|in line with|vs\.?|versus|beat|beats|missed|misses)\s+our\s+(?:estimates?|forecasts?|expectations?)\b",
    "vs_guidance": r"\b(?:above|below|ahead of|in line with|vs\.?|versus|top end of|high end of|low end of)\s+(?:the\s+|its\s+|their\s+|management'?s?\s+)?guidance\b",
    "name_price_target": r"\bprice targets?\b",
    "name_price_objective": r"\bprice objectives?\b",
    "name_target_price": r"\btarget prices?\b",
    "name_fair_value": r"\bfair values?\b",
    "we_expect": r"\bwe (?:now )?expect\b",
    "we_believe": r"\bwe believe\b",
    "we_think": r"\bwe think\b",
    "likely": r"\blikely\b",
    "driven_by": r"\bdriven by\b",
    "due_to": r"\bdue to\b",
    "on_the_back_of": r"\bon the back of\b",
}
SIG = {k: re.compile(v, re.I) for k, v in SIGNALS.items()}


def toks_of(text: str) -> list[str]:
    return [norm_token(m) for m in TOKEN.finditer(text)]


def load_candidates() -> list[tuple[str, ...]]:
    cands: dict[tuple[str, ...], None] = {}
    tsv = PRIVATE / "phrase_stats.tsv"
    if tsv.exists():
        for line in tsv.read_text(encoding="utf-8").splitlines()[1:]:
            ph = line.split("\t", 1)[0].strip()
            if ph:
                cands[tuple(ph.split())] = None
    bank = D.REPO / "content" / "expressions" / "bank_v1.json"
    extra = LESSON_PHRASES.split("|")
    if bank.exists():
        for e in json.loads(bank.read_text(encoding="utf-8"))["entries"]:
            for alt in e["phrase"].split(" / "):
                if re.search(r"\[(?:new|old|start|end)\]", alt):
                    continue
                extra.append(alt.replace("[x]%", "5%").replace("[x]", "5"))
    for ph in extra:
        t = tuple(toks_of(ph.strip()))
        if len(t) >= 1:
            cands[t] = None
    return [c for c in cands if 1 <= len(c) <= 6]


def init(cands):
    global CAND, BY_N
    CAND = {c: i for i, c in enumerate(cands)}
    BY_N = collections.defaultdict(set)
    for c in cands:
        BY_N[len(c)].add(c)


def doc_hits(text: str):
    """Candidate ids present in the text, and in its front part; signal names present."""
    head = text[:HEAD_CHARS]
    hits, front, kept_chars = set(), set(), []
    pos = 0
    for s in SENT.split(head):
        start = head.find(s, pos) if s else pos
        pos = start + len(s) if start >= 0 else pos
        if not s or DISC.search(s):
            continue
        toks = toks_of(s)
        if len(toks) < 3 or sum(t in PLACE or t.startswith(("#", "$#", "€#", "£#", "¥#")) for t in toks) / len(toks) >= 0.4:
            continue
        kept_chars.append(s)
        found = set()
        for n, cs in BY_N.items():
            if len(toks) < n:
                continue
            grams = set(zip(*(toks[i:] for i in range(n)))) if n > 1 else {(t,) for t in toks}
            for g in grams & cs:
                found.add(CAND[g])
        hits |= found
        if 0 <= start < FRONT_CHARS:
            front |= found
    clean = " ".join(kept_chars)
    sig = {k for k, rx in SIG.items() if rx.search(clean)}
    return hits, front, sig, len(clean)


def work(row):
    rid, broker, year, is_image, is_industry, tier, text = row
    hits, front, sig, n = doc_hits(text or "")
    return broker, year, is_image, is_industry, tier, hits, front, sig, n


def rows_v1(con, limit: int):
    q = ("SELECT id, broker, year, is_image_pdf, is_industry_report, substr(full_text, 1, ?) FROM reports "
         "WHERE text_length > 1000 AND broker != '' AND broker != '未知券商'")
    if limit:
        q += f" LIMIT {int(limit)}"
    for rid, broker, year, is_image, is_industry, text in con.execute(q, (HEAD_CHARS,)):
        yield rid, broker, str(year or ""), int(bool(is_image)), int(bool(is_industry)), "image" if is_image else "text", text


def rows_v2(v2, limit: int):
    """Iterate canonical unique-text reports (text_id = id) from v2 meta.db + shard chunks."""
    q = (
        "SELECT id, broker, year, date, tier, is_industry_report FROM reports "
        "WHERE text_id = id AND text_chars > 1000 AND broker != '' AND broker != '未知券商' "
        "ORDER BY text_shard, id"
    )
    if limit:
        q += f" LIMIT {int(limit)}"
    _cols, meta_rows = v2.sql(q, db="meta")
    for rid, broker, year, dt, tier, is_industry in meta_rows:
        text = (v2.text(rid) or "")[:HEAD_CHARS]
        yr = str(year or "") or (str(dt)[:4] if dt else "")
        tier_s = str(tier or "unknown")
        yield rid, broker, yr, int(tier_s == "image"), int(bool(is_industry)), tier_s, text


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=("v2", "v1"), default="v2", help="database version to scan (default: v2)")
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--limit", type=int, default=0, help="for a quick trial run")
    ap.add_argument("--min-chars", type=int, default=800, help="cleaned characters a report needs to count")
    ap.add_argument("--out-dir", type=Path, default=PRIVATE, help="output directory for json/tsv stats")
    a = ap.parse_args()
    ro_check = D.volume_is_readonly_v2 if a.source == "v2" else D.volume_is_readonly
    if not D.sandboxed() and not ro_check():
        D.reexec_in_sandbox(__file__)  # before any worker starts: every process runs inside the sandbox
    cands = load_candidates()
    use_pool = a.workers > 1
    if use_pool:
        pool = Pool(a.workers, initializer=init, initargs=(cands,))  # start workers before touching the database
    else:
        pool = None
        init(cands)
    if a.source == "v2":
        handle, before = D.open_v2_readonly(__file__)
        row_iter = rows_v2(handle, a.limit)
        finish_fn = D.finish_v2
    else:
        handle, before = D.open_readonly(__file__)
        row_iter = rows_v1(handle, a.limit)
        finish_fn = D.finish
    t0 = time.time()
    N = 0
    df = collections.Counter(); fr = collections.Counter()
    by_b = collections.defaultdict(collections.Counter); by_y = collections.defaultdict(collections.Counter)
    by_k = collections.defaultdict(collections.Counter)
    sig = collections.Counter(); sig_b = collections.defaultdict(collections.Counter)
    docs_b = collections.Counter(); docs_y = collections.Counter(); docs_k = collections.Counter()
    docs_t = collections.Counter(); img = 0
    try:
        results = pool.imap_unordered(work, row_iter, chunksize=8) if pool is not None else map(work, row_iter)
        for broker, year, is_image, is_industry, tier, hits, front, s, n in results:
            if n < a.min_chars:
                continue
            N += 1
            kind = "industry_or_macro" if is_industry else "single_stock"
            docs_b[broker] += 1; docs_y[year] += 1; docs_k[kind] += 1; docs_t[tier] += 1; img += bool(is_image)
            df.update(hits); fr.update(front)
            for h in hits:
                by_b[h][broker] += 1; by_y[h][year] += 1; by_k[h][kind] += 1
            sig.update(s)
            for k in s:
                sig_b[k][broker] += 1
            if N % 2000 == 0:
                print(f"{N} reports, {time.time() - t0:.0f}s", flush=True)
    except BaseException:
        if pool is not None:
            pool.terminate(); pool.join()
        finish_fn(handle, before)
        raise
    if pool is not None:
        pool.close(); pool.join()
    code = finish_fn(handle, before)
    denom = max(1, N)
    out = {
        "schema": f"library/db_phrase_stats/{a.source}", "source": a.source,
        "method": __doc__.split("\n\n")[0],
        "generated_seconds": round(time.time() - t0), "head_chars": HEAD_CHARS, "front_chars": FRONT_CHARS,
        "reports": N, "image_pdf_reports": img, "reports_by_tier": dict(docs_t.most_common()),
        "reports_by_bank": dict(docs_b.most_common()),
        "reports_by_year": dict(sorted(docs_y.items())), "reports_by_kind": dict(docs_k), "candidates": len(cands),
        "phrases": [], "signals": {},
    }
    for c, i in sorted(((c, CAND_i) for CAND_i, c in enumerate(cands)), key=lambda x: -df[x[1]]):
        d = df[i]
        if not d:
            continue
        bb = by_b[i]
        out["phrases"].append({
            "phrase": " ".join(c), "df": d, "share": round(d / denom, 4), "front_share": round(fr[i] / denom, 4),
            "banks": len(bb), "max_bank_share": round(max(bb.values()) / d, 3),
            "by_bank_share": {b: round(bb[b] / docs_b[b], 4) for b in docs_b if docs_b[b] >= 100},
            "by_year": dict(sorted(by_y[i].items())), "by_kind_share": {k: round(by_k[i][k] / docs_k[k], 4) for k in docs_k},
        })
    for k in SIGNALS:
        out["signals"][k] = {"df": sig[k], "share": round(sig[k] / denom, 4),
                             "by_bank_share": {b: round(sig_b[k][b] / docs_b[b], 4) for b in docs_b if docs_b[b] >= 100}}
    out_dir = Path(a.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "db_phrase_stats.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    with (out_dir / "db_phrase_stats.tsv").open("w", encoding="utf-8") as f:
        f.write("phrase\tdf\tshare\tfront_share\tbanks\tmax_bank_share\tsingle_stock_share\tindustry_or_macro_share\n")
        for p in out["phrases"]:
            ks = p["by_kind_share"]
            f.write(f"{p['phrase']}\t{p['df']}\t{p['share']}\t{p['front_share']}\t{p['banks']}\t{p['max_bank_share']}\t"
                    f"{ks.get('single_stock', '')}\t{ks.get('industry_or_macro', '')}\n")
    print(json.dumps({"source": a.source, "reports": N, "phrases_with_hits": len(out["phrases"]),
                      "seconds": out["generated_seconds"],
                      "signals": {k: v["share"] for k, v in out["signals"].items()}}, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(main())
