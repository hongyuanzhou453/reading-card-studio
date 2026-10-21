"""Topic radar from the library metadata (no PDF text): which companies and events the banks wrote about most.

Usage: /opt/anaconda3/bin/python3 scripts/library/radar.py [--start 2026-08-01] [--end 2026-09-30]
Prints aggregates only and writes content/private/library/radar.json.
"""
from __future__ import annotations

import argparse
import collections
import re

from libcommon import PRIVATE_DIR, load_meta, write_json

US = ("US", "N", "OQ", "O", "A")
FOMC = re.compile(r"美联储|FOMC|议息|利率决议|降息|加息|鲍威尔|点阵|货币政策会议")
RETAIL_DATA = re.compile(r"零售销售|零售数据|消费数据|消费者支出|个人消费")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2026-08-01")
    ap.add_argument("--end", default="2026-09-30")
    a = ap.parse_args()
    rows = [r for r in load_meta() if a.start <= (r.get("date") or "") <= a.end]
    out = {"window": [a.start, a.end], "reports": len(rows)}

    def top_companies(sel, k):
        cnt, brokers = collections.Counter(), collections.defaultdict(set)
        for r in sel:
            key = (r.get("company_name") or "?", r.get("stock_code") or "")
            cnt[key] += 1
            brokers[key].add(r.get("broker"))
        return [{"company": c, "code": s, "reports": n, "brokers": len(brokers[(c, s)])} for (c, s), n in cnt.most_common(k)]

    single = [r for r in rows if not r.get("is_industry_report") and r.get("stock_code")]
    out["top_companies"] = top_companies(single, 30)
    us_consumer = [r for r in single if (r.get("stock_code") or "").rsplit(".", 1)[-1] in US and r.get("industry_l1") == "消费"]
    out["top_us_consumer"] = top_companies(us_consumer, 20)
    fomc = [r for r in rows if FOMC.search(r.get("topic") or "") or FOMC.search(r.get("filename") or "")]
    out["fomc_reports"] = {
        "total": len(fomc),
        "by_month": dict(sorted(collections.Counter((r.get("date") or "")[:7] for r in fomc).items())),
        "sep_10_25_by_broker": collections.Counter(r.get("broker") for r in fomc if "2026-09-10" <= (r.get("date") or "") <= "2026-09-25").most_common(),
    }
    retail = [r for r in rows if RETAIL_DATA.search(r.get("topic") or "") or RETAIL_DATA.search(r.get("filename") or "")]
    out["retail_data_reports"] = {"total": len(retail), "by_broker": collections.Counter(r.get("broker") for r in retail).most_common(10),
                                  "by_month": dict(sorted(collections.Counter((r.get("date") or "")[:7] for r in retail).items()))}
    out["industry_in_window"] = collections.Counter(r.get("industry_l1") for r in rows).most_common()
    write_json(PRIVATE_DIR / "radar.json", out)
    print("window", out["window"], "reports", out["reports"])
    print("top companies:")
    for x in out["top_companies"]:
        print("  ", x)
    print("top US consumer:")
    for x in out["top_us_consumer"]:
        print("  ", x)
    print("fomc", out["fomc_reports"])
    print("retail data", out["retail_data_reports"])
    print("industry", out["industry_in_window"])


if __name__ == "__main__":
    main()
