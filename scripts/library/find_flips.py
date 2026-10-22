#!/usr/bin/env python3
"""E-034: metadata-only flip candidates, never a finding about report bodies.

Directory contract: flips_v1/{flips.jsonl,report.md}; retained synthetic catalogs
and verification evidence: tmp/codex_runs/E-034/. Standard library only. Run as
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/find_flips.py.
Only the local catalog SQLite is opened, with mode=ro, immutable and query_only.
No PDF paths are opened, no events/source DB is connected, no network is used.
"""

import argparse
from calendar import monthrange
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date, datetime
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CATALOG = ROOT / "content/private/library/catalog_v1/catalog.sqlite"
DEFAULT_OUT = ROOT / "content/private/library/flips_v1"
RUN_ROOT = ROOT / "tmp/codex_runs/E-034"
ALLOWED_DATE_STATUSES = {"agree", "filename_vs_meta"}
INDEX_CODE_TOPICS = {"MXCN": "MSCI中国", "HSI": "港股/恒生", "CSI300": "A股", "000300.SH": "A股"}
OTHER_INDEX_CODES = {"KOSPI", "KOSDAQ", "SPX", "NDX", "NIFTY", "MXAPJ"}

# Literal Chinese terms plus bounded English equivalents for older English
# catalog titles. Keys are stable object identities, not claims of equivalence
# between different assets (MSCI China, A shares and HK remain separate).
TOPIC_PATTERNS = {
    "黄金": r"黄金(?!周)|金价|央行购金|(?<![a-z])gold(?![a-z])",
    "原油": r"原油|油价|布伦特|(?<![a-z])(?:crude(?: oil)?|oil price|brent|WTI)(?![a-z])",
    "A股": r"A\s*股|(?<![a-z])A[- ]shares?(?![a-z])",
    "港股/恒生": r"港股|恒生|Hong Kong (?:equities|stocks)|Hang Seng|(?<![a-z])HSI(?![a-z])",
    "MSCI中国": r"MSCI\s*(?:中国|China)|(?<![a-z])MXCN(?![a-z])",
    "中国股票": r"中国股(?:票|市)|China equities|Chinese (?:stocks|equities)",
    "人民币": r"人民币|(?<![a-z])(?:RMB|CNY|CNH|renminbi|yuan)(?![a-z])",
    "美元": r"美元|(?<![a-z])(?:USD|dollar|DXY)(?![a-z])",
    "日元": r"日元|(?<![a-z])(?:JPY|yen)(?![a-z])",
    "中国房地产": r"中国(?:房地产|地产|房价)|China (?:property|real estate)|Chinese property",
    "存储/内存": r"存储|内存|(?<![a-z])(?:DRAM|HBM|NAND|memory)(?![a-z])",
    "智能手机": r"智能手机|手机|smartphones?|(?<![a-z])handsets?(?![a-z])",
    "AI资本开支": r"(?:AI|人工智能).{0,12}(?:资本开支|资本支出|capex)|(?:资本开支|capex).{0,12}(?:AI|人工智能)",
    "半导体设备": r"半导体设备|晶圆(?:制造)?设备|semiconductor equipment|wafer fab equipment|(?<![a-z])WFE(?![a-z])",
    "白酒/茅台": r"白酒|茅台|baijiu|Moutai|China spirits",
    "新能源车": r"新能源(?:汽)?车|电动(?:汽)?车|electric vehicles?|(?<![a-z])NEV(?:s)?(?![a-z])",
    "美联储": r"美联储|降息|加息|(?<![a-z])(?:Fed|FOMC)(?![a-z])|rate (?:cuts?|hikes?)",
    "美国通胀": r"美国.{0,10}(?:通胀|CPI|PCE)|(?:US|U\.S\.|United States).{0,12}(?:inflation|CPI|PCE)",
    "中国经济/GDP": r"中国.{0,8}(?:经济|GDP|国内生产总值)|China.{0,10}(?:economy|economic|GDP)",
}
TOPIC_RES = {key: re.compile(pattern, re.I) for key, pattern in TOPIC_PATTERNS.items()}
# Exclude equities/miners and holiday homonyms from commodity-price identity.
# A company report is always grouped by company, even when its title says gold.
GOLD_EQUITY_RE = re.compile(
    r"黄金(?:股|板块|公司|行业覆盖)|金属与矿|锂.{0,12}黄金|黄金.{0,12}锂|"
    r"metals\s*(?:&|and)\s*mining|lithium|gold\s+(?:equity|equities|coverage)", re.I)
GENERIC_NAME_RE = re.compile(r"行业|板块|商品|宏观|经济|策略|市场|大宗|贵金属|白银|指数")
GENERIC_OBJECT_NAMES = set(TOPIC_PATTERNS) | {
    "金价", "gold", "原油", "油价", "人民币", "美元", "日元", "黄金/白银",
    "美联储", "美国", "中国", "存储", "内存", "中国房地产", "中国股票",
}

# SOP §3 heat, operationalized for the requested vocabulary. Unlisted company
# names default to 0; this is a fixed selection heuristic, not measured traffic.
HEAT_MAP = {
    "黄金": 2, "原油": 0, "A股": 2, "港股/恒生": 2, "MSCI中国": 2,
    "中国股票": 2, "人民币": 2, "美元": 0, "日元": 0, "中国房地产": 2,
    "存储/内存": 2, "智能手机": 2, "AI资本开支": 1, "半导体设备": 1,
    "白酒/茅台": 1, "新能源车": 1, "美联储": 1, "美国通胀": 1, "中国经济/GDP": 2,
}

# (axis, level, regex). Levels compare ONLY within an axis: a rate hike is not
# an optimistic market view; rising risks are adverse, falling risks favorable.
# Maintain/initiation are markers, never changes on their own. English ratings
# and title recommendations are primary title signals; rating_* metadata below
# is retained only as auxiliary evidence and cannot seed a candidate.
SIGNAL_RULES = (
    ("revision", 1, r"上调|上修|调高|提高(?=.{0,12}(?:预测|预期|目标))|(?<![a-z])(?:raise[sd]?|raising|upward revision|upgrades?)(?![a-z])"),
    ("revision", -1, r"下调|下修|调低|下调至|降至|调降|降低(?=.{0,12}(?:预测|预期|目标))|(?<![a-z])(?:cut(?:ting|s)?|lower(?:s|ed|ing)?|downward revision|downgrades?)(?![a-z])"),
    ("allocation", 1, r"超配|增持|(?<![a-z])(?:overweight|OW)(?![a-z])"),
    ("allocation", 0, r"均配|标配|(?<![a-z])(?:equal[- ]weight|market[- ]weight|EW)(?![a-z])"),
    ("allocation", -1, r"低配|减持|(?<![a-z])(?:underweight|UW)(?![a-z])"),
    ("view", 1, r"看涨(?!期权)|看好|乐观|涨势|(?<![a-z])(?:bullish|optimistic|constructive|rally|favorite long)(?![a-z])"),
    ("view", 0, r"谨慎|(?<![a-z])cautious(?![a-z])"),
    ("view", -1, r"看空|悲观|跌势|(?<![a-z])(?:bearish|pessimistic)(?![a-z])"),
    ("cycle", -1, r"见顶|已过峰值|(?<![a-z])(?:peaked|past the peak|topping out)(?![a-z])"),
    ("cycle", 1, r"触底|构筑底部|(?<![a-z])(?:bottoming|bottomed)(?![a-z])"),
    ("risk", -1, r"风险(?:上升|增加|攀升)|risks? (?:rise|rising|increase|increasing)"),
    ("risk", 1, r"风险(?:下降|降低|减少)|risks? (?:fall|falling|decline|declining)"),
    ("rating", 1, r"买入|(?<![a-z])buy(?![a-z])"),
    ("rating", 0, r"中性|持有|(?<![a-z])(?:neutral|hold)(?![a-z])"),
    ("rating", -1, r"卖出|(?<![a-z])sell(?![a-z])"),
    ("policy_rate", 1, r"加息|rate hikes?"),
    ("policy_rate", -1, r"降息|rate cuts?"),
    # A title can explicitly announce a tier change without the old tier being
    # named. Repeated announcements are recall leads, not a two-state timeline.
    ("allocation_change", None, r"(?:上调|下调|调高|调低|升至|降至|调至).{0,10}(?:超配|低配|均配|标配)"),
    ("marker", None, r"维持|首次覆盖|(?<![a-z])(?:maintain(?:s|ed)?|initiat(?:e|es|ed|ion)|reiterate[sd]?)(?![a-z])"),
)
SIGNAL_RES = [(axis, level, re.compile(pattern, re.I)) for axis, level, pattern in SIGNAL_RULES]
FORECAST_RE = re.compile(r"预测|预期|目标|forecast|estimat|projection", re.I)
RATING_RE = re.compile(r"评级|目标价|price target|rating|recommendation", re.I)
TITLE_RECOMMENDATION_RE = re.compile(r"买入|卖出|中性|(?<![a-z])(?:buy|sell|neutral)(?![a-z])", re.I)
# Conservative SOP-B lead: explicit preservation of direction while tempering
# its pace. This is NOT an extracted numerical forecast revision. General rule,
# not an institution/object/date exception; requires a separate same-view report.
SOFTENING_RE = re.compile(
    r"放缓.{0,5}(?:而非|但不|不会).{0,4}(?:逆转|反转).{0,12}(?:涨势|跌势)|"
    r"slow.{0,12}(?:not|rather than).{0,6}revers.{0,15}(?:rally|decline)", re.I)
STRONG_BOUNDARY_RE = re.compile(r"[；;。！？!?]")
CLAUSE_BOUNDARY_RE = re.compile(r"[，,、；;。！？!?]")
US_RE = re.compile(r"美国|美联储|(?<![a-z])(?:US|U\.S\.|Fed|FOMC)(?![a-z])", re.I)
OTHER_CENTRAL_BANK_RE = re.compile(r"日本|日银|日央行|欧央行|欧洲央行|人民银行|中国央行|英央行|印度|澳大利亚|新西兰|挪威|"
                                   r"(?<![a-z])(?:BoJ|ECB|PBoC|BoE|RBI|RBA|RBNZ|Norges|BOT|BSP|BI)(?![a-z])|"
                                   r"Japan|India|Philippines|Thailand|Indonesia|New Zealand", re.I)
FUTURE_POLICY_RE = re.compile(r"预计|预测|预期|料将|可能|或将|将|路径|expect|forecast|could|may|will|outlook|preview", re.I)

CATALOG_COLUMNS = (
    "report_id", "filepath", "broker", "date_meta", "date_status", "topic",
    "stock_code", "company_name", "is_industry_report", "rating_raw",
    "rating_action_raw", "pages", "text_layer", "first_page_en_words",
)


def parse_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def anniversary(day):
    """Twelve calendar months inclusive; clamp Feb 29 to next Feb 28."""
    if day.year == 9999:
        return date.max
    return day.replace(year=day.year + 1, day=min(day.day, monthrange(day.year + 1, day.month)[1]))


def normalize(value):
    return unicodedata.normalize("NFKC", str(value or "")).strip()


def company_object(row):
    code, name = normalize(row.get("stock_code")).upper(), normalize(row.get("company_name"))
    if code in INDEX_CODE_TOPICS or code in OTHER_INDEX_CODES or "指数" in name:
        return None
    if code:
        return {"key": "code:" + code, "label": name or code, "kind": "company", "stock_code": code}
    # Catalog sometimes places commodity/macro labels in company_name. Do not
    # manufacture a company identity from those fields, nor from industry rows.
    if name and not row.get("is_industry_report") and not GENERIC_NAME_RE.search(name):
        if name.casefold() not in {value.casefold() for value in GENERIC_OBJECT_NAMES}:
            return {"key": "name:" + name.casefold(), "label": name, "kind": "company", "stock_code": ""}
    return None


def clause_context(title, start, end):
    left = max([m.end() for m in CLAUSE_BOUNDARY_RE.finditer(title[:start])] or [0])
    boundary = CLAUSE_BOUNDARY_RE.search(title, end)
    right = boundary.start() if boundary else len(title)
    return title[max(left, start - 14):min(right, end + 24)]


def title_signals(title):
    signals = []
    for axis, level, regex in SIGNAL_RES:
        for match in regex.finditer(title):
            # Options demand and negated views do not establish house direction.
            prefix = title[max(0, match.start() - 5):match.start()]
            if re.search(r"并非|不是|不再|不应|未必|(?:not|no)\s+$", prefix, re.I):
                continue
            local = clause_context(title, match.start(), match.end())
            if axis == "revision" and re.fullmatch(r"[a-z -]+", match.group(), re.I):
                # "Fed cuts" and "price cuts" can be observed conditions, not
                # the broker revising a forecast. Do not give them that axis.
                if not (FORECAST_RE.search(local) or RATING_RE.search(local) or TITLE_RECOMMENDATION_RE.search(local)):
                    continue
            if axis == "policy_rate" and not FUTURE_POLICY_RE.search(title):
                continue
            signals.append({"term": match.group(), "axis": axis, "level": level,
                            "start": match.start(), "end": match.end(),
                            "forecast_revision": axis == "revision" and bool(FORECAST_RE.search(local)) and not bool(RATING_RE.search(local)),
                            "rating_related": axis == "rating" or (axis == "revision" and bool(RATING_RE.search(local) or TITLE_RECOMMENDATION_RE.search(local)))})
    for match in SOFTENING_RE.finditer(title):
        signals.append({"term": match.group(), "axis": "softening", "level": None,
                        "start": match.start(), "end": match.end(),
                        "forecast_revision": False, "rating_related": False})
    return sorted(signals, key=lambda s: (s["start"], s["axis"], s["term"]))


def scope_signal(title, signal, spans):
    """Bind signals to nearest named object in the local clause, then heading.

    Clauses without a repeated object inherit the most recent object within the
    semicolon-delimited section. No team, horizon or financial causality inferred.
    """
    anchor = signal["end"] - 1 if signal["axis"] == "softening" else signal["start"]
    cuts = [m.start() for m in CLAUSE_BOUNDARY_RE.finditer(title)]
    left = max([p + 1 for p in cuts if p < anchor] or [0])
    right = min([p for p in cuts if p >= anchor] or [len(title)])
    nearby = [s for s in spans if left <= s[0] < right]
    if not nearby:
        strong_left = max([m.end() for m in STRONG_BOUNDARY_RE.finditer(title[:anchor])] or [0])
        nearby = [s for s in spans if strong_left <= s[0] <= anchor]
    if not nearby:
        return None
    preceding = [s for s in nearby if s[0] <= anchor]
    # Prefer the last preceding mention; for prefix verbs use following object.
    chosen = max(preceding, key=lambda s: (s[0], s[1] - s[0])) if preceding else min(nearby)
    return chosen[2]


def object_reports(row):
    title = normalize(row.get("topic"))
    signals = title_signals(title)
    if not signals:
        return []
    company = company_object(row)
    if company:
        return [(company, make_point(row, signals))]
    spans = []
    index_topic = INDEX_CODE_TOPICS.get(normalize(row.get("stock_code")).upper())
    if index_topic:
        spans.append((0, 0, index_topic))
    for key, regex in TOPIC_RES.items():
        for match in regex.finditer(title):
            if key == "黄金" and GOLD_EQUITY_RE.search(title):
                continue
            if key == "美联储" and not re.search(r"美联储|(?<![a-z])(?:Fed|FOMC)(?![a-z])", match.group(), re.I):
                # Generic rate cuts/hikes need an explicit US anchor, and must
                # not borrow it from a different country's central-bank clause.
                local = clause_context(title, match.start(), match.end())
                if OTHER_CENTRAL_BANK_RE.search(local) or not US_RE.search(title):
                    continue
            spans.append((match.start(), match.end(), key))
    scoped = defaultdict(list)
    for signal in signals:
        # Missing company fields must not turn a constituent's buy/sell/target
        # change into an index/commodity flip with a false compliance score of 2.
        # Index allocation tiers remain usable via the allocation axis/marker.
        if signal["axis"] == "rating" or (signal["axis"] == "revision" and signal["rating_related"]):
            continue
        key = scope_signal(title, signal, spans)
        if key is not None:
            if signal["axis"] != "policy_rate" or key == "美联储":
                scoped[key].append(signal)
    return [({"key": "topic:" + key, "label": key, "kind": "topic", "stock_code": ""}, make_point(row, found))
            for key, found in sorted(scoped.items())]


def make_point(row, signals):
    axes = defaultdict(set)
    for signal in signals:
        if signal["level"] is not None:
            axes[signal["axis"]].add(signal["level"])
    return {"report_id": row["report_id"], "date": row["date_meta"], "date_status": row["date_status"],
            "title": row.get("topic") or "", "matched_terms": sorted({s["term"] for s in signals}),
            "signals": signals, "axes": {axis: sorted(levels) for axis, levels in sorted(axes.items())},
            "rating_auxiliary": {key: row.get(key) or "" for key in ("rating_raw", "rating_action_raw")},
            "text_layer": row.get("text_layer") or "unknown", "first_page_en_words": row.get("first_page_en_words"),
            "pages": row.get("pages")}


def compare_pair(earlier, later, kind):
    """Return one provisional grade; C takes precedence for same-week conflict."""
    a, b = earlier["axes"], later["axes"]
    opposed, shifted = [], []
    for axis in sorted(set(a) & set(b)):
        # Ambiguous titles (e.g. structural bullish / tactical cautious) cannot
        # prove an A/C reversal. In particular, never compare different axes.
        if len(a[axis]) != 1 or len(b[axis]) != 1:
            continue
        x, y = a[axis][0], b[axis][0]
        if x * y < 0:
            opposed.append(axis)
        if x != y and axis in {"allocation", "rating", "view"}:
            shifted.append(axis)
    same_view = bool((set(a.get("view", [])) & set(b.get("view", []))) - {0})
    same_allocation = bool((set(a.get("allocation", [])) & set(b.get("allocation", []))) - {0})
    forecast = any(s["forecast_revision"] for s in later["signals"])
    same_revision = bool((set(a.get("revision", [])) & set(b.get("revision", []))) - {0})
    softening = same_view and any(s["axis"] == "softening" for s in later["signals"])
    repeated_tier_change = (bool(set(a.get("allocation", [])) & set(b.get("allocation", []))) and
                            any(s["axis"] == "allocation_change" for s in later["signals"]))
    # Forecast cuts and raises can coexist with a maintained bullish outlook.
    # Treat that combination as B, not an A based solely on revision verbs.
    changes = sorted(set(opposed + shifted))
    if same_view and forecast:
        changes = [axis for axis in changes if axis != "revision"]
    same_week = parse_date(earlier["date"]).isocalendar()[:2] == parse_date(later["date"]).isocalendar()[:2]
    if opposed and same_week and changes:
        grade, basis, axes = "C", "same_iso_week_opposed_titles_teams_unverified", changes
    elif changes and earlier["date"] != later["date"]:
        grade, basis, axes = "A", "opposite_direction_or_level_change", changes
    elif earlier["date"] != later["date"] and repeated_tier_change:
        grade, basis, axes = "A", "explicit_allocation_change_in_title_prior_level_unknown", ["allocation"]
    elif earlier["date"] != later["date"] and forecast and (same_view or same_allocation or same_revision):
        grade, basis, axes = "B", "same_direction_forecast_revision", ["revision"]
    elif earlier["date"] != later["date"] and softening:
        grade, basis, axes = "B", "same_direction_softening_no_numeric_revision_extracted", ["softening"]
    else:
        return None
    rating_reliant = kind == "company" and (
        bool(set(axes) & {"rating", "allocation"}) or
        (axes == ["revision"] and any(s["rating_related"] for p in (earlier, later) for s in p["signals"])))
    return {"earlier_report_id": earlier["report_id"], "later_report_id": later["report_id"],
            "grade_candidate": grade, "match_basis": basis, "axes": axes, "rating_reliant": rating_reliant}


def score_candidate(obj, points, grade, pairs):
    dates = len({p["date"] for p in points})
    english = sum(p["text_layer"] == "en" and isinstance(p["first_page_en_words"], int)
                  and p["first_page_en_words"] > 0 for p in points)
    ratio = english / len(points)
    # SOP evidence score proxy only: the catalog describes first pages. Never
    # claim body readability, numeric page anchors or the full 2 points verified.
    evidence = 2 if dates >= 3 and english == len(points) else (1 if dates >= 2 and english else 0)
    heat = HEAT_MAP.get(obj["label"], 0)
    if obj["kind"] == "company":
        heat = max([HEAT_MAP[key] for key, regex in TOPIC_RES.items() if regex.search(obj["label"])] or [0])
    reliance = sum(p["rating_reliant"] for p in pairs) / len(pairs)
    compliance = (0 if reliance >= 0.5 else 1) if obj["kind"] == "company" else 2
    scores = {"heat": heat, "change_strength": 2 if grade == "A" else 1,
              "reason_clarity": None, "evidence_availability": evidence,
              "teaching_value": None, "card_compliance": compliance}
    return scores, {"reason_clarity": "待人工", "teaching_value": "待人工",
                    "evidence_availability": "元数据估分；正文文字层、数字页码待人工",
                    "card_compliance": "仅个股评级/配置变动为主，0分不选" if compliance == 0 else
                    ("个股非评级主导，替代方案待人工" if compliance == 1 else "主题对象可用指数/大宗/行业讲解，仍须人工核卡片")}, {
                        "timepoint_dates_count": dates, "reports_count": len(points),
                        "english_first_page_reports": english, "english_first_page_ratio": ratio,
                        "rating_reliant_pair_ratio": reliance}


def make_candidates(rows):
    stats = Counter(input_rows=len(rows))
    unique = {}
    def priority(row):
        return (row.get("date_status") not in ALLOWED_DATE_STATUSES or parse_date(row.get("date_meta")) is None,
                row.get("date_status") != "agree", row.get("filepath") or "", json.dumps(row, sort_keys=True, ensure_ascii=False))
    for row in sorted(rows, key=priority):
        if not row.get("report_id"):
            raise ValueError("catalog row lacks report_id")
        unique.setdefault(row["report_id"], row)
    stats.update(unique_reports=len(unique), duplicate_rows_collapsed=len(rows) - len(unique))
    groups, objects = defaultdict(list), {}
    valid_dates = []
    for row in unique.values():
        if row.get("date_status") not in ALLOWED_DATE_STATUSES:
            stats["excluded_date_status"] += 1
            continue
        if parse_date(row.get("date_meta")) is None:
            stats["excluded_invalid_date"] += 1
            continue
        valid_dates.append(row["date_meta"])
        broker = normalize(row.get("broker"))
        if not broker or broker == "unknown":
            stats["excluded_unknown_broker"] += 1
            continue
        entries = object_reports(row)
        stats["reports_with_scoped_title_signals"] += bool(entries)
        for obj, point in entries:
            key = (broker, obj["key"])
            groups[key].append(point)
            if key not in objects or obj["label"] < objects[key]["label"]:
                objects[key] = obj
    candidates = []
    for key, points in sorted(groups.items()):
        points.sort(key=lambda p: (p["date"], p["report_id"]))
        by_grade = defaultdict(list)
        for j, later in enumerate(points):
            for earlier in points[:j]:
                if parse_date(later["date"]) > anniversary(parse_date(earlier["date"])):
                    continue
                pair = compare_pair(earlier, later, objects[key]["kind"])
                if pair:
                    pair["start"], pair["end"] = earlier["date"], later["date"]
                    by_grade[pair["grade_candidate"]].append(pair)
        # Merge pairs into bounded, latest-first episodes per broker/object/grade.
        # No transitive chaining: each episode's entire span remains <=12 months.
        # Overlapping episodes can exist; every eligible pair is assigned once.
        for grade, pending in sorted(by_grade.items()):
            while pending:
                end = max(p["end"] for p in pending)
                included = [p for p in pending if parse_date(end) <= anniversary(parse_date(p["start"]))]
                pending = [p for p in pending if parse_date(end) > anniversary(parse_date(p["start"]))]
                start = min(p["start"] for p in included)
                members = [p for p in points if start <= p["date"] <= end]
                included.sort(key=lambda p: (p["start"], p["end"], p["earlier_report_id"], p["later_report_id"]))
                scores, statuses, metrics = score_candidate(objects[key], members, grade, included)
                identity = [*key, grade, start, end, [p["report_id"] for p in members]]
                flip_id = "flip_" + hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()[:16]
                candidate = {"schema": "flip-candidate/v1", "candidate_id": flip_id,
                             "broker": key[0], "object": objects[key], "grade_candidate": grade,
                             "status": "候选，待正文核实", "window_start": start, "window_end": end,
                             "timepoints": members, "matched_pairs": included,
                             "initial_scores": scores, "score_status": statuses, "evidence_metrics": metrics,
                             "total_score_lower_bound": sum(v for v in scores.values() if v is not None),
                             "total_score_note": "机器估分的已填项合计（/12）；不是已核实SOP总分，待人工两项按0计",
                             "selection_blocked": scores["card_compliance"] == 0}
                candidates.append(candidate)
    candidates.sort(key=lambda c: (-c["total_score_lower_bound"], c["selection_blocked"],
                                   -date.fromisoformat(c["window_end"]).toordinal(),
                                   c["broker"], c["object"]["key"], c["grade_candidate"], c["candidate_id"]))
    stats["groups_with_title_signals"] = len(groups)
    stats["candidate_count"] = len(candidates)
    return candidates, dict(stats), {"start": min(valid_dates, default=None), "end": max(valid_dates, default=None)}


def regressions(candidates):
    result = []
    for label, key, expected in (("高盛·黄金", "黄金", "B"), ("高盛·港股", "港股/恒生", None), ("高盛·原油", "原油", None)):
        matches = [c for c in candidates if c["broker"] == "高盛" and c["object"]["key"] == "topic:" + key
                   and (expected is None or c["grade_candidate"] == expected)]
        result.append({"label": label, "expected_grade": expected or "任意候选", "passed": bool(matches),
                       "candidate_ids": [c["candidate_id"] for c in matches],
                       "match_bases": sorted({p["match_basis"] for c in matches for p in c["matched_pairs"]})})
    return result


def md(value):
    return str(value).replace("|", "\\|").replace("\n", " ").replace("\r", " ")


def candidate_table(candidates):
    lines = ["|机构|对象|等级候选|时间点（独立日期/报告）与范围|初分下限 /12|热/变/证/规|", "|---|---|---|---|---:|---|"]
    for c in candidates:
        metrics, s = c["evidence_metrics"], c["initial_scores"]
        obj = c["object"]["label"] + (" (" + c["object"]["stock_code"] + ")" if c["object"]["stock_code"] else "")
        lines.append("|" + "|".join(md(v) for v in (c["broker"], obj, c["grade_candidate"] + " 候选",
                     f"{metrics['timepoint_dates_count']}日/{metrics['reports_count']}篇；{c['window_start']}–{c['window_end']}",
                     str(c["total_score_lower_bound"]) + ("（合规0，不选）" if c["selection_blocked"] else ""),
                     "/".join(str(s[k]) for k in ("heat", "change_strength", "evidence_availability", "card_compliance")))) + "|")
    return lines


def render_report(candidates, stats, coverage, provenance):
    grades = Counter(c["grade_candidate"] for c in candidates)
    blocked = sum(c["selection_blocked"] for c in candidates)
    lines = ["# E-034 投行变脸：元数据候选", "",
             f"生成：{datetime.now().astimezone().isoformat(timespec='seconds')}；R020；Codex / GPT-6，精确服务版本 unknown。",
             "状态：REVIEW，待 Claude 验收。以下等级全部是候选，不是机构转向、预测数字或团队分歧的已核事实。", "",
             "## 输入与数量", "",
             f"- 只读 `{provenance['catalog']}`；SHA256 `{provenance['sha256']}`；输入前后哈希、大小及纳秒修改时间一致。",
             f"- catalog {stats['input_rows']:,} 行，唯一 report_id {stats['unique_reports']:,}，折叠重复副本 {stats['duplicate_rows_collapsed']:,}。",
             f"- 元数据有效日期范围 {coverage['start']}–{coverage['end']}；未指定月份，扫描全 catalog 的合格日期。",
             f"- 排除日期状态 {stats.get('excluded_date_status', 0):,} 篇、无效 date_meta {stats.get('excluded_invalid_date', 0):,} 篇、未知机构 {stats.get('excluded_unknown_broker', 0):,} 篇。",
             f"- 候选 **{len(candidates):,}**：A **{grades['A']:,}** / B **{grades['B']:,}** / C **{grades['C']:,}**；其中合规 0 分不选 **{blocked:,}**。",
             "- 数量单位是“机构×对象×等级×有界时间窗”，不是独立机构对象数；不同等级、重叠窗口与主题可能共用报告，不能相加当唯一研报数。", "",
             "## 规则与估分口径", "",
             "1. 只用标题与 catalog 字段；不连接 events 数据库，events 只用于了解既有写法。机构按 catalog 名称精确分组，不猜同义机构或团队。公司优先完整股票代码、无代码时用公司名，不跨代码/名称合并；MXCN/HSI/CSI300 等明确指数代码归主题。公司专报不进入主题；黄金另排除黄金周、矿业与黄金股，避免把老铺黄金评级当金价预测。",
             "2. 主题、方向与热度常量见 find_flips.py。多对象标题按最近子句对象归属，缺对象的子句继承同一分号段前文；属于启发式，不能确认对象、期限、指标、团队或真正立场。否定词和看涨期权尽量排除，仍可能误判。rating_raw/rating_action_raw 仅附录，不单独触发。",
             "3. date_meta 仅接受 agree/filename_vs_meta，后者有日期分歧。按 report_id 折叠副本，优先有效日期、agree、路径字典序；不同 ID 的同日版本保留，但同日只算一个证据时间点。日期未核实为真实发行日。",
             "4. 配对上限为包含边界的 12 个自然月（闰日到次年 2 月末）；不把相邻小间隔串成超窗事件。同周指 ISO 年/周（周一至周日），同周相反优先 C；不同报告不代表不同团队，团队待核。A 用同一信号轴的相反方向或档位变化；B 用同向的预测修订。",
             "5. B 另保守收录“放缓而非逆转涨势/跌势”与另一份同向报告的组合，match_basis 单列 same_direction_softening_no_numeric_revision_extracted；这里只推断方向保留、力度减弱，未提取或确认下调预测，更未验证 ≥5%。这条一般规则不指定高盛或黄金，也不导入 E-033 的正文数字。",
             "   A 另收录不同日期重复出现明确调档（如“降至均配”）且现档一致的标题，match_basis=explicit_allocation_change_in_title_prior_level_unknown；旧档位未知，两个日期可能重复描述同一次调整，不构成两次调整或已经取得旧档证据。按任务卡“档位变化”暂列 A，正文核实后可能改 B。主题排除个股买卖/目标价信号，不能凭缺失公司字段取得合规 2 分。",
             "   通用降息/加息须有美国锚点并排除邻近其他央行；政策利率信号还须有预测/路径用词。英文 cuts/raises 等须有预测或评级语境，不把实际降息、房企降价直接当成机构修订。残留的问句、情景、指标或期限差异仍待人工判断。",
             "6. 配对按机构/对象/等级自最新末日向前收纳，整个候选窗口始终 ≤12 个月；保留窗内带方向词的报告、全部命中配对和信号。候选可重叠，不声称相互独立。",
             "7. 热度为固定词表，默认个股 0。变化强度依任务卡 A=2/B=1/C=1（SOP 原表 C=0；本工具用任务卡口径）。理由清晰/教学价值=null，状态待人工；总分下限是机器已填项之和，不是专业核实的最低保证或 ≥8 分备料许可。",
             "8. 证据：≥3 个独立日期且所有报告首页 en/英文词数>0 估 2；≥2 日且至少一份满足估 1；否则 0。报告保留比例。首页 en 绝不保证正文可读，E-033 已有反例；数字、页码、正文与理由完全待核。",
             "9. 卡片：主题 2；个股配对中评级/配置变化为主（≥50%）记 0 并阻止选用；其他个股估 1，替代方案待核。按已填项合计降序、合规状态、末日、稳定标识排序；合规 0 仍可供审计但不能选题。", "",
             "## 按初分前 30", ""]
    lines += candidate_table(candidates[:30])
    lines += ["", "## 高盛单列前 10", ""]
    lines += candidate_table([c for c in candidates if c["broker"] == "高盛"][:10])
    lines += ["", "## 已知例子回归", "", "只验是否出现预期候选；PASS 不表示正文或金融判断通过。"]
    for r in regressions(candidates):
        lines += ["", f"- {r['label']}（{r['expected_grade']}）：{'PASS' if r['passed'] else 'FAIL'}；候选 {', '.join(r['candidate_ids']) or '无'}；依据 {', '.join(r['match_bases']) or '无'}。"]
    lines += ["", "E-033 已核的高盛黄金是 B；本工具只以标题的方向减弱线索召回，不能重复证明那次下调。高盛原油仅作任务卡回归，题材库已因热度低放弃，不代表建议重新选用。", "",
              "## 用法与未验证项", "", "```sh",
              "PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/find_flips.py",
              "PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_find_flips.py", "```", "",
              "目录只有 flips.jsonl（完整候选与信号）及本报告；测试夹具、输入快照与验证记录保留在 tmp/codex_runs/E-034/。同输入候选 ID 与 JSONL 稳定；报告生成时间随运行更新。",
              "未验证：正文等级、预测期限/口径/幅度、每次变动理由、不同团队、真实发行日期、正文英文可读性、数字页码、金融专业判断、全库召回率/误报率与卡片最终合规。无网络、PDF、rag_data 或源库访问，无 Git 写操作、删除、依赖安装或发布；看板/日志由 Claude 验收后串行汇总。", ""]
    return "\n".join(lines)


def fingerprint(path):
    stat = path.stat()
    return {"sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "bytes": stat.st_size,
            "mtime_ns": stat.st_mtime_ns}


def validate_paths(catalog, out):
    catalog, out = Path(catalog).resolve(), Path(out).resolve()
    if not (catalog == DEFAULT_CATALOG or catalog.is_relative_to(RUN_ROOT)) or catalog.suffix != ".sqlite":
        raise ValueError("--catalog must be catalog_v1/catalog.sqlite or an E-034 synthetic SQLite")
    if not (out == DEFAULT_OUT or out.is_relative_to(RUN_ROOT)):
        raise ValueError("--out must be flips_v1 or inside tmp/codex_runs/E-034")
    for name in ("flips.jsonl", "report.md"):
        if (out / name).resolve().parent != out or (out / name).resolve() == catalog:
            raise ValueError("output symlink/path escapes the allowed output directory")
    for suffix in ("-wal", "-journal"):
        sidecar = Path(str(catalog) + suffix)
        if sidecar.exists() and sidecar.stat().st_size:
            raise ValueError("active catalog sidecar; immutable snapshot is not safe")
    return catalog, out


def build(catalog=DEFAULT_CATALOG, out=DEFAULT_OUT):
    catalog, out = validate_paths(catalog, out)
    before = fingerprint(catalog)
    with closing(sqlite3.connect(catalog.as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        conn.execute("PRAGMA query_only=ON")
        conn.row_factory = sqlite3.Row
        rows = [dict(row) for row in conn.execute("SELECT " + ",".join(CATALOG_COLUMNS) + " FROM catalog")]
    candidates, stats, coverage = make_candidates(rows)
    if fingerprint(catalog) != before:
        raise ValueError("catalog changed during candidate detection; no output written")
    provenance = {"catalog": str(catalog.relative_to(ROOT)), **before}
    out.mkdir(parents=True, exist_ok=True)
    (out / "flips.jsonl").write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in candidates), encoding="utf-8")
    (out / "report.md").write_text(render_report(candidates, stats, coverage, provenance), encoding="utf-8")
    return {"out": str(out.relative_to(ROOT)), "candidate_count": len(candidates),
            "grade_distribution": {grade: sum(c["grade_candidate"] == grade for c in candidates) for grade in "ABC"},
            "selection_blocked_count": sum(c["selection_blocked"] for c in candidates),
            "stats": stats, "coverage": coverage, "catalog_provenance": provenance,
            "regressions": regressions(candidates)}


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    cli.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = cli.parse_args(argv)
    try:
        print(json.dumps(build(args.catalog, args.out), ensure_ascii=False, indent=2))
    except (ValueError, OSError, sqlite3.Error) as exc:
        cli.exit(1, f"find_flips: {exc}\n")


if __name__ == "__main__":
    main()
