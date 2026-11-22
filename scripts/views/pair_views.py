#!/usr/bin/env python3
"""Pair buy-side view rows (智润) with foreign-bank factor rows on the same question.

    python3 -B scripts/views/pair_views.py MU            # writes content/private/views/pairs/MU.{json,md}
    python3 -B scripts/views/pair_views.py MU --drafts   # also use draft view rows

Inputs (read only):
  content/private/views/rows/*.json                 zhirun-views/v1 (verified rows by default)
  content/private/series/投行变脸/**/factors.json    bank factor tables (human-read-factors/v1 and siblings)
A pair means: same company (or a listed peer), the same canonical factor, the bank
row dated within [view date - 120 days, view date + 45 days]. The relation compares
polarity: agree / disagree / partial (either side conditional or neutral).

v0 (Claude C-015, 2026-10-27): factor aliases and entity names are small built-in
tables; Z-002 replaces them with entities.json and factor_dictionary_v1.json.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

VIEWS = Path("content/private/views")
SERIES = Path("content/private/series/投行变脸")

ENTITY_NAMES = {
    "MU": {"美光", "micron"}, "SK-HYNIX": {"sk 海力士", "sk海力士", "海力士", "sk-hynix"},
    "SAMSUNG": {"三星电子", "三星", "samsung"}, "MSFT": {"微软", "microsoft", "msft"},
    "NVDA": {"英伟达", "nvidia", "nvda"}, "TSLA": {"特斯拉", "tesla"}, "TSM": {"台积电", "tsmc"},
    "META": {"meta", "脸书"}, "GOOGL": {"谷歌", "alphabet", "google"},
}
PEERS = {"MU": ["SK-HYNIX", "SAMSUNG"], "SK-HYNIX": ["MU", "SAMSUNG"], "SAMSUNG": ["MU", "SK-HYNIX"]}

# canonical factor -> bank factor names that ask the same question (v0, memory names first)
FACTOR_ALIASES = {
    "内存价格/周期": {"内存价格/周期", "存储价格", "现货高价回落", "外部价格预测"},
    "长期供货协议": {"长期供货协议"},
    "产能与供给": {"产能与供给", "扩产", "中国扩产", "扩产及HBM竞争", "HBM产能", "结构供给约束"},
    "HBM挤占产能": {"HBM挤占产能", "结构供给约束"},
    "HBM定价": {"HBM定价"},
    "高价压制需求": {"高价压制需求"},
    "AI需求持续性": {"AI需求持续性", "AI推理需求", "AI需求", "AI资本开支"},
    "估值与周期持续性": {"估值与周期持续性", "估值"},
    "毛利率": {"毛利率"},
    "先进封装": {"先进封装", "CoWoS"},
}
SCOPE_HINTS = {"毛利率": "毛利"}  # also match bank rows whose scope mentions this
OPPOSITE = {("tailwind", "headwind"), ("headwind", "tailwind")}
WINDOW_BEFORE, WINDOW_AFTER = 120, 45


def entity_of(company: str) -> str | None:
    c = (company or "").strip().lower()
    for eid, names in ENTITY_NAMES.items():
        if c in names:
            return eid
    return None


def load_bank_rows() -> list[dict]:
    rows = []
    for f in sorted(SERIES.rglob("factors.json")):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        eid = entity_of(d.get("company", ""))
        if not eid:
            continue
        for r in d.get("factors", []):
            if r.get("date") and r.get("factor"):
                rows.append(dict(r, _entity=eid, _file=f.as_posix(), _schema=d.get("schema")))
    return rows


def relation(vp: str, bp: str) -> str:
    if (vp, bp) in OPPOSITE:
        return "disagree"
    if vp == bp and vp in ("tailwind", "headwind"):
        return "agree"
    return "partial"


def view_date(doc: dict) -> dt.date | None:
    ra = doc.get("recorded_at") or {}
    s = ra.get("not_before") if isinstance(ra, dict) else ra
    try:
        return dt.date.fromisoformat(s) if s else None
    except ValueError:
        return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("entity")
    ap.add_argument("--drafts", action="store_true")
    ap.add_argument("--top", type=int, default=6)
    a = ap.parse_args()
    bank = load_bank_rows()
    targets = {a.entity, *PEERS.get(a.entity, [])}
    bank = [b for b in bank if b["_entity"] in targets]
    pairs, md = [], []
    for f in sorted((VIEWS / "rows").glob("*.json")):
        doc = json.loads(f.read_text(encoding="utf-8"))
        vd = view_date(doc)
        for v in doc.get("rows", []):
            if v.get("entity") != a.entity or (v.get("status") != "verified" and not a.drafts):
                continue
            names = FACTOR_ALIASES.get(v["factor"], {v["factor"]})
            hint = SCOPE_HINTS.get(v["factor"])
            cands = []
            for b in bank:
                if b["factor"] not in names and not (hint and hint in (b.get("scope") or "")):
                    continue
                gap = None
                if vd:
                    gap = (dt.date.fromisoformat(b["date"][:10]) - vd).days
                    if gap < -WINDOW_BEFORE or gap > WINDOW_AFTER:
                        continue
                rel = relation(v["polarity"], b.get("polarity", ""))
                same_src = 1
                if v.get("source_broker") and v["source_broker"] == b.get("broker"):
                    same_src = 0 if v.get("source_date") == b["date"][:10] else 0.5
                score = (same_src, 0 if b["_entity"] == a.entity else 1, 0 if b["factor"] in names else 1,
                         0 if b.get("attribution") == "base_case" else 1, abs(gap) if gap is not None else 999)
                cands.append((score, b, rel, gap))
            cands.sort(key=lambda x: x[0])
            for score, b, rel, gap in cands[: a.top]:
                pairs.append({
                    "view_id": v["id"], "bank_row": b["id"], "bank_file": b["_file"], "relation": rel,
                    "peer": b["_entity"] != a.entity, "date_gap_days": gap, "factor": v["factor"],
                    "bank": {k: b.get(k) for k in ("date", "broker", "factor", "scope", "polarity",
                                                     "attribution", "horizon", "page", "anchor", "report_id")},
                })
            md.append(f"\n### {v['id']} · {v['factor']} · {v['polarity']}\n\n{v['claim_zh']}（{v['t_start_ms']//60000:02d}:{v['t_start_ms']//1000%60:02d}）\n")
            if not cands:
                md.append("- 研报因素表里没有同一问题的行（可能需要补读或换同业）\n")
            for score, b, rel, gap in cands[: a.top]:
                peer = "（同业）" if b["_entity"] != a.entity else ""
                src = ""
                if v.get("source_broker") and v["source_broker"] == b.get("broker"):
                    src = "（他转述的就是这份）" if v.get("source_date") == b["date"][:10] else "（同一家机构）"
                md.append(f"- {rel} · {b['date']} {b['broker']}{peer}{src} · {b['factor']} / {b.get('scope')} · {b.get('polarity')} "
                          f"{b.get('attribution')} · p{b.get('page')} “{b.get('anchor')}” · {b['id']}\n")
    out = VIEWS / "pairs"
    out.mkdir(parents=True, exist_ok=True)
    meta = {"schema": "zhirun-pairs/v0", "entity": a.entity, "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "window_days": [-WINDOW_BEFORE, WINDOW_AFTER], "bank_rows_considered": len(bank), "pairs": pairs}
    (out / f"{a.entity}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    head = (f"# {a.entity} · 买方判断 × 研报因素表（自动配对 v0）\n\n生成：pair_views.py；同业：{', '.join(PEERS.get(a.entity, [])) or '无'}；"
            f"窗口：视频日期前 {WINDOW_BEFORE} 天至后 {WINDOW_AFTER} 天。agree=方向一致，disagree=方向相反，partial=一方有条件或中性。\n")
    (out / f"{a.entity}.md").write_text(head + "".join(md) + "\n", encoding="utf-8")
    by = {}
    for p in pairs:
        by[p["relation"]] = by.get(p["relation"], 0) + 1
    print(f"{a.entity}: {len(pairs)} pairs {by}; bank rows considered {len(bank)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
