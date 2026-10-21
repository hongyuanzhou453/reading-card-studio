"""Expression statistics: which 2-6 word phrases recur across banks' research notes.

Deterministic; runs on this computer and calls no model or API.
Reads the first three pages of a broker-stratified sample of English reports through the library's own
clean-text extractor (it drops disclaimers, contact blocks and page furniture), counts in how many reports each
phrase appears and at how many banks, and keeps phrases that recur across banks.
Only phrases and counts leave this script: no sentences, no file names.
Usage: /opt/anaconda3/bin/python3 scripts/library/phrase_mine.py [--per-broker 200] [--min-df 25]
Writes content/private/library/phrase_stats.json and phrase_stats.tsv (internal: counts stay private).
"""
from __future__ import annotations

import argparse
import collections
import random
import re
import signal
import sys
import time
from multiprocessing import Pool

from libcommon import LIB_ROOT, PRIVATE_DIR, Timeout, _alarm, language, load_meta, page_texts, pdf_path, write_json

sys.path.insert(0, str(LIB_ROOT))

PERIOD = r"(?:[1-4]Q|[12]H|Q[1-4]|H[12]|FY|CY|F)'?\d{2,4}E?"
TOKEN = re.compile(
    r"(?P<period>\b" + PERIOD + r"\b)"
    r"|(?P<ratio>\b[A-Za-z]{1,3}/[A-Za-z]{1,3}\b)"
    r"|(?P<num>[$€£¥]?\d[\d,]*(?:\.\d+)?(?:%|bps?|x|bn|mn|m|k|tn)?\b%?)"
    r"|(?P<word>[A-Za-z]+(?:['’][A-Za-z]+)*(?:-[A-Za-z]+)*)"
    r"|(?P<sym>[%$&])", re.I)
MONTHS = set("""jan feb mar apr jun jul aug sep sept oct nov dec january february march april may june july august september
october november december am pm hkt edt est gmt bst cet jst sgt mon tue wed thu fri monday tuesday wednesday thursday friday""".split()) - {"may"}
PLACE = {"#", "<period>", "<date>"}
DISC = re.compile(r"regulated by|not registered|registered (?:with|as)|qualified as|finra|conflict of interest|objectivity|single factor|"
                  r"seeks to do business|important disclosure|analyst certification|disclosure appendix|refer to (?:the )?(?:important|disclosure|page|end)|"
                  r"see page|employed by|associated person|investment decision|price target history|ratings? key|non-us|research analysts?\b|"
                  r"compensation|views expressed|personal views|its affiliates|investment banking services|can be found at", re.I)
SENT = re.compile(r"(?<=[.!?;])\s+|\n+|\s[•▪●■]\s")
STOP = set("""a an the of to in on for and or but by with at from as is are was were be been being it its this that these those
which who whom whose we our us you your they their them he she his her i me my not no than then there here so such
into over under about after before up down out if while also more most less least very can could may might will would
shall should do does did has have had""".split())
BOILER = set("""source sources page pages figure fig exhibit chart charts table tables disclosure disclosures analyst analysts
certification copyright click link links www http https com email tel bloomberg factset refinitiv haver datastream
visible alpha morgan goldman sachs barclays citi citigroup jpmorgan nomura ubs hsbc jefferies bernstein deutsche bank
bofa merrill rbc bmo cowen truist stifel canaccord oppenheimer cantor keybanc piper sandler wells fargo clsa
report reports research""".split())


def norm_token(m):
    kind = m.lastgroup
    t = m.group(0)
    if kind == "period":
        return "<period>"
    if kind == "num":
        cur = t[0] if t[0] in "$€£¥" else ""
        low = t.lower()
        unit = "%" if low.endswith("%") else "bp" if re.search(r"bps?$", low) else "x" if low.endswith("x") else \
            "bn" if re.search(r"(bn|tn|mn|m|k)$", low) else ""
        return f"{cur}#{unit}"
    if kind == "ratio":
        return t.lower()
    low = t.lower().replace("’", "'")
    if low in MONTHS:
        return "<date>"
    if len(low) == 1 and low not in ("a", "i"):
        return "#"
    return low


def extract(path):
    from lib.english_study_extractor import extract_study_text_from_pdf  # library's own extractor
    signal.signal(signal.SIGALRM, _alarm)
    signal.alarm(40)
    try:
        first, _ = page_texts(path, [0], timeout=20)  # cheap pre-check: skip image-only PDFs before the slower extractor
        if language(first[0] if first else "") not in ("en", "mixed"):
            return None
        signal.alarm(40)
        r = extract_study_text_from_pdf(path, max_pages=3)
        text = r.get("clean_text") or ""
        if r.get("status") not in (None, "ok", "success") and not text:
            return None
        if language(text) != "en" or r.get("word_count", 0) < 150:
            return None
        sents = []
        for s in SENT.split(text):
            if DISC.search(s):
                continue  # disclosure boilerplate that the extractor left on page 1
            toks = [norm_token(m) for m in TOKEN.finditer(s)]
            if len(toks) < 3 or sum(t in PLACE or t.startswith(("#", "$#", "€#", "£#", "¥#")) for t in toks) / len(toks) >= 0.4:
                continue  # too short, or a table row
            sents.append(toks)
        return sents
    except Timeout:
        return None
    except Exception:  # noqa: BLE001
        return None
    finally:
        signal.alarm(0)


def ngrams(sent, n):
    return (tuple(sent[i:i + n]) for i in range(len(sent) - n + 1))


def guess_category(p: str) -> str:
    if re.search(r"\b(?:consensus|beat|beats|miss|missed|misses|in line|ahead of|below|above|versus|vs|relative to|compared (?:with|to)|than expected|guidance|street|expectations?)\b", p):
        return "comparison"
    if re.search(r"\b(?:driven by|due to|owing to|on the back of|because|as a result|despite|however|although|while|offset|partly|partially|reflecting|amid|thanks to|led by|given)\b", p):
        return "cause"
    if re.search(r"\b(?:we (?:now )?(?:expect|believe|think|see|estimate|forecast|remain|maintain|reiterate|continue)|likely|unlikely|could|may|might|should|would|risks? (?:is|are)|skewed|confident|cautious|constructive|base case|bull|bear|view)\b", p):
        return "judgment"
    if "#" in p or re.search(r"\b(?:up|down|rise|rose|fall|fell|increase|increased|decrease|growth|grew|decline|declined|y/y|q/q|yoy|qoq|bp|from|to|by)\b", p):
        return "numbers"
    if re.search(r"\b(?:key takeaways?|bottom line|in summary|we highlight|what's new|what changed|investment thesis|our view|why it matters|risks to|upside risks?|downside risks?)\b", p):
        return "structure"
    return "domain"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-broker", type=int, default=200)
    ap.add_argument("--min-df", type=int, default=25)
    ap.add_argument("--min-brokers", type=int, default=5)
    ap.add_argument("--max-share", type=float, default=0.5)
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    t0 = time.time()
    rnd = random.Random(20261021)
    rows = [r for r in load_meta(("2026",)) if r.get("broker") and r["broker"] != "未知券商"]
    by_b = collections.defaultdict(list)
    for r in rows:
        by_b[r["broker"]].append(r)
    cands = []
    for b, rs in by_b.items():
        if len(rs) < 40:
            continue
        rnd.shuffle(rs)
        cands += [(b, r) for r in rs[: a.per_broker * 2]]
    with Pool(a.workers) as pool:
        texts = pool.map(extract, [pdf_path(r) for _, r in cands], chunksize=4)
    docs, kept = [], collections.Counter()
    for (b, _), sents in zip(cands, texts):
        if sents and kept[b] < a.per_broker:
            kept[b] += 1
            docs.append((b, sents))
    print("docs", len(docs), "from", len(cands), "candidates;", dict(kept.most_common()), flush=True)
    N = len(docs)
    # apriori document frequency
    df1 = collections.Counter()
    for _, sents in docs:
        df1.update({t for s in sents for t in s})
    freq = {1: {(t,) for t, c in df1.items() if c >= a.min_df}}
    dfs = {}
    for n in range(2, 7):
        cnt = collections.Counter()
        prev = freq[n - 1]
        for _, sents in docs:
            seen = set()
            for s in sents:
                for g in ngrams(s, n):
                    if g[:-1] in prev and g[1:] in prev:
                        seen.add(g)
            cnt.update(seen)
        freq[n] = {g for g, c in cnt.items() if c >= a.min_df}
        dfs.update({g: cnt[g] for g in freq[n]})
        print(f"n={n}: {len(freq[n])} phrases with df>={a.min_df}", flush=True)
    # broker spread for the frequent phrases
    spread = collections.defaultdict(collections.Counter)
    for b, sents in docs:
        seen = set()
        for s in sents:
            for n in range(2, 7):
                for g in ngrams(s, n):
                    if g in dfs:
                        seen.add(g)
        for g in seen:
            spread[g][b] += 1
    # filters
    keep = {}
    for g, df in dfs.items():
        n = len(g)
        if any(t in BOILER for t in g) or "<date>" in g:
            continue
        ph = [t in PLACE or t.startswith(("#", "$#", "€#", "£#", "¥#")) for t in g]
        if all(ph) or any(a_ and b_ for a_, b_ in zip(ph, ph[1:])) or sum(ph) / n > 0.6:
            continue
        if n <= 3 and all(t in STOP or t == "#" for t in g):
            continue
        if g[0] in {"and", "or", "of", "the", "a", "an"} and n == 2:
            continue
        sp = spread[g]
        if len(sp) < a.min_brokers or max(sp.values()) / df > a.max_share:
            continue
        keep[g] = df
    # maximality: drop a phrase that almost always sits inside a longer kept phrase
    longer = collections.defaultdict(int)
    for g, df in keep.items():
        if len(g) > 2:
            for sub in (g[:-1], g[1:]):
                longer[sub] = max(longer[sub], df)
    final = {g: df for g, df in keep.items() if longer.get(g, 0) < 0.85 * df}
    out = []
    for g, df in sorted(final.items(), key=lambda kv: -kv[1]):
        p = " ".join(g)
        sp = spread[g]
        out.append({"phrase": p, "n": len(g), "df": df, "share": round(df / N, 4), "brokers": len(sp),
                    "max_broker_share": round(max(sp.values()) / df, 2), "category_guess": guess_category(p)})
    write_json(PRIVATE_DIR / "phrase_stats.json", {"docs": N, "per_broker": dict(kept), "min_df": a.min_df, "phrases": out})
    with (PRIVATE_DIR / "phrase_stats.tsv").open("w", encoding="utf-8") as f:
        f.write("phrase\tn\tdf\tshare\tbrokers\tmax_broker_share\tcategory_guess\n")
        for x in out:
            f.write("\t".join(str(x[k]) for k in ("phrase", "n", "df", "share", "brokers", "max_broker_share", "category_guess")) + "\n")
    print("kept", len(out), "phrases;", collections.Counter(x["category_guess"] for x in out))
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
