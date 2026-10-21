"""Inventory of the research library: counts from the metadata, plus a language sample.

Usage: /opt/anaconda3/bin/python3 scripts/library/inventory.py [--sample 600]
Writes content/private/library/inventory.json (aggregates and per-report language labels) and prints a summary.
Read-only: metadata JSONL and the first two pages of sampled PDFs.
"""
from __future__ import annotations

import argparse
import collections
import random
import time
from multiprocessing import Pool

from libcommon import LIB_ROOT, PRIVATE_DIR, language, load_meta, page_texts, pdf_path, write_json


def lang_job(path):
    try:
        texts, n = page_texts(path, [0, 1])
        return language("\n".join(texts)), n
    except Exception as e:  # noqa: BLE001
        return "error:" + type(e).__name__, 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=600)
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    t0 = time.time()
    rows = load_meta()
    C = collections.Counter
    agg = {
        "records": len(rows),
        "by_year": C(r["_year"] for r in rows),
        "by_month": dict(sorted(C((r.get("date") or "")[:7] for r in rows).items())),
        "brokers_top30": C(r.get("broker") or "?" for r in rows).most_common(30),
        "brokers_total": len({r.get("broker") for r in rows}),
        "industry_l1": C(r.get("industry_l1") or "?" for r in rows).most_common(),
        "industry_report_share": round(sum(1 for r in rows if r.get("is_industry_report")) / len(rows), 3),
        "market_suffix": C(((r.get("stock_code") or "").rsplit(".", 1)[-1] if "." in (r.get("stock_code") or "") else "none") for r in rows).most_common(12),
    }
    # language sample from 2026
    rnd = random.Random(20261021)
    pool26 = [r for r in rows if r["_year"] == "2026"]
    sample = rnd.sample(pool26, min(a.sample, len(pool26)))
    paths = [pdf_path(r) for r in sample]
    missing = sum(1 for p in paths if not p.exists())
    with Pool(a.workers) as p:
        res = p.map(lang_job, paths, chunksize=4)
    langs = C(x[0] for x in res)
    by_broker = collections.defaultdict(C)
    for r, (lg, n) in zip(sample, res):
        by_broker[r.get("broker") or "?"][lg] += 1
    pages = sorted(n for _, n in res if n)
    agg["language_sample"] = {
        "n": len(sample), "missing_files": missing, "labels": langs,
        "pages_median": pages[len(pages) // 2] if pages else None,
        "by_broker_top15": {b: dict(c) for b, c in sorted(by_broker.items(), key=lambda kv: -sum(kv[1].values()))[:15]},
    }
    write_json(PRIVATE_DIR / "inventory.json", {"aggregates": agg, "sample": [
        {"filepath": r["filepath"], "broker": r.get("broker"), "date": r.get("date"), "lang": lg, "pages": n}
        for r, (lg, n) in zip(sample, res)]})
    print("records", agg["records"], dict(agg["by_year"]), "brokers", agg["brokers_total"])
    print("by_month", agg["by_month"])
    print("brokers_top30", agg["brokers_top30"])
    print("industry_l1", agg["industry_l1"])
    print("industry_report_share", agg["industry_report_share"], "market", agg["market_suffix"])
    print("language", dict(langs), "missing", missing, "pages_median", agg["language_sample"]["pages_median"])
    for b, c in agg["language_sample"]["by_broker_top15"].items():
        print("  ", b, c)
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
