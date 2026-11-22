#!/usr/bin/env python3
"""Build content/private/index/links_v1.json (Z-005): one entry per entity in views/entities.json.

Counts what the project holds for each entity: lessons (shelf, close reading, lesson/v1),
投行变脸 series dirs, bank reports in the catalog, events, exhibit-census coverage, buy-side
view rows, pair results and 智润 lectures. Everything is read-only; the only write is the
index file. Run from the repo root: python3 -B scripts/hub/build_index.py
"""
from __future__ import annotations

import datetime as dt
import glob
import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENTITIES_FILE = ROOT / "content/private/views/entities.json"
SERIES_ROOT = ROOT / "content/private/series/投行变脸"
CATALOG_FILE = ROOT / "content/private/library/catalog_v1_1/catalog.sqlite"
EVENTS_FILE = ROOT / "content/private/library/events_v1/events.jsonl"
CENSUS_DIR = ROOT / "content/private/exhibits/census_g018/items"
ROWS_DIR = ROOT / "content/private/views/rows"
PAIRS_DIR = ROOT / "content/private/views/pairs"
MANIFEST_FILE = ROOT / "content/private/views/manifest.json"
TRANSCRIPTS_DIR = ROOT / "content/private/views/transcripts"
OUT_FILE = ROOT / "content/private/index/links_v1.json"

SHELF_GLOBS = ["content/shelf/*.json", "content/private/shelf/*.json"]
EXHIBIT_SHELF_FILES = {"tech_exhibits.json", "exhibits_tech.json"}
SHELF_PAGES = {
    "companies": "../shelf_companies_internal_v0_1.html",
    "macro": "../shelf_macro_internal_v0_1.html",
    "tech-industry": "../shelf_tech_industry_internal_v0_1.html",
}
LESSON_V1_PAGE = "../read_the_research_internal_v0_3.html"

# Learning order for the hub Lessons section: primary-source lessons first, trap lessons last.
ORDER_COMPANY = 0
ORDER_GUIDE = 1
ORDER_CLOSE = 2
ORDER_EXHIBIT = 3
ORDER_TRAP = 4


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def trap_codes(value) -> list[str]:
    """Shelf lessons store traps as a list; quantum and lesson/v1 use {primary, secondary}."""
    if isinstance(value, list):
        return [str(t) for t in value]
    if isinstance(value, dict):
        out = [str(value["primary"])] if value.get("primary") else []
        out += [str(t) for t in value.get("secondary") or []]
        return out
    return []


def load_lesson_registry() -> dict[str, dict]:
    """One entry per lesson id across shelf JSON, close reading files and lesson/v1 files."""
    registry: dict[str, dict] = {}
    for pattern in SHELF_GLOBS:
        for f in sorted(glob.glob(str(ROOT / pattern))):
            data = json.loads(Path(f).read_text(encoding="utf-8"))
            shelf_id = data["shelf"]["id"]
            exhibits = Path(f).name in EXHIBIT_SHELF_FILES
            for lesson in data.get("lessons", []):
                registry[lesson["id"]] = {
                    "id": lesson["id"],
                    "kind": lesson.get("kind"),
                    "title": lesson.get("title") or lesson["id"],
                    "traps": trap_codes(lesson.get("traps")),
                    "file": rel(Path(f)),
                    "channel": "public" if f.startswith(str(ROOT / "content/shelf")) else "internal",
                    "shelf": shelf_id,
                    "page": SHELF_PAGES.get(shelf_id),
                    "order": ORDER_EXHIBIT if exhibits else {
                        "company": ORDER_COMPANY, "official": ORDER_COMPANY, "guide": ORDER_GUIDE,
                    }.get(lesson.get("kind"), ORDER_GUIDE),
                }
    guides_by_id = {lid: e for lid, e in registry.items() if e["shelf"]}
    for f in sorted(glob.glob(str(ROOT / "content/private/close_reading/*.json"))):
        data = json.loads(Path(f).read_text(encoding="utf-8"))
        guide = guides_by_id.get(data.get("pair_guide"))
        registry[data["id"]] = {
            "id": data["id"],
            "kind": "close_reading",
            "title": data.get("title") or data["id"],
            "traps": [],
            "file": rel(Path(f)),
            "channel": "internal",
            "shelf": guide["shelf"] if guide else None,
            "page": guide["page"] if guide else None,
            "order": ORDER_CLOSE,
        }
    for pattern in ["content/lessons/*.json", "content/private/lessons/*.json"]:
        for f in sorted(glob.glob(str(ROOT / pattern))):
            data = json.loads(Path(f).read_text(encoding="utf-8"))
            registry[data["id"]] = {
                "id": data["id"],
                "kind": "trap_lesson",
                "title": data.get("label") or data["id"],
                "traps": trap_codes(data.get("trap")),
                "file": rel(Path(f)),
                "channel": "public" if f.startswith(str(ROOT / "content/shelf")) else "internal",
                "shelf": None,
                "page": LESSON_V1_PAGE,
                "order": ORDER_TRAP,
            }
    return registry


def load_series(entity: dict) -> list[dict]:
    out = []
    for name in entity.get("series_dirs") or []:
        d = SERIES_ROOT / name
        if not d.is_dir():
            out.append({"dir": name, "exists": False, "files": [], "timeline_nodes": 0, "factor_rows": 0, "cards": 0})
            continue
        files = sorted(p.name for p in d.iterdir())
        timeline_nodes = factor_rows = cards = 0
        if (d / "timeline.json").exists():
            timeline_nodes = len(json.loads((d / "timeline.json").read_text(encoding="utf-8")).get("timeline") or [])
        if (d / "factors.json").exists():
            factor_rows = len(json.loads((d / "factors.json").read_text(encoding="utf-8")).get("factors") or [])
        if (d / "cards").is_dir():
            cards = len(list((d / "cards").iterdir()))
        out.append({"dir": name, "exists": True, "files": files, "timeline_nodes": timeline_nodes,
                    "factor_rows": factor_rows, "cards": cards})
    return out


def load_catalog() -> list[dict]:
    con = sqlite3.connect(f"file:{CATALOG_FILE}?mode=ro", uri=True)
    try:
        rows = con.execute(
            "SELECT report_id, company_name, filename, broker, pub_date, readable_class FROM catalog"
        ).fetchall()
    finally:
        con.close()
    return [{"report_id": r[0], "company_name": r[1] or "", "filename": r[2] or "", "broker": r[3] or "",
             "pub_date": r[4], "readable_class": r[5] or ""} for r in rows]


def match_rows(rows: list[dict], pattern: str | None) -> list[dict]:
    if not pattern:
        return []
    rx = re.compile(pattern, re.IGNORECASE)
    return [r for r in rows if rx.search(r["company_name"]) or rx.search(r["filename"])]


def reports_section(rows: list[dict]) -> dict:
    brokers = Counter(r["broker"] or "unknown" for r in rows)
    dates = [r["pub_date"] for r in rows if r["pub_date"]]
    return {
        "count": len(rows),
        "brokers": [[b, n] for b, n in brokers.most_common(6)],
        "earliest": min(dates) if dates else None,
        "latest": max(dates) if dates else None,
        "readable_text": sum(1 for r in rows if r["readable_class"] == "text"),
    }


def events_section(pattern: str | None) -> dict:
    if not pattern:
        return {"count": 0, "recent": []}
    rx = re.compile(pattern, re.IGNORECASE)
    hits = []
    with EVENTS_FILE.open(encoding="utf-8") as f:
        for line in f:
            e = json.loads(line)
            if rx.search(e.get("company_name") or "") or rx.search(e.get("subject") or ""):
                hits.append(e)
    recent = sorted(hits, key=lambda e: e.get("event_date_inferred") or "", reverse=True)[:5]
    return {
        "count": len(hits),
        "recent": [{"date": e.get("event_date_inferred"), "kind": e.get("kind"),
                    "brokers": e.get("brokers_count")} for e in recent],
    }


def exhibits_counts(prefix_entities: dict[str, set]) -> tuple[Counter, Counter]:
    """Census items are attributed to entities through their report's catalog match."""
    surveyed = Counter()
    recorded = Counter()
    for f in CENSUS_DIR.glob("*.json"):
        item = json.loads(f.read_text(encoding="utf-8"))
        prefix = item.get("report", "").rsplit("-", 1)[-1][:8]
        for entity_id in prefix_entities.get(prefix, ()):
            surveyed[entity_id] += 1
            if item.get("fill", {}).get("decision") == "spec":
                recorded[entity_id] += 1
    return surveyed, recorded


def views_section() -> tuple[dict, dict]:
    per_entity: dict[str, dict] = {}
    for f in sorted(ROWS_DIR.glob("*.json")):
        data = json.loads(f.read_text(encoding="utf-8"))
        for row in data.get("rows", []):
            e = per_entity.setdefault(row["entity"], {"rows": 0, "by_stance": Counter(), "by_polarity": Counter(), "verified": 0})
            e["rows"] += 1
            e["by_stance"][row.get("stance")] += 1
            e["by_polarity"][row.get("polarity")] += 1
            if row.get("status") == "verified":
                e["verified"] += 1
    return per_entity


def pairs_section(entity_id: str) -> dict:
    f = PAIRS_DIR / f"{entity_id}.json"
    if not f.exists():
        return {"count": 0, "by_relation": {}}
    data = json.loads(f.read_text(encoding="utf-8"))
    rel_count = Counter(p.get("relation") for p in data.get("pairs", []))
    return {"count": len(data.get("pairs", [])), "by_relation": dict(rel_count)}


def zhirun_section(manifest: dict) -> dict:
    """Lectures keyed by the manifest's own entity codes (entities.json maps them via zhirun_entity)."""
    per_code: dict[str, list] = {}
    for item in manifest["items"]:
        t = TRANSCRIPTS_DIR / f"{item['id']}.json"
        transcribed = t.exists() and bool(json.loads(t.read_text(encoding="utf-8")).get("sentences"))
        per_code.setdefault(item["entity"], []).append({
            "id": item["id"],
            "title": (item.get("title_zh") or "")[:40],
            "duration_s": item.get("duration_s"),
            "transcribed": transcribed,
            "video_rel": item.get("video_rel"),
        })
    return per_code


def main() -> int:
    entities = json.loads(ENTITIES_FILE.read_text(encoding="utf-8"))["entities"]
    registry = load_lesson_registry()
    catalog = load_catalog()

    # One pass over the catalog: which entities each report matches, keyed by report_id prefix
    # (the exhibit census references reports by that prefix).
    prefix_entities: dict[str, set] = {}
    compiled = [(e["id"], re.compile(e["catalog_regex"], re.IGNORECASE))
                for e in entities if e.get("catalog_regex")]
    for row in catalog:
        ids = {eid for eid, rx in compiled if rx.search(row["company_name"]) or rx.search(row["filename"])}
        if ids:
            prefix_entities.setdefault(row["report_id"][:8], set()).update(ids)

    surveyed, recorded = exhibits_counts(prefix_entities)
    views = views_section()
    manifest = json.loads(MANIFEST_FILE.read_text(encoding="utf-8"))
    zhirun = zhirun_section(manifest)

    out_entities = []
    for e in entities:
        eid = e["id"]
        matched = match_rows(catalog, e.get("catalog_regex"))
        lessons = [registry[lid] for lid in (e.get("lessons") or []) if lid in registry]
        lessons.sort(key=lambda l: (l["order"], l["id"]))
        out_entities.append({
            "id": eid,
            "type": e.get("type"),
            "names_zh": e.get("names_zh") or [],
            "names_en": e.get("names_en") or [],
            "sector": e.get("sector"),
            "lessons": lessons,
            "lessons_missing": [lid for lid in (e.get("lessons") or []) if lid not in registry],
            "series": load_series(e),
            "reports": reports_section(matched),
            "events": events_section(e.get("catalog_regex")),
            "exhibits": {"surveyed": surveyed.get(eid, 0), "recorded": recorded.get(eid, 0)},
            "views": {
                "rows": views[eid]["rows"] if eid in views else 0,
                "by_stance": dict(views[eid]["by_stance"]) if eid in views else {},
                "by_polarity": dict(views[eid]["by_polarity"]) if eid in views else {},
                "verified": views[eid]["verified"] if eid in views else 0,
            },
            "pairs": pairs_section(eid),
            "zhirun": [z for code in (e.get("zhirun_entity") or []) for z in zhirun.get(code, [])],
        })

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "schema": "hub-index/v1",
        "built_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "entity_count": len(out_entities),
        "with_lessons_or_views": sum(1 for x in out_entities if x["lessons"] or x["views"]["rows"]),
        "entities": out_entities,
    }
    OUT_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(out_entities)} entities -> {rel(OUT_FILE)}; "
          f"{payload['with_lessons_or_views']} with lessons or views")
    return 0


if __name__ == "__main__":
    sys.exit(main())
