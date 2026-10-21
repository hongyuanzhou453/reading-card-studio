"""Diagnostic for the terms scan: every distinct sentence in a bank's closing pages that mentions AI,
machine learning, scraping or data mining, so variant wordings are not missed. Prints 35-word excerpts.
Usage: /opt/anaconda3/bin/python3 scripts/library/terms_ai_mentions.py 高盛 摩根士丹利 ...
"""
from __future__ import annotations

import collections
import re
import sys
from multiprocessing import Pool

from libcommon import language, load_meta, page_texts, pdf_path
from terms_scan import sentences

PAT = re.compile(r"artificial intelligence|machine[- ]learning|large language|\bAI\b|automated processing|scraping|data mining|text and data|\bLLM", re.I)


def job(path):
    try:
        first, _ = page_texts(path, [0, 1])
        if language("\n".join(first)) != "en":
            return None
        tail, _ = page_texts(path, list(range(-10, 0)))
        return [s for s in sentences("\n".join(tail)) if PAT.search(s)]
    except Exception:  # noqa: BLE001
        return None


def main():
    brokers = sys.argv[1:]
    rows = load_meta(("2026",))
    with Pool(6) as pool:
        for b in brokers:
            cands = sorted((r for r in rows if r.get("broker") == b), key=lambda r: r.get("date") or "", reverse=True)[:40]
            seen, got = collections.Counter(), 0
            for res in pool.imap(job, [pdf_path(r) for r in cands], chunksize=2):
                if res is None:
                    continue
                got += 1
                for s in set(res):
                    seen[" ".join(s.split()[:35])] += 1
                if got >= 6:
                    break
            print(f"== {b}: {got} English reports")
            for s, c in seen.most_common():
                if c >= 2:
                    print(f"  [{c}] {s}")


if __name__ == "__main__":
    main()
