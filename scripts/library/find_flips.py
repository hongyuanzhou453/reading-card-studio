#!/usr/bin/env python3
"""E-035: metadata-only flip candidates, never a finding about report bodies.

Directory contract: flips_v2/{flips.jsonl,report.md}; retained synthetic catalogs
and verification evidence: tmp/codex_runs/E-035/. --v1 replays E-034 detection
into E-035/v1_replay, never overwriting flips_v1. Standard library only. Run as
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
DEFAULT_OUT = ROOT / "content/private/library/flips_v2"
RUN_ROOT = ROOT / "tmp/codex_runs/E-035"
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

# V1 SOP §3 topic heat. V1 unlisted company names default to 0; v2 companies
# use COMPANY_HEAT_TABLE and catalog counts. None of these measure traffic.
HEAT_MAP = {
    "黄金": 2, "原油": 0, "A股": 2, "港股/恒生": 2, "MSCI中国": 2,
    "中国股票": 2, "人民币": 2, "美元": 0, "日元": 0, "中国房地产": 2,
    "存储/内存": 2, "智能手机": 2, "AI资本开支": 1, "半导体设备": 1,
    "白酒/茅台": 1, "新能源车": 1, "美联储": 1, "美国通胀": 1, "中国经济/GDP": 2,
}

# E-035 fixed Chinese-social-topic heuristic, NOT measured traffic/popularity.
# Match company names (bounded English aliases), or explicit stock codes. Only
# Huawei-related status may come from the title; mentioning another hot stock
# in a peer's title must not transfer that stock's heat to the peer.
COMPANY_HEAT_TABLE = {
    "英伟达": (r"英伟达|\bNVIDIA\b", "NVDA"),
    "苹果": (r"苹果|\bApple\b", "AAPL"),
    "特斯拉": (r"特斯拉|\bTesla\b", "TSLA"),
    "台积电": (r"台积电|台積電|\bTSMC\b|Taiwan Semiconductor", "TSM|2330"),
    "微软": (r"微软|\bMicrosoft\b", "MSFT"),
    "谷歌/Alphabet": (r"谷歌|\b(?:Google|Alphabet)\b", "GOOG|GOOGL"),
    "Meta": (r"\bMeta\b|\bFacebook\b", "META"),
    "亚马逊": (r"亚马逊|\bAmazon\b", "AMZN"),
    "腾讯": (r"腾讯(?!音乐)|騰訊(?!音樂)|\bTencent\b(?!\s+Music)", "0700|700|TCEHY"),
    "阿里巴巴": (r"阿里(?:巴巴)?(?!巴巴|健康|影业|影業)|\bAlibaba\b(?!\s+(?:Health|Pictures))", "BABA|9988"),
    "美团": (r"美团|美團|\bMeituan\b", "3690"),
    "拼多多": (r"拼多多|\bPinduoduo\b|\bPDD\b", "PDD"),
    "小米": (r"小米|\bXiaomi\b", "1810"),
    "比亚迪": (r"比亚迪(?!电子)|比亞迪(?!電子)|\bBYD\b(?!\s+Electronic)", "1211|01211|002594"),
    "宁德时代": (r"宁德时代|寧德時代|\bCATL\b|Contemporary Amperex", "300750|3750"),
    "贵州茅台": (r"贵州茅台|貴州茅台|\b(?:Kweichow )?Moutai\b", "600519"),
    "泡泡玛特": (r"泡泡玛特|泡泡瑪特|\bPop Mart\b", "9992"),
    "中芯国际": (r"中芯国际|中芯國際|\bSMIC\b|Semiconductor Manufacturing International", "0981|981|688981"),
    "华为相关": (r"华为|華為|\bHuawei\b", ""),
    "理想": (r"理想(?:汽车)?|\bLi Auto\b", "LI|2015"),
    "蔚来": (r"蔚来|蔚來|\bNIO\b", "NIO|9866"),
    "小鹏": (r"小鹏|小鵬|\bXPeng\b", "XPEV|9868"),
    "博通": (r"博通|\bBroadcom\b", "AVGO"),
    "AMD": (r"\bAMD\b|Advanced Micro Devices|超微半导体", "AMD"),
}
MAJOR_BROKERS = ("高盛", "摩根士丹利", "摩根大通", "美银", "花旗", "瑞银", "德银", "野村", "巴克莱", "汇丰", "杰富瑞", "伯恩斯坦")

# Five ordinal buckets, compared only WITHIN the same institution/company:
# +2 buy/买入, +1 overweight/outperform/增持/跑赢, 0 hold/neutral/持有/中性,
# -1 underweight/underperform/减持/跑输, -2 sell/卖出. These are title/metadata
# aliases, not a claim that banks' formal rating systems are equivalent.
RATING_TIERS = (
    (2, r"强烈买入|买入|\b(?:strong buy|buy)\b"),
    (1, r"增持|超配|跑赢(?:大市|行业|市场|同业)?|优于大市|\b(?:overweight|outperform|accumulate|OW)\b"),
    (0, r"持有|中性|均配|标配|与大市同步|\b(?:hold|neutral|equal[- ]weight|market[- ]perform|market[- ]weight|EW)\b"),
    (-1, r"减持|低配|跑输(?:大市|行业|市场|同业)?|弱于大市|\b(?:underweight|underperform|reduce|UW)\b"),
    (-2, r"强烈卖出|卖出|\b(?:strong sell|sell)\b"),
)
RATING_TIER_RES = [(level, re.compile(pattern, re.I)) for level, pattern in RATING_TIERS]
ACTION_RE = re.compile(r"上调|上修|调高|提高|升至|下调|下修|调低|调降|降低|降至|\b(?:raise[sd]?|raising|increase[sd]?|cut(?:s|ting)?|lower(?:s|ed|ing)?|upgrade[sd]?|downgrade[sd]?)\b", re.I)
DOWN_ACTION_RE = re.compile(r"下调|下修|调低|调降|降低|降至|\b(?:cut|lower|downgrade)", re.I)
TARGET_RE = re.compile(r"目标价(?:格)?|price target|target price|\bPT\b", re.I)
EARNINGS_RE = re.compile(r"盈利(?:预测|预期)?|利润预测|每股收益|\bEPS\b|earnings (?:forecast|estimat|projection)|(?:forecast|estimat).{0,8}earnings", re.I)

# (axis, level, regex). Levels compare ONLY within an axis: a rate hike is not
# an optimistic market view; rising risks are adverse, falling risks favorable.
# V1 rules: maintain/initiation are markers, never changes alone. English ratings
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


def object_reports(row, *, v1=False):
    if not v1 and company_object(row):
        return company_reports_v2(row)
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


def compare_pair(earlier, later, kind, *, v1=False):
    """One candidate grade; v1/topic conflicts in the same ISO week prefer C."""
    if not v1 and kind == "company":
        return compare_company_v2(earlier, later)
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


def score_candidate(obj, points, grade, pairs, *, v1=False, company_counts=None):
    if not v1:
        return score_v2(obj, points, grade, pairs, company_counts or {})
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


def company_report_counts(rows):
    """Count distinct catalog IDs, including all date statuses, never copies.

    Counts union exact company-name matches across code suffixes for heat ONLY.
    Detection still uses the full code/name identity and never joins tickers.
    """
    by_key, by_name, names = defaultdict(set), defaultdict(set), defaultdict(set)
    for row in rows:
        obj = company_object(row)
        if obj:
            name = normalize(obj["label"]).casefold()
            by_key[obj["key"]].add(row["report_id"])
            by_name[name].add(row["report_id"])
            names[obj["key"]].add(name)
    return {key: len(ids.union(*(by_name[name] for name in names[key]))) for key, ids in by_key.items()}


def company_heat(obj, points, counts):
    reports = [r for p in points for r in p.get("reports", [p])]
    labels = [obj["label"]] + [r.get("company_label", "") for r in reports]
    code = obj["stock_code"].upper()
    for label, (pattern, tickers) in COMPANY_HEAT_TABLE.items():
        if any(re.search(pattern, name, re.I) for name in labels):
            return 2, "固定个股热度表：" + label
        if tickers and re.fullmatch(r"(?:" + tickers + r")(?:[. ][A-Z]+)?", code):
            return 2, "固定个股热度表代码：" + label
        if label == "华为相关" and any(re.search(pattern, r["title"], re.I) for r in reports):
            return 2, "标题明确涉及华为；关联程度待正文核实"
    count = counts.get(obj["key"], 0)
    return (1 if count >= 30 else 0), f"catalog 同公司去重报告 {count} 篇；≥30 篇记1分"


def rating_signals(text, source):
    found = []
    for level, regex in RATING_TIER_RES:
        for match in regex.finditer(text):
            prefix = text[max(0, match.start() - 12):match.start()]
            if re.search(r"并非|不是|不再|未必|(?:not|no)\s+$", prefix, re.I):
                continue
            # In explicit from/to constructions retain the destination only,
            # rather than combining historical and current tiers on one date.
            if re.search(r"(?:从|由|\bfrom)\s*$", prefix, re.I):
                continue
            found.append({"term": match.group(), "axis": "rating", "level": level,
                          "start": match.start(), "end": match.end(), "source": source,
                          "forecast_revision": False, "rating_related": True})
    return found


def target_change_pct(clause):
    # Only explicit target-change percentages or explicit old/new target prices.
    # Never use upside potential, EPS percentages, or other clauses as magnitude.
    number = r"[$￥¥€£]?\s*(\d+(?:\.\d+)?)\s*(?:元|美元|港元|港币|美金|HKD|USD)?"
    for pattern in (
        r"(?:从|由|\bfrom\b)\s*" + number + r"\s*(?:上调|下调|上修|下修|调高|调低)?\s*(?:至|到|\bto\b)\s*" + number,
    ):
        match = re.search(pattern, clause, re.I)
        if match and float(match[1]):
            return abs(float(match[2]) / float(match[1]) - 1) * 100
    match = re.search(r"(?:上调|下调|上修|下修|调高|调低)\s*(?:目标价)?\s*(\d+(?:\.\d+)?)\s*%", clause)
    return float(match[1]) if match else None


def target_price_value(title):
    """One explicit new target with currency, for cover scoring only.

    Do not compare multi-listing/currency targets, bare numbers, upside space,
    or currency changes. All arithmetic is still unverified title arithmetic.
    """
    if re.search(r"(?:元|币|幣)\s*[、,]\s*\d", title):
        return None
    currency = r"新台币|新台幣|NT\$|TWD|港币|港幣|港元|HK\$|HKD|美元|US\$|USD|\$|人民币|人民幣|RMB|CNY|韩元|韓元|KRW|日元|JPY|€|EUR|元"
    pattern = (r"(?:目标价(?:格)?|price target|target price|\bPT\b)\s*"
               r"(?:上调|下调|上修|下修|调高|调低|提高|降低)?\s*(?:至|到|为|to|at)\s*"
               r"(?P<before>" + currency + r")?\s*(?P<value>\d+(?:,\d{3})*(?:\.\d+)?)\s*"
               r"(?P<scale>万)?\s*(?P<after>" + currency + r")?")
    matches = list(re.finditer(pattern, title, re.I))
    if len(matches) != 1:
        return None
    match = matches[0]
    unit = match["before"] or match["after"]
    if not unit:
        return None
    units = (("TWD", r"台|NT\$|TWD"), ("HKD", r"港|HK\$|HKD"), ("USD", r"美元|US\$|USD|^\$$"),
             ("CNY", r"人民币|人民幣|RMB|CNY|^元$"), ("KRW", r"韩|韓|KRW"), ("JPY", r"日|JPY"), ("EUR", r"€|EUR"))
    normalized_unit = next((name for name, regex in units if re.search(regex, unit, re.I)), None)
    return {"currency": normalized_unit, "value": float(match["value"].replace(",", "")) * (10000 if match["scale"] else 1)}


def target_pair_pct(earlier, later):
    values = []
    for point in (earlier, later):
        targets = {(r["target_price_value"]["currency"], r["target_price_value"]["value"])
                   for r in point.get("reports", [point]) if r.get("target_price_value")}
        if len(targets) != 1:
            return None
        values.append(next(iter(targets)))
    (unit_a, old), (unit_b, new) = values
    return abs(new / old - 1) * 100 if old and unit_a and unit_a == unit_b else None


def company_reports_v2(row):
    title, obj = normalize(row.get("topic")), company_object(row)
    signals = [s for s in title_signals(title) if s["axis"] not in {"rating", "allocation", "allocation_change", "revision"}]
    signals += rating_signals(title, "title")
    signals += rating_signals(normalize(row.get("rating_raw")), "rating_raw")
    signals += rating_signals(normalize(row.get("rating_action_raw")), "rating_action_raw")
    # Actions are evidence markers, never an invented tier. An upgrade followed
    # by downgrade cannot prove a cross-tier change if both tier levels lack.
    for source in ("rating_raw", "rating_action_raw"):
        for match in ACTION_RE.finditer(normalize(row.get(source))):
            signals.append({"term": match.group(), "axis": "rating_action",
                            "level": -1 if DOWN_ACTION_RE.search(match.group()) else 1,
                            "source": source, "start": match.start(), "end": match.end(),
                            "forecast_revision": False, "rating_related": True})
    # Bind each verb to the nearest explicitly named metric in its clause.
    # Thus '上调目标价、下调盈利预测' does not become a target reversal.
    for clause_match in re.finditer(r"(?:[^，,、；;。！？!?]|(?<=\d)[，,](?=\d))+", title):
        clause, offset = clause_match.group(), clause_match.start()
        metrics = [(m, axis) for regex, axis in ((TARGET_RE, "target_price_revision"), (EARNINGS_RE, "earnings_revision"))
                   for m in regex.finditer(clause)]
        for action in ACTION_RE.finditer(clause):
            if re.search(r"并非|不是|不再|未必|(?:not|no)\s+$", clause[max(0, action.start() - 6):action.start()], re.I):
                continue
            if not metrics:
                continue
            metric, axis = min(metrics, key=lambda item: (max(item[0].start() - action.end(), action.start() - item[0].end(), 0), item[0].start()))
            if max(metric.start() - action.end(), action.start() - metric.end(), 0) > 18:
                continue
            signals.append({"term": action.group() + "→" + metric.group(), "axis": axis,
                            "level": -1 if DOWN_ACTION_RE.search(action.group()) else 1,
                            "source": "title", "start": offset + action.start(), "end": offset + action.end(),
                            "forecast_revision": True, "rating_related": axis == "target_price_revision",
                            "target_change_pct": target_change_pct(clause) if axis == "target_price_revision" else None})
    if not signals:
        return []
    point = make_point(row, sorted(signals, key=lambda s: (s.get("source", "title"), s["start"], s["axis"], s["term"])))
    point["company_label"] = obj["label"]
    point["target_price_value"] = target_price_value(title)
    return [(obj, point)]


def merge_same_day(points):
    days = defaultdict(list)
    for point in points:
        days[point["date"]].append(point)
    merged = []
    for day, reports in sorted(days.items()):
        reports.sort(key=lambda p: p["report_id"])
        point = dict(reports[0])
        signals = [{**s, "report_id": r["report_id"]} for r in reports for s in r["signals"]]
        axes = defaultdict(set)
        for s in signals:
            if s["level"] is not None:
                axes[s["axis"]].add(s["level"])
        point.update(report_ids=[r["report_id"] for r in reports], reports=reports,
                     titles=[r["title"] for r in reports], signals=signals,
                     matched_terms=sorted({s["term"] for s in signals}),
                     axes={k: sorted(v) for k, v in sorted(axes.items())})
        merged.append(point)
    return merged


def compare_company_v2(earlier, later):
    a, b = earlier["axes"], later["axes"]
    changed, revisions = [], []
    for axis in ("rating", "target_price_revision"):
        if len(a.get(axis, [])) == len(b.get(axis, [])) == 1 and a[axis] != b[axis]:
            changed.append(axis)
    if changed:
        grade = "C" if earlier["date"] == later["date"] else "A"
        basis = "same_day_company_conflict_teams_unverified" if grade == "C" else "company_rating_tier_or_target_direction_change"
        axes = changed
    else:
        for axis in ("target_price_revision", "earnings_revision"):
            if earlier["date"] != later["date"] and len(a.get(axis, [])) == len(b.get(axis, [])) == 1 and a[axis] == b[axis]:
                revisions.append(axis)
        if revisions:
            grade, basis, axes = "B", "same_direction_company_revision_magnitude_unverified", revisions
        else:
            # Keep v1's operating-view leads, but never compare action markers or
            # earnings verbs as rating levels. Weekly C remains for view leads.
            skip = {"rating", "rating_action", "target_price_revision", "earnings_revision"}
            old, new = ({**p, "axes": {k: v for k, v in p["axes"].items() if k not in skip}}
                        for p in (earlier, later))
            return compare_pair(old, new, "company", v1=True)
    return {"earlier_report_id": earlier["report_id"], "later_report_id": later["report_id"],
            "earlier_report_ids": earlier.get("report_ids", [earlier["report_id"]]),
            "later_report_ids": later.get("report_ids", [later["report_id"]]),
            "grade_candidate": grade, "match_basis": basis, "axes": axes,
            "rating_reliant": bool(set(axes) & {"rating", "target_price_revision"}),
            "target_change_pct": target_pair_pct(earlier, later) if "target_price_revision" in axes else None,
            "magnitude_status": "幅度待正文核实" if grade == "B" else "等级、理由与期限待正文核实",
            "rating_source_note": "评级元数据/标题别名可能不一致，不等于已核实调档；须正文核对该行评级体系"}


def score_v2(obj, points, grade, pairs, company_counts):
    reports = [r for p in points for r in p["reports"]]
    # Reuse the unchanged v1 first-page proxy on the underlying reports.
    scores, statuses, metrics = score_candidate(obj, reports, grade, pairs, v1=True)
    if obj["kind"] == "company":
        heat, heat_status = company_heat(obj, points, company_counts)
        target_only = all(p["axes"] == ["target_price_revision"] for p in pairs)
        changes = [s.get("target_change_pct") for p in points for s in p["signals"] if s["axis"] == "target_price_revision"]
        pair_changes = [p.get("target_change_pct") for p in pairs]
        small_only = target_only and (
            (pair_changes and all(x is not None and x < 10 - 1e-9 for x in pair_changes)) or
            (changes and all(x is not None and x < 10 - 1e-9 for x in changes)))
        cover = 0 if small_only else (2 if grade == "A" else 1)
        metrics["catalog_company_reports_count"] = company_counts.get(obj["key"], 0)
    else:
        heat, heat_status, cover = HEAT_MAP.get(obj["label"], 0), "沿用 v1 主题热度表", 2
    scores.pop("card_compliance")
    statuses.pop("card_compliance")
    scores.update(heat=heat, change_strength={"A": 2, "B": 1, "C": 0}[grade], cover_explainability=cover)
    statuses.update(heat=heat_status,
                    cover_explainability="仅标题可算的目标价变化均<10%，封面0分不选；正文待核" if cover == 0 else
                    "D-020：封面只写方向，不写目标价数字；实际文案待人工核实",
                    magnitude="幅度待正文核实（B：目标价≥10%；价格/盈利预测≥5%）" if grade == "B" else "等级与每次理由待正文核实")
    metrics["merged_timepoints_count"] = len(points)
    return scores, statuses, metrics


def make_candidates(rows, *, v1=False):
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
    company_counts = company_report_counts(unique.values()) if not v1 else {}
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
        entries = object_reports(row, v1=v1)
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
        if not v1:
            # Preserve same-day disagreement leads without inventing two dates.
            for j, later in enumerate(points):
                for earlier in reversed(points[:j]):
                    if earlier["date"] != later["date"]:
                        break
                    pair = compare_pair(earlier, later, objects[key]["kind"])
                    if pair and pair["grade_candidate"] == "C":
                        pair["start"] = pair["end"] = later["date"]
                        by_grade["C"].append(pair)
            points = merge_same_day(points)
        for j, later in enumerate(points):
            for earlier in points[:j]:
                if parse_date(later["date"]) > anniversary(parse_date(earlier["date"])):
                    continue
                pair = compare_pair(earlier, later, objects[key]["kind"], v1=v1)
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
                scores, statuses, metrics = score_candidate(objects[key], members, grade, included,
                                                            v1=v1, company_counts=company_counts)
                identity = [*key, grade, start, end, [p["report_id"] for p in members]]
                flip_id = "flip_" + hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()[:16]
                candidate = {"schema": "flip-candidate/v1" if v1 else "flip-candidate/v2", "candidate_id": flip_id,
                             "broker": key[0], "object": objects[key], "grade_candidate": grade,
                             "status": "候选，待正文核实", "window_start": start, "window_end": end,
                             "timepoints": members, "matched_pairs": included,
                             "initial_scores": scores, "score_status": statuses, "evidence_metrics": metrics,
                             "total_score_lower_bound": sum(v for v in scores.values() if v is not None),
                             "total_score_note": "机器估分的已填项合计（/12）；不是已核实SOP总分，待人工两项按0计"}
                if v1:
                    candidate["selection_blocked"] = scores["card_compliance"] == 0
                candidates.append(candidate)
    candidates.sort(key=lambda c: (-c["total_score_lower_bound"], c.get("selection_blocked", False),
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


def candidate_table_v2(candidates):
    lines = ["|机构|对象|等级候选|时间点（日/报告）；范围|初分 /12|热/变/证/封|", "|---|---|---|---|---:|---|"]
    for c in candidates:
        metrics, scores = c["evidence_metrics"], c["initial_scores"]
        obj = c["object"]["label"] + (f" ({c['object']['stock_code']})" if c["object"]["stock_code"] else "")
        values = (c["broker"], obj, c["grade_candidate"] + " 候选",
                  f"{metrics['timepoint_dates_count']}日/{metrics['reports_count']}篇；{c['window_start']}–{c['window_end']}",
                  str(c["total_score_lower_bound"]) + ("（封面0，不选）" if scores["cover_explainability"] == 0 else ""),
                  "/".join(str(scores[k]) for k in ("heat", "change_strength", "evidence_availability", "cover_explainability")))
        lines.append("|" + "|".join(md(v) for v in values) + "|")
    return lines


def render_report_v2(candidates, stats, coverage, provenance):
    grades = Counter(c["grade_candidate"] for c in candidates)
    companies = [c for c in candidates if c["object"]["kind"] == "company"]
    topics = [c for c in candidates if c["object"]["kind"] != "company"]
    lines = ["# E-035 投行变脸 v2：跨机构元数据候选", "",
             f"生成：{datetime.now().astimezone().isoformat(timespec='seconds')}；R020；Codex / GPT-6，精确服务版本 unknown。",
             "状态：REVIEW，待 Claude 验收。只做 S0 选题线索；全部等级与分数待正文、金融逻辑和文案核实。", "",
             "## 输入与数量", "",
             f"- 只读 `{provenance['catalog']}`；SHA256 `{provenance['sha256']}`；前后哈希、大小、纳秒修改时间一致。",
             f"- catalog {stats['input_rows']:,} 行，唯一 report_id {stats['unique_reports']:,}；折叠副本 {stats['duplicate_rows_collapsed']:,}。",
             f"- 有效日期 {coverage['start']}–{coverage['end']}；扫描全部合格日期，不代表当前自然月材料齐全。",
             f"- 排除日期状态 {stats.get('excluded_date_status', 0):,} 篇、无效日期 {stats.get('excluded_invalid_date', 0):,} 篇、未知机构 {stats.get('excluded_unknown_broker', 0):,} 篇。",
             f"- 候选 **{len(candidates):,}**：A **{grades['A']:,}** / B **{grades['B']:,}** / C **{grades['C']:,}**；个股 **{len(companies):,}**，非个股 **{len(topics):,}**。",
             f"- 封面可讲 0 分 **{sum(c['initial_scores']['cover_explainability'] == 0 for c in candidates)}** 个：保留供核查，不进入选题。个股评级不再自动排除；v2 无 selection_blocked 字段。",
             "- 单位为机构×对象×等级×有界时间窗；重叠窗口与等级可能共用报告，不是独立事件或唯一研报数。", "",
             "## 规则与分数", "",
             "1. 所有机构使用同一提取、分级、评分和排序规则，不加机构权重。机构名称精确分组；公司优先完整代码，无代码用公司名；不跨代码合并时间线。指数与主题识别沿用 v1。events_v1 仅只读查看格式，不参与评分或连接其 SQLite。",
             "2. 个股评级用标题、rating_raw 与 rating_action_raw。五档：买入 +2、增持/跑赢 +1、持有/中性 0、减持/跑输 -1、卖出 -2；英文别名见代码注释。只在同一机构对象内比较；不同已知档位（含增持→中性）列 A。动作字段不补造档位；同日同轴多值冲突不跨日推断 A。特别是元数据里的买入/增持切换可能只是翻译或抽取差异；高分与跨档本身不能确认真实改口。",
             "3. 目标价上/下调单列信号轴，方向相反列 A；同向目标价或盈利预测修订列 B，并标注“幅度待正文核实”。只用相同指标轴配对；同档评级维持、首次覆盖或动作字段本身不算反转。正文未核实每次理由，A 不是已确认转向。",
             "4. 相同机构对象日期合为一个时间点，内含所有不同 report_id 的报告与信号；不因同日多稿增加证据日期。同日相反保留 C 线索，团队未核。不同日期明确评级/目标价变化可记 A；其余主题/经营立场沿用 v1 的 ISO 同周 C 规则。",
             "5. 配对及完整候选跨度均≤12 个自然月（包含周年边界；闰日钳至次年二月末），不串接超窗事件。主题 B 的方向减弱线索、重复明确调档与对象子句归属沿用 v1，均须正文核实。",
             "6. 热度：任务卡固定个股表 2 分；其他公司 catalog 去重 report_id≥30 篇 1 分，其余 0。计数包含无效日期行；精确公司名可跨代码后缀计热度，但检测时间线不合并。只对名称/代码命中，华为相关可用标题明确提及；不是实测社媒流量。主题热度沿用 v1。",
             "7. 变化强度按 SOP v1.1：A=2、B=1、C=0。封面可讲：个股 A=2、B/C=1；若仅目标价且标题中所有可比变幅均明确<10%，记0不选。变幅只取标题明确百分比/前后价，或跨日期唯一同币种目标价；不跨币种或多目标价计算，缺幅度不假定小幅。非个股沿用2分。所有 B 幅度待正文核实，目标价≥10%、价格/盈利预测≥5%门槛未验。",
             "8. 证据分仍是首页元数据代理：≥3日且所有报告首页 en 且英文词数>0 估2；≥2日且至少一篇符合估1，否则0。理由清晰、教学价值为 null；初分仅已填4项之和，不是已核实总分或自动进入备料的许可。",
             "9. 按初分降序、末日降序、稳定机构/对象/等级/ID排序；各机构同分无额外优先级。封面只写方向，不写目标价数字；数字只可带日期、归属写入课与时间线卡。", "",
             "## 按机构分布", "", "|机构|A|B|C|合计|", "|---|---:|---:|---:|---:|"]
    for broker in sorted({c["broker"] for c in candidates} | set(MAJOR_BROKERS)):
        counts = Counter(c["grade_candidate"] for c in candidates if c["broker"] == broker)
        lines.append(f"|{md(broker)}|{counts['A']}|{counts['B']}|{counts['C']}|{sum(counts.values())}|")
    lines += ["", "## 跨机构前 30", ""] + candidate_table_v2(candidates[:30])
    lines += ["", "## 每家主要投行前 5", ""]
    for broker in MAJOR_BROKERS:
        matches = [c for c in candidates if c["broker"] == broker][:5]
        lines += ["", "### " + broker, ""]
        lines += candidate_table_v2(matches) if matches else ["无命中候选；不表示该机构没有变化。"]
    for label, subset in (("个股前 15", companies), ("非个股前 15", topics)):
        lines += ["", "## " + label, ""] + candidate_table_v2(subset[:15])
    lines += ["", "## v1 已知对象回归", "", "这里只验 v2 继续召回；--v1 的完整重放及逐字节比较另存 E-035 临时目录。"]
    for r in regressions(candidates):
        lines.append(f"- {r['label']}（{r['expected_grade']}）：{'PASS' if r['passed'] else 'FAIL'}；{', '.join(r['candidate_ids']) or '无'}。")
    lines += ["", "## 用法与未验证项", "", "```sh",
              "python3 -B scripts/library/find_flips.py",
              "python3 -B scripts/library/find_flips.py --v1",
              "python3 -B scripts/library/test_find_flips.py", "```", "",
              "仅生成 flips.jsonl 与本报告；合成夹具、命令输出与核验记录留在 tmp/codex_runs/E-035/，不删除。--v1 默认输出 E-035/v1_replay/；不允许写 flips_v1。相同输入的候选 JSONL 稳定，报告时间随运行更新。",
              "未验证：正文评级含义、每次调整理由、目标价/预测期限口径与变幅、不同团队、实际发行日期、正文可读性、数字页码、专业金融判断、全库召回率/误报率、实际社媒热度与最终封面文案。metadata 的公司名/代码可能错误或缺失，完整代码分组可能拆散同一公司。",
              "没有网络、PDF、rag_data 或外接源库访问；没有 Git 写操作、删除、依赖安装或发布。未改 catalog/events/v1/课程/共享文档；看板与日志由 Claude 验收后串行更新。", ""]
    return "\n".join(lines)


def render_report(candidates, stats, coverage, provenance, *, v1=False):
    if not v1:
        return render_report_v2(candidates, stats, coverage, provenance)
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
        raise ValueError("--catalog must be catalog_v1/catalog.sqlite or an E-035 synthetic SQLite")
    if not (out == DEFAULT_OUT or out.is_relative_to(RUN_ROOT)):
        raise ValueError("--out must be flips_v2 or inside tmp/codex_runs/E-035 (flips_v1 is read-only)")
    for name in ("flips.jsonl", "report.md"):
        if (out / name).resolve().parent != out or (out / name).resolve() == catalog:
            raise ValueError("output symlink/path escapes the allowed output directory")
    for suffix in ("-wal", "-journal"):
        sidecar = Path(str(catalog) + suffix)
        if sidecar.exists() and sidecar.stat().st_size:
            raise ValueError("active catalog sidecar; immutable snapshot is not safe")
    return catalog, out


def build(catalog=DEFAULT_CATALOG, out=None, *, v1=False):
    if out is None:
        out = RUN_ROOT / "v1_replay" if v1 else DEFAULT_OUT
    catalog, out = validate_paths(catalog, out)
    before = fingerprint(catalog)
    with closing(sqlite3.connect(catalog.as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        conn.execute("PRAGMA query_only=ON")
        conn.row_factory = sqlite3.Row
        rows = [dict(row) for row in conn.execute("SELECT " + ",".join(CATALOG_COLUMNS) + " FROM catalog")]
    candidates, stats, coverage = make_candidates(rows, v1=v1)
    if fingerprint(catalog) != before:
        raise ValueError("catalog changed during candidate detection; no output written")
    provenance = {"catalog": str(catalog.relative_to(ROOT)), **before}
    out.mkdir(parents=True, exist_ok=True)
    (out / "flips.jsonl").write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in candidates), encoding="utf-8")
    (out / "report.md").write_text(render_report(candidates, stats, coverage, provenance, v1=v1), encoding="utf-8")
    return {"out": str(out.relative_to(ROOT)), "candidate_count": len(candidates),
            "grade_distribution": {grade: sum(c["grade_candidate"] == grade for c in candidates) for grade in "ABC"},
            **({"selection_blocked_count": sum(c["selection_blocked"] for c in candidates)} if v1 else
               {"cover_zero_count": sum(c["initial_scores"]["cover_explainability"] == 0 for c in candidates),
                "broker_distribution": dict(sorted(Counter(c["broker"] for c in candidates).items()))}),
            "stats": stats, "coverage": coverage, "catalog_provenance": provenance,
            "regressions": regressions(candidates)}


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    cli.add_argument("--out", type=Path)
    cli.add_argument("--v1", action="store_true", help="replay E-034 into tmp/codex_runs/E-035/v1_replay")
    args = cli.parse_args(argv)
    try:
        print(json.dumps(build(args.catalog, args.out, v1=args.v1), ensure_ascii=False, indent=2))
    except (ValueError, OSError, sqlite3.Error) as exc:
        cli.exit(1, f"find_flips: {exc}\n")


if __name__ == "__main__":
    main()
