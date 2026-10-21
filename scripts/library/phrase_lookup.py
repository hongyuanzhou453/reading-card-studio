"""Look up how often given phrases appear in the same broker-stratified sample that phrase_mine.py uses.

Usage: /opt/anaconda3/bin/python3 scripts/library/phrase_lookup.py "led by" "partially offset by" "at the top end of" ...
Placeholders: write a number as # (e.g. "to $# from $#", "up #%"). Prints document frequency, share and bank count only.
"""
from __future__ import annotations

import collections
import random
import sys
from multiprocessing import Pool

from libcommon import load_meta, pdf_path
from phrase_mine import TOKEN, extract, norm_token


def tokens(phrase):
    return tuple(norm_token(m) for m in TOKEN.finditer(phrase))


def main():
    phrases = sys.argv[1:]
    targets = {p: tokens(p) for p in phrases}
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
        cands += [(b, r) for r in rs[:400]]
    with Pool(6) as pool:
        texts = pool.map(extract, [pdf_path(r) for _, r in cands], chunksize=4)
    kept, df, banks = collections.Counter(), collections.Counter(), collections.defaultdict(set)
    n_docs = 0
    for (b, _), sents in zip(cands, texts):
        if not sents or kept[b] >= 200:
            continue
        kept[b] += 1
        n_docs += 1
        for p, t in targets.items():
            k = len(t)
            if any(tuple(s[i:i + k]) == t for s in sents for i in range(len(s) - k + 1)):
                df[p] += 1
                banks[p].add(b)
    print("docs", n_docs, "banks", len(kept))
    for p in phrases:
        print(f"{p}\t{df[p]}\t{df[p] / max(1, n_docs):.1%}\t{len(banks[p])}")


if __name__ == "__main__":
    main()
