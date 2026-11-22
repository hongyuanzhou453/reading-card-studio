#!/usr/bin/env python3
"""Pair buy-side view rows (智润) with foreign-bank factor rows on the same question (Z-003).

    python3 -B scripts/views/pair_views.py MU            # writes content/private/views/pairs/MU.{json,md}
    python3 -B scripts/views/pair_views.py --all         # run for every entity that has view rows
    python3 -B scripts/views/pair_views.py MU --drafts --top 6

Inputs (read only):
  content/private/views/entities.json               entities/v1 (factor_files & peers)
  content/private/views/factor_dictionary_v1.json   canonical factor aliases & unmapped list
  content/private/views/rows/*.json                 zhirun-views/v1 (verified rows by default)
  bank factor tables listed in entities.json        human-read-factors/v1, e054-factors/v1,
                                                    factor-screen/v1, flip-screen/v1

A pair means: same company (or a listed peer), the same canonical factor (mapped via
factor_dictionary_v1.json; unmapped names are excluded), and the bank row dated within
[view date - 120 days, view date + 45 days]. Relation compares polarity: agree / disagree / partial.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from collections import Counter
from pathlib import Path

VIEWS = Path("content/private/views")
ENTITIES_PATH = VIEWS / "entities.json"
DICT_PATH = VIEWS / "factor_dictionary_v1.json"

SUPPORTED_SCHEMAS = {
    "human-read-factors/v1",
    "e054-factors/v1",
    "factor-screen/v1",
    "flip-screen/v1",
}
BANK_FIELDS = (
    "date",
    "broker",
    "factor",
    "scope",
    "polarity",
    "attribution",
    "horizon",
    "page",
    "anchor",
    "report_id",
)
OPPOSITE = {("tailwind", "headwind"), ("headwind", "tailwind")}
WINDOW_BEFORE, WINDOW_AFTER = 120, 45
MAX_PER_BROKER = 2
_ASCII_WORD = re.compile(r"[a-z0-9]{2,}")
_CJK_RUN = re.compile(r"[\u4e00-\u9fff]{2,}")


def load_entities(path: Path = ENTITIES_PATH) -> dict[str, dict]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    return {e["id"]: e for e in doc.get("entities", []) if e.get("id")}


def load_factor_map(path: Path = DICT_PATH) -> tuple[dict[str, str], set[str]]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    aliases = {
        k: v["to"]
        for k, v in (doc.get("aliases") or {}).items()
        if isinstance(v, dict) and v.get("to")
    }
    unmapped = set((doc.get("unmapped") or {}).keys())
    return aliases, unmapped


def normalize_bank_row(raw: dict, entity_id: str, file_str: str, schema: str | None) -> dict | None:
    """Normalize a row from any of the four bank factor table schemas; missing fields stay None."""
    if not isinstance(raw, dict):
        return None
    date_val = raw.get("date")
    factor_val = raw.get("factor")
    if not date_val or not factor_val:
        return None
    row: dict = {
        "id": raw.get("id"),
        "date": str(date_val),
        "broker": raw.get("broker"),
        "factor": str(factor_val),
        "scope": raw.get("scope"),
        "polarity": raw.get("polarity"),
        "attribution": raw.get("attribution"),
        "horizon": raw.get("horizon"),
        "page": raw.get("page"),
        "anchor": raw.get("anchor"),
        "report_id": raw.get("report_id"),
        "_entity": entity_id,
        "_file": file_str,
        "_schema": schema,
    }
    return row


def load_bank_rows_for_entities(
    entities: dict[str, dict],
    target_ids: set[str],
    base_dir: Path | None = None,
) -> list[dict]:
    rows: list[dict] = []
    seen_files: set[tuple[str, str]] = set()
    for eid in sorted(target_ids):
        ent = entities.get(eid)
        if not ent:
            continue
        for rel in ent.get("factor_files") or []:
            fpath = Path(rel)
            if not fpath.is_absolute() and base_dir is not None:
                fpath = base_dir / fpath
            key = (eid, str(rel))
            if key in seen_files or not fpath.exists():
                continue
            seen_files.add(key)
            doc = json.loads(fpath.read_text(encoding="utf-8"))
            schema = doc.get("schema")
            raw_list = doc.get("factors")
            if raw_list is None:
                raw_list = doc.get("rows") or []
            for raw in raw_list:
                norm = normalize_bank_row(raw, eid, Path(rel).as_posix(), schema)
                if norm is not None:
                    rows.append(norm)
    return rows


def load_view_docs(rows_dir: Path) -> list[dict]:
    docs: list[dict] = []
    if not rows_dir.exists():
        return docs
    for f in sorted(rows_dir.glob("*.json")):
        docs.append(json.loads(f.read_text(encoding="utf-8")))
    return docs


def scope_terms(text: str | None) -> set[str]:
    """Return 2+ character terms (ASCII tokens and CJK 2-grams) for scope overlap scoring."""
    if not text:
        return set()
    low = text.lower()
    terms = set(_ASCII_WORD.findall(low))
    for run in _CJK_RUN.findall(text):
        for i in range(len(run) - 1):
            terms.add(run[i : i + 2])
    return terms


def has_scope_overlap(view_scope: str | None, bank_scope: str | None) -> bool:
    vt = scope_terms(view_scope)
    if not vt:
        return False
    bt = scope_terms(bank_scope)
    return bool(vt & bt)


def relation(vp: str | None, bp: str | None) -> str:
    if (vp, bp) in OPPOSITE:
        return "disagree"
    if vp == bp and vp in ("tailwind", "headwind"):
        return "agree"
    return "partial"


def view_date(doc: dict) -> dt.date | None:
    ra = doc.get("recorded_at") or {}
    s = ra.get("not_before") if isinstance(ra, dict) else ra
    try:
        return dt.date.fromisoformat(str(s)[:10]) if s else None
    except ValueError:
        return None


def parse_iso_date(value: str | None) -> dt.date | None:
    if not value:
        return None
    try:
        return dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def pair_entity(
    entity_id: str,
    entities: dict[str, dict],
    factor_map: dict[str, str],
    view_docs: list[dict],
    *,
    include_drafts: bool = False,
    top: int = 6,
    base_dir: Path | None = None,
) -> tuple[dict, str]:
    ent = entities.get(entity_id)
    if ent is None:
        raise ValueError(f"unknown entity id: {entity_id}")
    peers = list(ent.get("peers") or [])
    targets = {entity_id, *peers}
    bank_all = load_bank_rows_for_entities(entities, targets, base_dir=base_dir)

    bank_mapped: list[dict] = []
    unmapped_bank = 0
    for b in bank_all:
        canon = factor_map.get(b["factor"])
        if not canon:
            unmapped_bank += 1
            continue
        b["_canonical"] = canon
        bank_mapped.append(b)

    pairs: list[dict] = []
    md_parts: list[str] = []
    unmapped_views = 0

    for doc in view_docs:
        vd = view_date(doc)
        for v in doc.get("rows", []):
            if v.get("entity") != entity_id:
                continue
            if v.get("status") != "verified" and not include_drafts:
                continue
            v_factor = v.get("factor") or ""
            v_canon = factor_map.get(v_factor)
            t_ms = int(v.get("t_start_ms") or 0)
            md_parts.append(
                f"\n### {v['id']} · {v_factor}（{v_canon or 'unmapped'}） · {v.get('polarity')}\n\n"
                f"{v.get('claim_zh', '')}（{t_ms // 60000:02d}:{t_ms // 1000 % 60:02d}）\n"
            )
            if not v_canon:
                unmapped_views += 1
                md_parts.append("- 因素名在词典中为 unmapped，不参与配对\n")
                continue

            cands = []
            for b in bank_mapped:
                if b["_canonical"] != v_canon:
                    continue
                gap: int | None = None
                bd = parse_iso_date(b.get("date"))
                if vd is not None:
                    if bd is None:
                        continue
                    gap = (bd - vd).days
                    if gap < -WINDOW_BEFORE or gap > WINDOW_AFTER:
                        continue
                rel = relation(v.get("polarity"), b.get("polarity"))
                same_src = 1.0
                if v.get("source_broker") and v["source_broker"] == b.get("broker"):
                    b_date10 = (b.get("date") or "")[:10]
                    same_src = 0.0 if v.get("source_date") == b_date10 else 0.5
                scope_hit = has_scope_overlap(v.get("scope"), b.get("scope"))
                effective_gap = (
                    (abs(gap) - (15 if scope_hit else 0)) if gap is not None else 999
                )
                score = (
                    same_src,
                    0 if b["_entity"] == entity_id else 1,
                    0 if b["factor"] == v_factor else 1,
                    0 if b.get("attribution") == "base_case" else 1,
                    effective_gap,
                    0 if scope_hit else 1,
                    str(b.get("id") or ""),
                )
                cands.append((score, b, rel, gap, scope_hit))

            cands.sort(key=lambda x: x[0])
            selected = []
            broker_counts: Counter[str] = Counter()
            for item in cands:
                b = item[1]
                brk = (b.get("broker") or "").strip()
                if brk and broker_counts[brk] >= MAX_PER_BROKER:
                    continue
                if brk:
                    broker_counts[brk] += 1
                selected.append(item)
                if len(selected) >= top:
                    break

            if not selected:
                md_parts.append("- 研报因素表里没有同一问题的行（可能需要补读或换同业）\n")
                continue

            for _score, b, rel, gap, scope_hit in selected:
                pairs.append(
                    {
                        "view_id": v["id"],
                        "bank_row": b.get("id"),
                        "bank_file": b["_file"],
                        "relation": rel,
                        "peer": b["_entity"] != entity_id,
                        "date_gap_days": gap,
                        "factor": v_factor,
                        "canonical_factor": v_canon,
                        "scope_overlap": scope_hit,
                        "bank": {k: b.get(k) for k in BANK_FIELDS},
                    }
                )
                peer_tag = "（同业）" if b["_entity"] != entity_id else ""
                src_tag = ""
                if v.get("source_broker") and v["source_broker"] == b.get("broker"):
                    b_date10 = (b.get("date") or "")[:10]
                    src_tag = "（他转述的就是这份）" if v.get("source_date") == b_date10 else "（同一家机构）"
                md_parts.append(
                    f"- {rel} · {b.get('date')} {b.get('broker')}{peer_tag}{src_tag} · "
                    f"{b.get('factor')} / {b.get('scope')} · {b.get('polarity')} "
                    f"{b.get('attribution')} · p{b.get('page')} “{b.get('anchor')}” · {b.get('id')}\n"
                )

    meta = {
        "schema": "zhirun-pairs/v1",
        "entity": entity_id,
        "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "window_days": [-WINDOW_BEFORE, WINDOW_AFTER],
        "peers": peers,
        "bank_rows_considered": len(bank_all),
        "unmapped_factor_rows": unmapped_bank,
        "unmapped_view_rows": unmapped_views,
        "pairs": pairs,
    }
    head = (
        f"# {entity_id} · 买方判断 × 研报因素表（自动配对 v1）\n\n"
        f"生成：pair_views.py（entities/v1 + factor_dictionary_v1）；同业：{', '.join(peers) or '无'}；"
        f"窗口：视频日期前 {WINDOW_BEFORE} 天至后 {WINDOW_AFTER} 天；单条判断每机构最多 {MAX_PER_BROKER} 条。"
        f"agree=方向一致，disagree=方向相反，partial=一方有条件或中性。\n"
    )
    return meta, head + "".join(md_parts) + "\n"


def entities_with_views(view_docs: list[dict], *, include_drafts: bool = False) -> list[str]:
    found: set[str] = set()
    for doc in view_docs:
        for v in doc.get("rows", []):
            if v.get("entity") and (v.get("status") == "verified" or include_drafts):
                found.add(v["entity"])
    return sorted(found)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("entity", nargs="?", help="entity id (e.g. MU); omit when using --all")
    ap.add_argument("--all", action="store_true", help="pair every entity that has view rows")
    ap.add_argument("--drafts", action="store_true")
    ap.add_argument("--top", type=int, default=6)
    ap.add_argument("--views-dir", type=Path, default=VIEWS)
    a = ap.parse_args(argv)

    if not a.all and not a.entity:
        ap.error("provide an entity id or --all")

    entities = load_entities(a.views_dir / "entities.json")
    factor_map, _ = load_factor_map(a.views_dir / "factor_dictionary_v1.json")
    view_docs = load_view_docs(a.views_dir / "rows")

    if a.all:
        target_entities = entities_with_views(view_docs, include_drafts=a.drafts)
    else:
        target_entities = [a.entity]

    out_dir = a.views_dir / "pairs"
    out_dir.mkdir(parents=True, exist_ok=True)
    for eid in target_entities:
        meta, md_text = pair_entity(
            eid, entities, factor_map, view_docs, include_drafts=a.drafts, top=a.top
        )
        (out_dir / f"{eid}.json").write_text(
            json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
        (out_dir / f"{eid}.md").write_text(md_text, encoding="utf-8")
        by = Counter(p["relation"] for p in meta["pairs"])
        print(
            f"{eid}: {len(meta['pairs'])} pairs {dict(by)}; "
            f"bank rows {meta['bank_rows_considered']} (unmapped {meta['unmapped_factor_rows']}); "
            f"unmapped views {meta['unmapped_view_rows']}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
