#!/usr/bin/env python3
"""E-029: catalog-only, standard-library event candidates (never opens PDFs).

New directory contract: events_v1/{events.jsonl,events.sqlite,report.md};
test/review evidence stays in tmp/codex_runs/E-029/. No source-library access.
Run with python3 -B. Dates and membership are metadata inferences, not facts
about an issuer's release time or a central bank's calendar.
"""

import argparse
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date, datetime, timedelta
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import time

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CATALOG = ROOT / "content/private/library/catalog_v1/catalog.jsonl"
DEFAULT_OUT = ROOT / "content/private/library/events_v1"
RUN_ROOT = ROOT / "tmp/codex_runs/E-029"
ALLOWED_DATE_STATUSES = {"agree", "filename_vs_meta"}
PREFERRED_BROKERS = {"摩根士丹利", "德银", "花旗", "野村", "巴克莱", "晨星"}
EARNINGS_WINDOW = 10
MACRO_WINDOW = 5

# Broad seed vocabulary requested by E-029. A quarter/half-year reference can
# concern forecasts rather than results; the index therefore remains heuristic.
EARNINGS_PATTERNS = (
    r"业绩|财报|季度|季报|年报|半年报|中报",
    r"(?<![a-z])(?:earnings|results)(?![a-z])",
    r"(?<![a-z0-9])(?:[1-4]Q(?:\d{2,4})?|Q[1-4]|F[1-4]Q(?:\d{2,4})?|FQ[1-4]?|H[12]|[12]H)(?![a-z0-9])",
)
PREVIEW_PATTERN = r"前瞻|预览|预告|业绩公布前|财报公布前|(?<![a-z])preview(?![a-z])"
MACRO_FUTURE_PATTERN = r"即将|前夕|下周|下次|本周.{0,8}会议|会议展望"
# Exclude explicit other corporate activities only from keyword-free backfill.
OTHER_ACTIVITY_PATTERN = r"大会|会议|投资者日|分析师日|路演|并购|收购|conference|investor.day"
# Primary macro themes; a title may refer to multiple themes. Minutes are kept
# separate from decisions; generic company meeting notes are not macro seeds.
MACRO_PATTERNS = (
    ("CPI", r"(?<![a-z])CPI(?![a-z])|消费者物价|消费者价格指数|居民消费价格"),
    ("PCE", r"(?<![a-z])PCE(?![a-z])|个人消费支出"),
    ("非农/就业报告", r"非农|就业报告|就业数据|non[- ]?farm|payrolls"),
    ("GDP", r"(?<![a-z])GDP(?![a-z])|国内生产总值"),
    ("央行会议纪要", r"会议纪要|(?:FOMC|Fed|ECB|BOJ).{0,15}minutes"),
    ("FOMC/美联储决议", r"FOMC|美联储.{0,8}(?:决议|议息|会议)|Fed.{0,8}(?:decision|meeting)"),
    ("杰克逊霍尔", r"杰克逊霍尔|Jackson\s+Hole"),
    ("欧央行", r"欧央行|欧洲央行|(?<![a-z])ECB(?![a-z])"),
    ("日央行", r"日央行|日本央行|(?<![a-z])BOJ(?![a-z])"),
    ("央行议息", r"议息|央行决议|利率决议"),
)
REGION_PATTERNS = (
    ("美国", r"美国|美联储|FOMC|(?<![a-z])(?:US|USA|U\.S\.|Fed)(?![a-z])"),
    ("中国", r"中国|China|Chinese"),
    ("日本", r"日本|日央行|Japan|(?<![a-z])BOJ(?![a-z])"),
    ("欧元区", r"欧元区|欧央行|欧洲央行|Eurozone|Euro.area|(?<![a-z])ECB(?![a-z])"),
    ("英国", r"英国|英央行|UK|BOE|Britain"),
    ("加拿大", r"加拿大|Canada"),
    ("澳大利亚", r"澳大利亚|澳洲|Australia"),
    ("印度", r"印度|India"),
    ("韩国", r"韩国|Korea"),
)
EARNINGS_RE = re.compile("|".join(EARNINGS_PATTERNS), re.I)
PREVIEW_RE = re.compile(PREVIEW_PATTERN, re.I)
FUTURE_RE = re.compile(MACRO_FUTURE_PATTERN, re.I)
OTHER_ACTIVITY_RE = re.compile(OTHER_ACTIVITY_PATTERN, re.I)
MACRO_RES = [(label, re.compile(pattern, re.I)) for label, pattern in MACRO_PATTERNS]
REGION_RES = [(label, re.compile(pattern, re.I)) for label, pattern in REGION_PATTERNS]
CENTRAL_BANK_RE = re.compile(r"央行|美联储|FOMC|Fed|ECB|BOJ|monetary", re.I)

EVENT_COLUMNS = (
    "event_id", "kind", "subject", "subject_key", "stock_code", "company_name",
    "macro_topic", "region", "event_date_inferred", "event_date_status",
    "window_start", "window_end", "seed_window_start", "seed_window_end",
    "brokers_count", "confidence", "reports_count", "seed_reports_count",
)
REPORT_COLUMNS = (
    "report_id", "broker", "date", "topic", "d014_preferred_institution",
    "pages", "text_layer", "first_page_en_words", "date_status", "match_basis",
)


def parse_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def company_key(row):
    code = (row.get("stock_code") or "").strip().upper()
    name = (row.get("company_name") or "").strip()
    return ("code:" + code) if code else (("name:" + name.casefold()) if name else None)


def macro_region(topic, position, label):
    named = {"FOMC/美联储决议": "美国", "杰克逊霍尔": "美国", "欧央行": "欧元区", "日央行": "日本"}
    if label in named:
        return named[label]
    if label in {"FOMC/美联储决议", "杰克逊霍尔", "非农/就业报告"}:
        # Nonfarm is US-specific only when explicitly said; employment elsewhere
        # must retain its country, so only use a fallback for the word 非农.
        fallback = "美国" if label != "非农/就业报告" or "非农" in topic else "未指明地区"
    else:
        fallback = {"欧央行": "欧元区", "日央行": "日本"}.get(label, "未指明地区")
    preceding = topic[max(0, position - 40):position + 1]
    hits = [(m.end(), region) for region, regex in REGION_RES for m in regex.finditer(preceding)]
    if hits:
        return max(hits)[1]
    # If the label itself names a central bank, don't borrow another country's
    # name later in a multi-country title.
    if fallback != "未指明地区":
        return fallback
    following = topic[position:position + 30]
    hits = [(m.start(), region) for region, regex in REGION_RES for m in regex.finditer(following)]
    return min(hits)[1] if hits else fallback


def macro_matches(topic):
    """(theme, region, is_preview); classify previews per punctuation clause."""
    found = set()
    # A preview heading governs the following colon-separated topic list, e.g.
    # "本周数据前瞻：美国CPI、PCE". Later clauses do not govern earlier reviews.
    heading = re.split(r"[：:]", topic, maxsplit=1)[0]
    heading_preview = bool(PREVIEW_RE.search(heading))
    for label, regex in MACRO_RES:
        for match in regex.finditer(topic):
            start = max([m.end() for m in re.finditer(r"[：:；;。！？!?]", topic[:match.start()])] or [0])
            end_match = re.search(r"[：:；;。！？!?]", topic[match.end():])
            end = match.end() + end_match.start() if end_match else len(topic)
            clause = topic[start:end]
            minutes = "纪要" in clause or bool(re.search(r"minutes", clause, re.I))
            if label == "央行会议纪要" and not CENTRAL_BANK_RE.search(topic):
                continue
            if label in {"FOMC/美联储决议", "欧央行", "日央行", "央行议息"} and minutes:
                continue
            if label == "央行议息" and re.search(r"FOMC|美联储|欧央行|欧洲央行|日本央行|日央行|ECB|BOJ", clause, re.I):
                continue
            preview = bool(heading_preview or PREVIEW_RE.search(clause) or FUTURE_RE.search(clause))
            # A prefix such as "美国CPI前瞻：..." is in the same clause as CPI.
            found.add((label, macro_region(topic, match.start(), label), preview))
    # Repeated mentions of one theme cannot put the same title into both an
    # event and its preview. Explicit preview wording wins within that theme.
    merged = {}
    for label, region, preview in found:
        merged[(label, region)] = preview or merged.get((label, region), False)
    return sorted((label, region, preview) for (label, region), preview in merged.items())


def clusters(rows, days):
    """Bounded, inclusive calendar span from first report; no chaining."""
    result = []
    for row in sorted(rows, key=lambda r: (r["date_meta"], r["report_id"])):
        if not result or (parse_date(row["date_meta"]) - parse_date(result[-1][0]["date_meta"])).days > days:
            result.append([])
        result[-1].append(row)
    return result


def report_record(row, basis):
    return dict(zip(REPORT_COLUMNS, (
        row["report_id"], row.get("broker") or "unknown", row["date_meta"],
        row.get("topic") or "", row.get("broker") in PREFERRED_BROKERS,
        row.get("pages"), row.get("text_layer") or "unknown",
        row.get("first_page_en_words"), row["date_status"], basis,
    )))


def make_event(kind, key, seeds, members, macro_topic="", region=""):
    reports = sorted(members, key=lambda r: (r["date"], r["broker"], r["report_id"]))
    names = sorted({r.get("company_name") or "" for r in seeds} - {""})
    name = " / ".join(names)
    code = (seeds[0].get("stock_code") or "").strip().upper() if key.startswith("code:") else ""
    subject = f"{region} {macro_topic}" if macro_topic else " ".join(filter(None, (code, name)))
    start, end = reports[0]["date"], reports[-1]["date"]
    inferred = (parse_date(start) - timedelta(days=1)).isoformat() if kind != "preview" else None
    seed_brokers = {r.get("broker") for r in seeds} - {None, "", "unknown"}
    # Confidence concerns metadata support, never the accuracy of a release date.
    # high: >=3 seed brokers, all dates agree, span <=2d, no backfill; medium:
    # >=2 seed brokers; low: singleton/one broker. Previews always low; backfill
    # caps confidence at medium and never increases the seed-broker count.
    confidence = "low"
    if kind != "preview" and len(seed_brokers) >= 2:
        confidence = "medium"
        if (len(seed_brokers) >= 3 and all(r["date_status"] == "agree" for r in seeds)
                and (parse_date(end) - parse_date(start)).days <= 2
                and all(r["match_basis"] != "window_candidate" for r in reports)):
            confidence = "high"
    identity = json.dumps([kind, key, seeds[0]["date_meta"], seeds[0]["report_id"]], ensure_ascii=False)
    return dict(zip(EVENT_COLUMNS, (
        "ev_" + hashlib.sha256(identity.encode()).hexdigest()[:16], kind, subject, key,
        code, name if not macro_topic else "", macro_topic, region, inferred,
        "inferred" if inferred else "not_inferred_preview", start, end,
        seeds[0]["date_meta"], seeds[-1]["date_meta"],
        len({r["broker"] for r in reports} - {"unknown"}), confidence, len(reports), len(seeds),
    )), schema="events/v1", reports=reports)


def build_events(rows):
    stats = Counter(catalog_rows=len(rows))
    # Byte-identical PDFs share report_id. Prefer usable dates, then agreement,
    # then lexicographic path; broker/date ties cannot inflate event counts.
    ordered = sorted(rows, key=lambda r: (
        r.get("date_status") not in ALLOWED_DATE_STATUSES or parse_date(r.get("date_meta")) is None,
        r.get("date_status") != "agree", r.get("filepath") or "",
        json.dumps(r, sort_keys=True, ensure_ascii=False),
    ))
    unique = {}
    for row in ordered:
        if not row.get("report_id"):
            raise ValueError("catalog row lacks report_id")
        unique.setdefault(row["report_id"], row)
    stats["unique_reports"] = len(unique)
    stats["duplicate_rows_collapsed"] = len(rows) - len(unique)
    companies, macro_groups = defaultdict(list), defaultdict(list)
    for row in unique.values():
        if row.get("date_status") not in ALLOWED_DATE_STATUSES:
            stats["excluded_date_status"] += 1
            continue
        if parse_date(row.get("date_meta")) is None or row["date_meta"] == "0001-01-01":
            stats["excluded_invalid_date"] += 1
            continue
        key, topic = company_key(row), row.get("topic") or ""
        if key:
            companies[key].append(row)
        # Company-only titles (e.g. payroll vendors named GDP) are not macro
        # releases. A catalog industry report can still carry a company field.
        if not key or row.get("is_industry_report"):
            for label, region, preview in macro_matches(topic):
                macro_groups[(label, region, preview)].append(row)
    events = []
    for key, company_rows in sorted(companies.items()):
        seeds, previews, fillers = [], [], []
        for row in company_rows:
            topic = row.get("topic") or ""
            if PREVIEW_RE.search(topic):
                if EARNINGS_RE.search(topic):
                    previews.append(row)
            elif EARNINGS_RE.search(topic):
                seeds.append(row)
            elif not OTHER_ACTIVITY_RE.search(topic):
                fillers.append(row)
        groups = clusters(seeds, EARNINGS_WINDOW)
        additions = defaultdict(list)
        # Regression-driven rule: keyword-free titles within 1d of a seed are
        # candidate members only, never independent seeds. Nearest cluster wins;
        # adding a candidate must not extend the total span beyond 10 days.
        for row in fillers:
            rd = parse_date(row["date_meta"])
            choices = []
            for i, group in enumerate(groups):
                gap = min(abs((rd - parse_date(s["date_meta"])).days) for s in group)
                bounds = [s["date_meta"] for s in group + additions[i]] + [row["date_meta"]]
                span = (parse_date(max(bounds)) - parse_date(min(bounds))).days
                if gap <= 1 and span <= EARNINGS_WINDOW:
                    choices.append((gap, group[0]["date_meta"], i))
            if choices:
                additions[min(choices)[2]].append(row)
        for i, group in enumerate(groups):
            members = [report_record(r, "earnings_keyword") for r in group]
            members += [report_record(r, "window_candidate") for r in additions[i]]
            events.append(make_event("earnings", key, group, members))
        for group in clusters(previews, EARNINGS_WINDOW):
            events.append(make_event("preview", key, group, [report_record(r, "preview_keyword") for r in group]))
    for (label, region, preview), group_rows in sorted(macro_groups.items()):
        key = "macro:" + region + ":" + label
        for group in clusters(group_rows, MACRO_WINDOW):
            kind = "preview" if preview else "macro"
            members = [report_record(r, "preview_keyword" if preview else "macro_keyword") for r in group]
            events.append(make_event(kind, key, group, members, label, region))
    events.sort(key=lambda e: (e["event_date_inferred"] or e["window_start"], e["kind"], e["subject_key"], e["event_id"]))
    stats.update({"events_" + k: n for k, n in Counter(e["kind"] for e in events).items()})
    stats["window_candidate_memberships"] = sum(r["match_basis"] == "window_candidate" for e in events for r in e["reports"])
    return events, dict(stats)


def read_events_sqlite(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        events = []
        for row in conn.execute("SELECT * FROM events ORDER BY event_id"):
            event = dict(row)
            event["schema"] = "events/v1"
            event["reports"] = []
            for report in conn.execute("SELECT * FROM event_reports WHERE event_id=? ORDER BY date,broker,report_id", (event["event_id"],)):
                item = dict(report)
                item.pop("event_id")
                item["d014_preferred_institution"] = bool(item["d014_preferred_institution"])
                event["reports"].append(item)
            events.append(event)
        return events


def write_sqlite(events, path):
    # Never remove/recreate an existing database or migrate schemas. Identical
    # reruns are verified read-only; changed builds need a fresh output folder.
    if path.exists():
        if read_events_sqlite(path) != sorted(events, key=lambda e: e["event_id"]):
            raise ValueError("existing events.sqlite differs; use a fresh --out (no files deleted)")
        return
    with closing(sqlite3.connect(path)) as conn, conn:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA journal_mode=MEMORY")
        conn.execute("""CREATE TABLE events (
            event_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('earnings','macro','preview')),
            subject TEXT NOT NULL, subject_key TEXT NOT NULL, stock_code TEXT NOT NULL,
            company_name TEXT NOT NULL, macro_topic TEXT NOT NULL, region TEXT NOT NULL,
            event_date_inferred TEXT, event_date_status TEXT NOT NULL,
            window_start TEXT NOT NULL, window_end TEXT NOT NULL,
            seed_window_start TEXT NOT NULL, seed_window_end TEXT NOT NULL,
            brokers_count INTEGER NOT NULL, confidence TEXT NOT NULL,
            reports_count INTEGER NOT NULL, seed_reports_count INTEGER NOT NULL)""")
        conn.execute("""CREATE TABLE event_reports (
            event_id TEXT NOT NULL REFERENCES events(event_id), report_id TEXT NOT NULL,
            broker TEXT NOT NULL, date TEXT NOT NULL, topic TEXT NOT NULL,
            d014_preferred_institution INTEGER NOT NULL CHECK(d014_preferred_institution IN (0,1)),
            pages INTEGER, text_layer TEXT, first_page_en_words INTEGER,
            date_status TEXT NOT NULL, match_basis TEXT NOT NULL,
            PRIMARY KEY(event_id,report_id))""")
        conn.execute("CREATE INDEX events_lookup ON events(kind,stock_code,event_date_inferred)")
        conn.execute("CREATE INDEX reports_date ON event_reports(date)")
        for event in events:
            conn.execute("INSERT INTO events VALUES (" + ",".join("?" for _ in EVENT_COLUMNS) + ")", [event[k] for k in EVENT_COLUMNS])
            conn.executemany("INSERT INTO event_reports VALUES (" + ",".join("?" for _ in range(1 + len(REPORT_COLUMNS))) + ")",
                             [[event["event_id"]] + [r[k] for k in REPORT_COLUMNS] for r in event["reports"]])
        if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or conn.execute("PRAGMA foreign_key_check").fetchall():
            raise ValueError("events sqlite integrity check failed")


# Fixed manual expectations from E-026/E-022 and the supplied C-007 task card.
# They validate membership only and are never consulted by the clustering code.
REGRESSIONS = (
    ("博通 2026-09 / E-026", "AVGO.US", "earnings", "2026-09", (
        ("f1fd8dff8472a365", "摩根士丹利", "2026-09-03"),
        ("3dffe865d4b26148", "高盛", "2026-09-02"),
        ("1d6f6deb3481de48", "伯恩斯坦", "2026-09-03"))),
    ("沃尔玛 2026-08 / C-007", "WMT.US", "earnings", "2026-08", (
        ("791f7d1c381e8fa5", "摩根士丹利", "2026-08-21"),)),
    ("美国 8 月 CPI / E-022", "美国 CPI", "macro", "2026-09", (
        ("5ef3fff0dc414a0c", "德银", "2026-09-14"),)),
)


def regressions(events):
    results = []
    for label, subject, kind, month, expected in REGRESSIONS:
        candidates = [e for e in events if e["kind"] == kind and
                      (e["stock_code"] == subject or e["subject"] == subject) and
                      (e["event_date_inferred"] or "").startswith(month)]
        matches = [e for e in candidates if all(any(
            (r["report_id"], r["broker"], r["date"]) == item for r in e["reports"]) for item in expected)]
        results.append({"label": label, "passed": bool(matches), "event_ids": [e["event_id"] for e in matches],
                        "expected": expected, "events": matches})
    return results


def md(value):
    return str(value).replace("|", "\\|").replace("\n", " ")


def render_report(events, stats, provenance, elapsed):
    counts = Counter(e["kind"] for e in events)
    confidence = Counter(e["confidence"] for e in events)
    lines = ["# E-029 events v1 构建与回归记录", "",
             f"生成：{datetime.now().astimezone().isoformat(timespec='seconds')}；执行：Codex / GPT-6，精确服务版本 unknown。",
             "结果：REVIEW（待 Claude 验收）。只读 catalog 元数据；无网络、PDF 正文或 rag_data 访问。", "",
             "## 产物与输入", "",
             f"- 输入：`{provenance['catalog']}`；SHA256 `{provenance['sha256']}`；构建前后哈希与 stat 一致。",
             f"- catalog {stats['catalog_rows']:,} 行；唯一 report_id {stats['unique_reports']:,} 个；折叠重复副本 {stats['duplicate_rows_collapsed']:,} 行。",
             f"- 索引条目共 {len(events):,}：earnings {counts['earnings']:,}、macro {counts['macro']:,}、preview {counts['preview']:,}。preview 是独立预览簇，不是已发生事件。",
             f"- confidence：high {confidence['high']:,} / medium {confidence['medium']:,} / low {confidence['low']:,}；窗口候选成员 {stats['window_candidate_memberships']:,} 条。",
             f"- 排除日期状态 {stats.get('excluded_date_status', 0):,} 篇，无法解析 date_meta {stats.get('excluded_invalid_date', 0):,} 篇（均按唯一 report_id 计）。",
             f"- 耗时 {elapsed:.3f} 秒（读入、哈希复核、聚类、写 JSONL/SQLite 与双格式一致性检查；不含本报告写入）。", "",
             "目录：events.jsonl 是嵌套元数据；events.sqlite 仅 events / event_reports 两表；report.md 是本说明。SQLite 不含全文、条款或源库连接。", "",
             "## 规则与限制", "",
             "1. 使用 date_meta；仅 agree / filename_vs_meta 可参与，后者仍有日期分歧，不改用文件夹日期，也不冒充已核实发布日期。重复 ID 优先有效日期、agree、路径字典序。",
             "2. 公司按完整 stock_code（大小写统一）分组；缺代码时按 company_name 分组，不跨代码/名称自动合并。业绩词与正则见脚本 EARNINGS_PATTERNS；同公司按最早种子日起最大跨度 10 个自然日聚簇，含边界，不用相邻差值串成长链。",
             "3. 初版纯关键词会漏掉高盛博通 09-02、大摩沃尔玛 08-21。统一补充规则：无关键词、无预览、无明确大会/路演等其他活动的同公司报告，距某种子日不超过 1 天且总跨度不超过 10 天，归最近簇，标 match_basis=window_candidate。它不能建立或连接事件；该规则不含公司/机构/日期特例。",
             "4. 事件日期 = 最早成员报告日期减 1 天，event_date_status=inferred；window_start/end 为实际纳入的报告最小/最大日期，seed_window_* 保留原关键词簇。补入更早成员会改变推断日；它只是检索锚点。",
             "5. 宏观按 MACRO_PATTERNS 的主题及标题可辨识地区分组，最大跨度 5 天，含边界。未指明地区独立保留；央行纪要与决议分开；一个标题可进入多个主题，跨事件成员数不可当唯一篇数。公司专报不作宏观种子（行业报告除外）。",
             "6. 含业绩词或宏观主题的前瞻/preview/预览/预告等独立 kind=preview，绝不纳入已发生事件；宏观另识别即将、下周、本周会议等，按标题标点分句判断（前瞻主标题可统领后续子题），避免 CPI 回顾因同题央行展望被整体归预览。预览没有可合理推断的未来事件日，event_date_inferred=null；按报告月查询。未明说前瞻的标题仍可能误判。",
             "7. high：至少 3 家关键词种子机构、日期全部 agree、成员跨度不超过 2 天且无窗口补入；medium：至少 2 家种子机构；其余 low。补入不提高置信度，preview 固定 low。置信度只衡量元数据支持度，不验证真实发布日期或正文内容。",
             "8. D-014 常用名单精确匹配：摩根士丹利、德银、花旗、野村、巴克莱、晨星；名单外保留。页数、text_layer、first_page_en_words 原样来自 catalog；文字层 en 不保证首页有足量英文（可结合词数判断）。",
             "9. JSONL 与 SQLite 可由同一 catalog 重建；相同输入可重跑，已有 SQLite 仅只读比较；内容不同时须给新的 --out，脚本不删文件、不做既有库迁移。event_id 由 kind、分组键、最早种子日期与 ID 哈希产生，同输入/重排稳定；后续新增更早种子可能改变 ID。", "",
             "## 2026 年 8–9 月最大事件", "",
             "以推断日所在月筛选；按唯一机构数降序、报告数降序、日期与 ID 排序；preview 不参与。"]
    for kind, limit, label in (("earnings", 20, "公司"), ("macro", 10, "宏观")):
        selected = [e for e in events if e["kind"] == kind and "2026-08-01" <= e["event_date_inferred"] <= "2026-09-30"]
        selected.sort(key=lambda e: (-e["brokers_count"], -e["reports_count"], e["event_date_inferred"], e["event_id"]))
        lines += ["", f"### {label}前 {limit} 个", "", "|event_id|主题|推断日|报告窗口|机构数|篇数|置信度|", "|---|---|---|---|---:|---:|---|"]
        for e in selected[:limit]:
            lines.append("|" + "|".join(md(v) for v in (e["event_id"], e["subject"], e["event_date_inferred"],
                         e["window_start"] + "–" + e["window_end"], e["brokers_count"], e["reports_count"], e["confidence"])) + "|")
    lines += ["", "## 人工结果回归", "", "只校验报告 ID、机构、日期及同簇成员关系；不导入旧官网日期或旧 PDF 正文。"]
    for result in regressions(events):
        lines += ["", f"### {result['label']}：{'PASS' if result['passed'] else 'FAIL'}", ""]
        for e in result["events"]:
            lines.append(f"事件 `{e['event_id']}`，推断日 {e['event_date_inferred']}，窗口 {e['window_start']}–{e['window_end']}。")
            for expected in result["expected"]:
                r = next(r for r in e["reports"] if r["report_id"] == expected[0])
                lines.append(f"- {r['broker']} {r['date']} `{r['report_id']}`：{r['match_basis']}。")
        if not result["passed"]:
            lines.append("未找到同时包含全部预期报告的事件，须复核规则/输入。")
    lines += ["", "博通因补入 09-02 高盛，按本任务的“最早点评减一天”规则得到 09-01，而不是旧人工锚点 09-02；沃尔玛为 08-20；美国 CPI 为 09-13。后者标题没有写数据归属月，不能仅凭元数据独立确认其为 8 月数据；这里只确认 E-022 指定报告被收录。", "",
              "## 查询与验证", "", "```sh",
              "python3 -B scripts/library/build_events.py",
              "python3 -B scripts/library/test_build_events.py",
              "python3 -B scripts/library/find_reports.py --company AVGO --kind earnings --month 2026-09",
              "python3 -B scripts/library/find_reports.py --macro CPI --month 2026-09 --preferred-only",
              "python3 -B scripts/library/find_reports.py --event <event_id> --days 5 --json", "```", "",
              "--month 为推断事件月（preview 为报告月）；--days N 仅保留索引中日期在 [推断日, 推断日+N] 的成员，包含当天，不扩展索引外候选。N 是自然日差。JSON 保留 match_basis、推断状态及元数据；终端表格也标明窗口候选。", "",
              "构建时校验 SQLite integrity_check、foreign_key_check，并逐事件/逐报告对照 JSONL 等价内存结果。测试、命令行回归及输入保留检查的本轮实测证据见 tmp/codex_runs/E-029/verification.json（由验收步骤生成）。", "",
              "未验证：真实发布日/发布时间、数据归属月份、标题与正文的一致性、全库召回率/误报率、金融专业判断；不执行官网、PDF 或 rag_data 核查。没有改 catalog、terms、课程、docs、看板、日志或 Git；状态由 Claude 验收后汇总。", ""]
    return "\n".join(lines)


def build(catalog, out):
    catalog, out = Path(catalog).resolve(), Path(out).resolve()
    if not (out == DEFAULT_OUT or out.is_relative_to(RUN_ROOT)):
        raise ValueError("--out must be events_v1 or inside tmp/codex_runs/E-029")
    if not (catalog == DEFAULT_CATALOG or catalog.is_relative_to(RUN_ROOT)) or catalog.suffix != ".jsonl":
        raise ValueError("--catalog must be catalog_v1/catalog.jsonl or an E-029 test JSONL")
    started = time.perf_counter()
    before_stat = catalog.stat()
    raw = catalog.read_bytes()
    before_hash = hashlib.sha256(raw).hexdigest()
    rows = [json.loads(line) for line in raw.decode("utf-8").splitlines() if line.strip()]
    events, stats = build_events(rows)
    after_stat = catalog.stat()
    if (before_stat.st_size, before_stat.st_mtime_ns, before_stat.st_ino) != (after_stat.st_size, after_stat.st_mtime_ns, after_stat.st_ino) or hashlib.sha256(catalog.read_bytes()).hexdigest() != before_hash:
        raise ValueError("catalog changed during build")
    out.mkdir(parents=True, exist_ok=True)
    write_sqlite(events, out / "events.sqlite")
    if read_events_sqlite(out / "events.sqlite") != sorted(events, key=lambda e: e["event_id"]):
        raise ValueError("JSON/SQLite round-trip mismatch")
    (out / "events.jsonl").write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events), encoding="utf-8")
    elapsed = time.perf_counter() - started
    provenance = {"catalog": str(catalog.relative_to(ROOT)), "sha256": before_hash}
    (out / "report.md").write_text(render_report(events, stats, provenance, elapsed), encoding="utf-8")
    return {"out": str(out), "events": len(events), "stats": stats, "catalog_sha256": before_hash,
            "elapsed_seconds": elapsed, "regressions": [{k: v for k, v in r.items() if k != "events"} for r in regressions(events)]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    try:
        print(json.dumps(build(args.catalog, args.out), ensure_ascii=False, indent=2))
    except (ValueError, OSError, sqlite3.Error) as exc:
        parser.exit(1, f"build_events: {exc}\n")


if __name__ == "__main__":
    main()
