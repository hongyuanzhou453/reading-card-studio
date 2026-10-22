#!/usr/bin/env python3
"""E-038 / R021: title-only factor/polarity leads, NOT verified logic reversals.

Directory contract (no other outputs): logic_flips_v1/{logic_flips.jsonl,report.md}.
Retained test catalogs/evidence: tmp/codex_runs/E-038/. Standard library only.
Run: PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/find_logic_flips.py
Only the local catalog is opened, mode=ro + immutable + query_only. No PDF,
rag_data, network, external disk, Git write, dependency install or deletion.
"""

import argparse
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import sqlite3

# Reuse v2's unchanged heat tables/functions, not its rating detection or I/O.
from find_flips import (ALLOWED_DATE_STATUSES, HEAT_MAP, TOPIC_RES,
                        company_heat, company_object, company_report_counts,
                        fingerprint, normalize, parse_date)

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CATALOG = ROOT / "content/private/library/catalog_v1/catalog.sqlite"
DEFAULT_OUT = ROOT / "content/private/library/logic_flips_v1"
RUN_ROOT = ROOT / "tmp/codex_runs/E-038"
L1_DAYS, L2_DAYS = 183, 92
CATALOG_COLUMNS = (
    "report_id", "topic", "broker", "date_meta", "date_status", "company_name",
    "stock_code", "industry_l1", "industry_l2", "text_layer", "first_page_en_words",
)

# Synonym families are recall buckets, NOT claims that all members have the
# same economic mechanism. Bare memory mentions are retained but flagged when
# no price/cost wording exists; whether price moved in the same direction is
# deliberately left for the next stage. Each regex preserves the original text.
FACTOR_PATTERNS = {
    # Memory technologies/pricing: producer benefit and customer cost must not be merged across objects.
    "内存/存储价格": r"内存|存储(?:器|芯片)?|\b(?:DRAM|HBM|NAND|memory)\b",
    # Crude/oil-price aliases; no generic petroleum-company name inference.
    "原油/油价": r"原油|油价|布伦特|\b(?:crude(?: oil)?|oil prices?|Brent|WTI)\b",
    # Currency umbrella: separate currencies/directions can still require rejection at review.
    "美元/汇率/人民币": r"美元|汇率|人民币|\b(?:USD|RMB|CNY|CNH|renminbi|yuan|dollar|FX|exchange rates?)\b",
    # Policy rates/Fed; an actual cut alone is not an impact polarity.
    "利率/美联储": r"利率|加息|降息|美联储|\b(?:Fed|FOMC|interest rates?|rate cuts?|rate hikes?)\b",
    # Refunds precede the shorter tariff alias to preserve the full hit.
    "关税/关税退款": r"关税退款|关税退税|关税|\b(?:tariff refunds?|tariffs?)\b",
    # AI spending only; ordinary company capex is not automatically AI investment.
    "AI资本开支/算力投资": r"(?:AI|人工智能)[ -]*(?:资本开支|资本支出|投资)|算力投资|(?:AI|人工智能).{0,8}(?:资本开支|资本支出|capex)|\bAI[ -]+(?:capex|capital expenditure|capital spending|investment)\b",
    # Fiscal/consumer support aliases, not a declaration that policies are equivalent.
    "补贴/刺激政策": r"以旧换新|刺激政策|财政刺激|补贴|\b(?:subsid(?:y|ies)|trade[ -]in|stimulus)\b",
    # Geographic terms are deliberately weak risk-context proxies.
    "地缘/中东/霍尔木兹": r"地缘(?:政治)?|中东|霍尔木兹|\b(?:geopolitic\w*|Middle East|Hormuz)\b",
    # Supply/capacity umbrella; expansion and shortage need separate body review.
    "供应链/产能/供给": r"供应链|产能|供给|供应|\b(?:supply chains?|supply|capacity)\b",
    # Demand/consumption excludes the common non-demand word 消费者, where possible.
    "需求/消费": r"需求|消费(?!者)|\b(?:demand|consumption|consumer spending)\b",
    # Inventory and destocking remain one family, with raw words retained.
    "库存": r"去库存|库存|\b(?:inventor(?:y|ies)|destocking)\b",
    # Competitive pricing; a bare positive 'competitive' is not added as polarity.
    "竞争/价格战": r"价格战|竞争|\b(?:competition|competitive|price wars?)\b",
    # EV names include the catalog's 电动汽车 spelling.
    "电动车/新能源车": r"新能源(?:汽)?车|电动(?:汽)?车|\b(?:EVs?|NEVs?|electric vehicles?)\b",
    # Cross-border exports only, not general overseas operations.
    "出口": r"出口|\bexports?\b",
    # Property/house-price aliases; broad objects are not evidence of company exposure.
    "房地产": r"房地产|房价|地产|\b(?:real estate|property|housing)\b",
    # Cost/inflation overlaps memory and oil; overlaps stay visible, not added as independent events.
    "通胀/成本": r"通胀|成本|\b(?:inflation|costs?)\b",
    # Gold prices, excluding holiday 黄金周; miners remain separate company objects.
    "金价": r"金价|黄金(?!周)|\bgold(?: prices?)?\b",
}
FACTOR_RES = {key: re.compile(value, re.I | re.ASCII) for key, value in FACTOR_PATTERNS.items()}

# Required Chinese terms plus bounded English title equivalents. Longest-first
# matching avoids double-counting 风险 inside another longer polarity phrase.
POSITIVE_TERMS = ("受益于", "得益于", "推动", "驱动", "支撑", "提振", "顺风", "利好", "带动", "催化", "红利", "上行")
# 施压 is a direct title synonym of 压制, added to avoid treating 上行施压 as positive.
NEGATIVE_TERMS = ("拖累", "压制", "压力", "承压", "逆风", "利空", "冲击", "侵蚀", "风险", "下行", "挤压", "成本上升", "施压")
POSITIVE_EN = r"\b(?:benefit(?:s|ed|ing)? from|support(?:s|ed|ing)?|boost(?:s|ed|ing)?|driv(?:e[sn]?|ing)|tailwinds?|catalysts?|upside)\b"
NEGATIVE_EN = r"\b(?:weigh(?:s|ed|ing)? on|pressure[sd]?|headwinds?|drag(?:s|ged|ging)?|erod(?:e[sd]?|ing)|risks?|downside|cost increase)\b"
POLARITY_RES = (
    (1, re.compile("|".join(sorted(POSITIVE_TERMS, key=len, reverse=True)) + "|" + POSITIVE_EN, re.I | re.ASCII)),
    (-1, re.compile("|".join(sorted(NEGATIVE_TERMS, key=len, reverse=True)) + "|" + NEGATIVE_EN, re.I | re.ASCII)),
)
CONDITION_RE = re.compile(r"一旦|超过|高于|低于|过高|若|\b(?:if|once|exceeds?|above|below|too high)\b", re.I)
# 趋缓/减轻 are title synonyms of 缓解; weakening is never a full new tailwind.
RELIEF_RE = re.compile(r"消退|缓解|减弱|趋缓|减轻|\b(?:eas(?:e[sd]?|ing)|fad(?:e[sd]?|ing)|abating|waning)\b", re.I | re.ASCII)
NEGATION_RE = re.compile(r"并非|并未|不是|不再|未必|未见|没有|尚未|不会|难以|不|未|无|\b(?:not|never|no longer|no)\b", re.I)
# Contrast starts a new clause even without punctuation. 不但/但凡 are not 但.
BOUNDARY_RE = re.compile(r"[，,；;。！？!?\n]|\.(?=\s|$)|但是|(?<!不)但(?!凡)|然而|不过|尽管|虽然|\b(?:but|although|despite|however)\b", re.I)
MOVEMENT_TERMS = {"上行", "下行", "upside", "downside"}
MACRO_INDUSTRIES = {"宏观经济", "策略", "利率与外汇", "新兴市场"}
# Label aliases only; values come directly from find_flips v2 HEAT_MAP.
INDUSTRY_HEAT_TOPICS = {
    "半导体-存储": "存储/内存", "消费电子": "智能手机", "黄金与贵金属": "黄金",
    "石油与天然气": "原油", "开发与销售": "中国房地产", "整车与零部件": "新能源车",
    "半导体-设备": "半导体设备",
}


def hit(match, offset=0):
    return {"term": match.group(), "start": offset + match.start(), "end": offset + match.end()}


def clauses(title):
    """Raw title code-point [start,end) spans; never inherit a previous factor."""
    start = 0
    for boundary in BOUNDARY_RE.finditer(title):
        if title[start:boundary.start()].strip():
            yield start, boundary.start()
        start = boundary.end()
    if title[start:].strip():
        yield start, len(title)


def gap(a, b):
    return max(0, a["start"] - b["end"], b["start"] - a["end"])


def nearby_negation(title, item, clause_start):
    # Restrict scope to an immediate modifier, not a distant 不 in the sentence.
    prefix = title[max(clause_start, item["start"] - 20):item["start"]]
    found = list(NEGATION_RE.finditer(prefix))
    if not found:
        return None
    last = found[-1]
    if re.fullmatch(r"\s*(?:再|将|会|能|构成|形成|带来|出现|明显|显著|持续|继续|的|be|a|an|longer|remain|still|material|significant|\s)*", prefix[last.end():], re.I):
        return hit(last, max(clause_start, item["start"] - 20))
    return None


def extract_signals(title):
    signals = []
    for start, end in clauses(title):
        text = title[start:end]
        factors = [(name, hit(m, start)) for name, rx in FACTOR_RES.items() for m in rx.finditer(text)]
        # Acronyms can be tickers. "Initiate on HBM at Buy" is a security
        # initiation, not high-bandwidth-memory pricing; no bank-specific rule.
        factors = [(name, f) for name, f in factors if not
                   (f["term"].upper() == "HBM" and
                    re.search(r"(?:initiat\w*|coverage).{0,20}\bon\s*$", title[max(start, f["start"] - 45):f["start"]], re.I) and
                    re.match(r"\s+at\s+", title[f["end"]:], re.I))]
        polarities = [(level, hit(m, start)) for level, rx in POLARITY_RES for m in rx.finditer(text)]
        # These technical compound nouns do not establish an adverse impact.
        polarities = [(level, p) for level, p in polarities if not
                      (p["term"] == "风险" and re.match(r"准备金|敞口|管理|回报|预算|中性|平价", title[p["end"]:]))]
        reliefs = [hit(m, start) for m in RELIEF_RE.finditer(text)]
        conditions = [hit(m, start) for m in CONDITION_RE.finditer(text)]
        for name, factor in factors:
            if not polarities:
                continue
            # A directional word adjacent to a factor is only a price/demand
            # movement when an actual impact word is also present in the clause.
            impacts = [(s, p) for s, p in polarities if p["term"].lower() not in MOVEMENT_TERMS]
            choices = impacts or polarities
            level, polarity = min(choices, key=lambda sp: (gap(factor, sp[1]), sp[1]["start"]))
            flags = []
            if len({n for n, _ in factors}) > 1:
                flags.append("multiple_factor_families_in_clause")
            if polarity["term"].lower() in MOVEMENT_TERMS:
                flags.append("movement_word_not_causal_impact")
            if polarity["term"].lower() in {"风险", "risk", "risks"}:
                flags.append("risk_word_not_explicit_causal_impact")
            if re.search(r"[？?]|能否|是否", text):
                flags.append("question_not_asserted_baseline")
            if name == "内存/存储价格" and not re.search(r"价格|涨价|降价|定价|成本|\b(?:pric\w*|cost\w*|ASP)\b", text, re.I):
                flags.append("memory_mention_without_price_word")
            negation = nearby_negation(title, polarity, start)
            # Also handle "没有需求支撑" / "无利率风险": a factor noun can
            # intervene between the negator and the impact word.
            if not negation and factor["end"] <= polarity["start"] and gap(factor, polarity) <= 8:
                negation = nearby_negation(title, factor, start)
            modifiers, weakening = [], False
            # Associate a relief modifier only with its nearest negative term.
            for relief in reliefs:
                negative = [p for s, p in polarities if s == -1]
                nearest = min(negative, key=lambda p: (gap(p, relief), p["start"])) if negative else None
                if level == -1 and nearest == polarity and gap(polarity, relief) <= 8:
                    modifiers.append(relief)
                    relief_negation = nearby_negation(title, relief, start)
                    if not relief_negation:
                        scope_negation = negation or nearby_negation(title, factor, start)
                        if scope_negation and scope_negation["term"].lower() not in {"不再", "no longer"}:
                            relief_negation = scope_negation
                    if relief_negation:
                        modifiers.append(relief_negation)
                        flags.append("negated_weakening_not_positive")
                    else:
                        weakening = True
            if negation and negation["term"].lower() in {"不再", "no longer"} and level == -1:
                weakening = True
            if weakening:
                effective = 1
                flags.append("weakening_not_new_tailwind")
            elif "negated_weakening_not_positive" in flags:
                effective = -1
            elif negation:
                effective = 0  # not good does not establish bad, and vice versa.
                flags.append("negated_polarity_abstained")
            else:
                effective = level
            mixed = len({n for n, _ in factors}) == 1 and {s for s, _ in choices} == {-1, 1}
            if mixed:
                effective = 0
                flags.append("opposed_impacts_same_factor_clause_abstained")
            if gap(factor, polarity) > 20:
                flags.append("distant_cooccurrence")
            signals.append({
                "factor": name, "factor_hit": factor, "polarity_hit": polarity,
                "raw_polarity": level, "polarity": effective, "weakening": weakening,
                "negation": negation, "modifiers": modifiers, "condition_hits": conditions,
                "mixed_impacts": mixed,
                "clause_polarity_hits": [{"raw_polarity": level, **p} for level, p in polarities],
                "clause": {"text": text, "start": start, "end": end}, "flags": sorted(set(flags)),
            })
    # Repeated factor words in a clause are evidence, not extra report votes.
    return signals


def object_for(row):
    obj = company_object(row)
    if obj:
        return obj
    industry = normalize(row.get("industry_l2"))
    if industry and industry not in MACRO_INDUSTRIES:
        return {"key": "industry:" + industry, "kind": "industry", "label": industry, "stock_code": ""}
    title = row.get("topic") or ""
    matches = [(m.start(), key) for key, rx in TOPIC_RES.items() if (m := rx.search(title))]
    if matches:
        label = min(matches)[1]
    elif industry:
        country = re.search(r"美国|中国|欧洲|日本|英国|韩国|印度|全球|\b(?:US|China|Europe|Japan|UK|India|Global)\b", title, re.I)
        label = (country.group() + "·" if country else "") + industry
    else:
        return None
    return {"key": "macro:" + label, "kind": "macro", "label": label, "stock_code": ""}


def deduplicate(rows):
    unique = {}
    def priority(row):
        return (row.get("date_status") not in ALLOWED_DATE_STATUSES or parse_date(row.get("date_meta")) is None,
                row.get("date_status") != "agree", json.dumps(row, ensure_ascii=False, sort_keys=True))
    for row in sorted(rows, key=priority):
        if not row.get("report_id"):
            raise ValueError("catalog row lacks report_id")
        unique.setdefault(row["report_id"], row)
    return list(unique.values())


def english_proxy(row):
    words = row.get("first_page_en_words")
    return {"text_layer": row.get("text_layer") or "unknown", "first_page_en_words": words,
            "available": row.get("text_layer") == "en" and isinstance(words, int) and words > 0,
            "scope": "catalog_first_page_proxy_only_body_unverified"}


def prepare(rows):
    unique = deduplicate(rows)
    stats = Counter(input_rows=len(rows), unique_reports=len(unique), duplicate_rows_collapsed=len(rows) - len(unique))
    groups, objects, observations, valid_dates = defaultdict(list), {}, [], []
    for row in unique:
        if row.get("date_status") not in ALLOWED_DATE_STATUSES:
            stats["excluded_date_status"] += 1
            continue
        day = parse_date(row.get("date_meta"))
        if day is None:
            stats["excluded_invalid_date"] += 1
            continue
        valid_dates.append(row["date_meta"])
        broker = normalize(row.get("broker"))
        if not broker or broker.lower() == "unknown":
            stats["excluded_unknown_broker"] += 1
            continue
        signals = extract_signals(row.get("topic") or "")
        stats["reports_with_factor_polarity"] += bool(signals)
        obj = object_for(row)
        if obj is None:
            stats["unscoped_signal_reports"] += bool(signals)
            continue
        objects.setdefault(obj["key"], obj)
        # Stable representative label, even if input rows arrive shuffled.
        if obj["label"] < objects[obj["key"]]["label"]:
            objects[obj["key"]] = obj
        by_factor = defaultdict(list)
        for signal in signals:
            by_factor[signal["factor"]].append(signal)
        for factor, found in by_factor.items():
            point = {"report_id": row["report_id"], "broker": broker, "date": row["date_meta"],
                     "date_status": row["date_status"], "title": row.get("topic") or "",
                     "company_label": normalize(row.get("company_name")), "object": obj, "factor": factor,
                     "signals": found, "first_page_english": english_proxy(row)}
            groups[obj["key"], factor].append(point)
            observations.append(point)
    stats["factor_observations"] = len(observations)
    return groups, objects, observations, stats, company_report_counts(unique), {
        "start": min(valid_dates) if valid_dates else None, "end": max(valid_dates) if valid_dates else None}


def baseline_days(points):
    """One house vote per date. Conditional/negated statements cannot vote.

    Opposing same-day house signals make that house/day ambiguous, never two
    institutions. An ambiguous latest day cancels the earlier house vote in L2.
    """
    buckets = defaultdict(list)
    for point in points:
        eligible = [s for s in point["signals"] if s["polarity"] and not s["condition_hits"]
                    and "question_not_asserted_baseline" not in s["flags"]]
        if eligible:
            buckets[point["date"], point["broker"]].append({**point, "signals": eligible})
    result = []
    for (day, broker), reports in sorted(buckets.items()):
        levels = {s["polarity"] for p in reports for s in p["signals"]}
        result.append({"date": day, "broker": broker, "polarity": next(iter(levels)) if len(levels) == 1 else 0,
                       "reports": sorted(reports, key=lambda p: p["report_id"])})
    return result


def flatten(votes):
    return [p for vote in votes for p in vote["reports"]]


def vote_counts(votes):
    return {"positive": sum(v["polarity"] == 1 for v in votes),
            "negative": sum(v["polarity"] == -1 for v in votes),
            "ambiguous": sum(v["polarity"] == 0 for v in votes)}


def dominant(votes):
    counts = vote_counts(votes)
    if counts["positive"] >= 2 and counts["positive"] > counts["negative"]:
        return 1
    if counts["negative"] >= 2 and counts["negative"] > counts["positive"]:
        return -1
    return 0


def candidate(grade, obj, factor, before, after, counts, *, split_date=None):
    earlier, later = flatten(before), flatten(after)
    points = earlier + later
    days = [p["date"] for p in points]
    flags = sorted({flag for p in points for s in p["signals"] for flag in s["flags"]})
    # A sector's own outlook is not yet evidence of a factor acting on a
    # recipient. Likewise, missing company metadata can misfile company titles.
    self_factor = {"美联储": "利率/美联储", "人民币": "美元/汇率/人民币", "美元": "美元/汇率/人民币",
                   "原油": "原油/油价", "黄金": "金价", "中国房地产": "房地产",
                   "开发与销售": "房地产", "存储/内存": "内存/存储价格"}
    if obj["kind"] != "company" and self_factor.get(obj["label"]) == factor:
        flags.append("factor_may_be_outlook_subject_not_causal_driver")
    if obj["kind"] == "industry":
        if any(re.search(r"[（(][A-Z0-9_]+\.[A-Z]+", p["title"], re.I) for p in points):
            flags.append("company_ticker_in_title_but_catalog_company_missing")
        if obj["label"] != "消费电子" and any(re.search(r"手机|smartphone", re.split(r"[：:]", p["title"])[0], re.I) for p in points):
            flags.append("phone_title_recipient_vs_catalog_industry_mismatch")
    if grade == "L2":
        flags.append("institution_composition_may_change")
    if grade == "L3":
        flags.append("single_conditional_title_not_confirmed_threshold_reversal")
    # A metadata clarity proxy only, NEVER SOP's body-verified 2-point score.
    clarity = 1 if flags or grade == "L3" else 2
    if grade == "L2" and set(flags) == {"institution_composition_may_change"} and min(max(vote_counts(before)[k] for k in ("positive", "negative")),
                                                max(vote_counts(after)[k] for k in ("positive", "negative"))) >= 3:
        clarity = 2
    if obj["kind"] == "company":
        heat, basis = company_heat(obj, points, counts)
    else:
        topic = INDUSTRY_HEAT_TOPICS.get(obj["label"], obj["label"])
        heat, basis = HEAT_MAP.get(topic, 0), "沿用 v2 主题热度表；行业仅显式标签映射，未映射=0"
    identity = [grade, obj["key"], factor,
                [[p["report_id"], [(s["factor_hit"]["start"], s["polarity_hit"]["start"]) for s in p["signals"]]] for p in earlier],
                [p["report_id"] for p in later]]
    cid = "LF-" + hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()[:16]
    return {"candidate_id": cid, "grade": grade, "status": "title_lead_body_unverified",
            "object": obj, "factor": factor, "earlier": earlier, "later": later,
            "earlier_votes": [{k: v[k] for k in ("date", "broker", "polarity")} for v in before],
            "later_votes": [{k: v[k] for k in ("date", "broker", "polarity")} for v in after],
            "window_start": min(days), "window_end": max(days),
            "interval_days": (parse_date(max(days)) - parse_date(min(days))).days if later else None,
            "split_date": split_date, "institution_counts": {
                "earlier": vote_counts(before), "later": vote_counts(after),
                "distinct_total": len({p["broker"] for p in points})},
            "heat": heat, "heat_basis": basis, "metadata_clarity": clarity,
            "ranking_heat_times_clarity": heat * clarity,
            "first_page_english": {"available_reports": sum(p["first_page_english"]["available"] for p in points),
                                   "reports": len(points), "all_available": all(p["first_page_english"]["available"] for p in points)},
            "flags": sorted(set(flags))}


def l1_candidates(obj, factor, days, counts):
    by_broker = defaultdict(list)
    for point in days:
        by_broker[point["broker"]].append(point)
    result = []
    for broker in sorted(by_broker):
        timeline = by_broker[broker]
        for i, before in enumerate(timeline):
            for after in timeline[i + 1:]:
                delta = (parse_date(after["date"]) - parse_date(before["date"])).days
                if delta > L1_DAYS:
                    break
                if 0 < delta and before["polarity"] * after["polarity"] == -1:
                    result.append(candidate("L1", obj, factor, [before], [after], counts))
    return result


def l2_candidates(obj, factor, days, counts):
    """At each end day, split its inclusive 92-day history into disjoint phases.

    Each phase uses each institution's latest dated vote, including ambiguous
    votes. Find a strict majority reversal with >=2 houses on each winning side.
    Keep one strongest split per end day/direction (then shortest evidence span).
    No report votes in both phases; the full evidence span is <=92, not 184.
    This is a title-sample majority, not a measured market consensus.
    """
    by_date = defaultdict(list)
    for point in days:
        by_date[point["date"]].append(point)
    dates, result = sorted(by_date), []
    for end_index, end in enumerate(dates):
        window = [d for d in dates[:end_index + 1] if (parse_date(end) - parse_date(d)).days <= L2_DAYS]
        suffix, latest = {}, {}
        for d in reversed(window):
            for point in by_date[d]:
                latest.setdefault(point["broker"], point)
            suffix[d] = dict(latest)
        left, best = {}, {}
        for split in window[1:]:
            previous = window[window.index(split) - 1]
            for point in by_date[previous]:
                left[point["broker"]] = point
            before, after = sorted(left.values(), key=lambda v: (v["date"], v["broker"])), sorted(suffix[split].values(), key=lambda v: (v["date"], v["broker"]))
            direction = dominant(before)
            if not direction or dominant(after) != -direction:
                continue
            c = candidate("L2", obj, factor, before, after, counts, split_date=split)
            a, b = c["institution_counts"]["earlier"], c["institution_counts"]["later"]
            strength = (min(abs(a["positive"] - a["negative"]), abs(b["positive"] - b["negative"])),
                        min(max(a["positive"], a["negative"]), max(b["positive"], b["negative"])),
                        -c["interval_days"], split)
            if direction not in best or strength > best[direction][0]:
                best[direction] = strength, c
        result.extend(c for _, c in best.values())
    return result


def make_candidates(rows):
    groups, objects, observations, stats, counts, coverage = prepare(rows)
    result = []
    for (key, factor), points in sorted(groups.items()):
        obj, days = objects[key], baseline_days(points)
        stats["ambiguous_house_dates"] += sum(p["polarity"] == 0 for p in days)
        result.extend(l1_candidates(obj, factor, days, counts))
        result.extend(l2_candidates(obj, factor, days, counts))
        for point in sorted(points, key=lambda p: (p["date"], p["broker"], p["report_id"])):
            # L3 is intentionally a single-clause lead, not two fabricated dates.
            by_clause = defaultdict(list)
            for s in point["signals"]:
                if (s["polarity"] or s["mixed_impacts"]) and s["condition_hits"]:
                    by_clause[s["clause"]["start"]].append(s)
            for found in by_clause.values():
                levels = {s["polarity"] for s in found}
                vote = {"date": point["date"], "broker": point["broker"],
                        "polarity": next(iter(levels)) if len(levels) == 1 else 0,
                        "reports": [{**point, "signals": found}]}
                result.append(candidate("L3", obj, factor, [vote], [], counts))
    result = list({c["candidate_id"]: c for c in result}.values())
    result.sort(key=lambda c: (-c["ranking_heat_times_clarity"], -c["metadata_clarity"], -c["heat"],
                               {"L1": 0, "L2": 1, "L3": 2}[c["grade"]],
                               -parse_date(c["window_end"]).toordinal(), c["object"]["key"], c["factor"], c["candidate_id"]))
    return result, dict(stats), coverage, observations


def md(value):
    return str(value).replace("|", "\\|").replace("\n", " ")


def point_line(point):
    words = []
    for s in point["signals"]:
        f, p = s["factor_hit"], s["polarity_hit"]
        mods = ",".join(m["term"] for m in s["modifiers"])
        condition = ",".join(m["term"] for m in s["condition_hits"])
        words.append(f"{f['term']}[{f['start']}:{f['end']}] + {p['term']}[{p['start']}:{p['end']}]→{s['polarity']:+d}"
                     + (f"，weakening（{mods or '不再'}）" if s["weakening"] else "")
                     + (f"，条件={condition}" if condition else ""))
    proxy = point["first_page_english"]
    return (f"{point['date']} {point['broker']} `{point['report_id']}`：{point['title']}；"
            + " / ".join(words) + f"；首页代理={'可用' if proxy['available'] else '不可用'}（{proxy['first_page_en_words']}词）")


def candidate_lines(candidates):
    lines = []
    for i, c in enumerate(candidates, 1):
        lines += [f"### {i}. {c['grade']} · {c['object']['label']} · {c['factor']}", "",
                  f"`{c['candidate_id']}`；热度×清晰度代理={c['heat']}×{c['metadata_clarity']}={c['ranking_heat_times_clarity']}；"
                  f"间隔={c['interval_days'] if c['interval_days'] is not None else '不适用（单标题）'}天；"
                  f"机构数={c['institution_counts']['distinct_total']}；两阶段票数={c['institution_counts']['earlier']} → {c['institution_counts']['later']}。", ""]
        for label, points in (("前", c["earlier"]), ("后", c["later"])):
            for point in points:
                lines.append(f"- {label}：{point_line(point)}")
        lines += ["", "标记：" + ("、".join(c["flags"]) or "无额外机器标记；仍须正文核实") + "。", ""]
    return lines or ["无候选。", ""]


def target_matches(point, target):
    if target == "摩根士丹利·小米":
        return point["broker"] == "摩根士丹利" and bool(re.search(r"小米|Xiaomi", point["object"]["label"], re.I))
    return point["broker"] == "高盛" and point["factor"] == "内存/存储价格"


def render_report(candidates, stats, coverage, observations, provenance):
    grades = Counter(c["grade"] for c in candidates)
    factors = Counter(c["factor"] for c in candidates)
    lines = ["# E-038 逻辑转向探测 v1（R021）", "",
             f"生成：{datetime.now().astimezone().isoformat(timespec='seconds')}；Codex CLI；精确服务模型 unknown。",
             "结果：REVIEW，待 Claude 验收。这里只是 catalog 标题线索，不能据此声称机构已经变脸或满足 SOP v1.2 进入备料的标准。", "",
             "## 输入与数量", "",
             f"catalog：`{provenance['catalog']}`；SHA256 `{provenance['sha256']}`；大小 {provenance['bytes']}；mtime_ns {provenance['mtime_ns']}。读前读后完整指纹一致。",
             f"输入 {stats['input_rows']:,} 行；唯一报告 {stats['unique_reports']:,}；折叠副本 {stats['duplicate_rows_collapsed']:,}；有效日期 {coverage['start']}–{coverage['end']}。",
             f"候选 **{len(candidates):,}**：L1 **{grades['L1']:,}**、L2 **{grades['L2']:,}**、L3 **{grades['L3']:,}**。同一因素、报告可能进入多个配对或等级，候选数不是独立事件数。",
             "统计：`" + json.dumps(stats, ensure_ascii=False, sort_keys=True) + "`。", "",
             "## 方法与排序口径", "",
             "1. 只 SELECT report_id、topic、broker、date_meta、date_status、company_name、stock_code、industry_l1/l2、text_layer、first_page_en_words。后三者中的文字层两字段仅用于任务要求的首页代理；不读取 filepath、PDF 正文或其他数据库。标题逐字符定位，[start:end) 从0起、右端不含，不做会改变位置的全角归一化。",
             "2. 因素同义词与正负词表见脚本常量（17类，含英文别名）。按逗号、分号、句号及转折词分句；转折不继承前句因素。同句每个因素词取最近的作用词；存在因果作用词时优先于上行/下行；不凭总体看好/评级/目标价判作用方向。多因素共现和仅价格方向单独降清晰度。",
             "3. 否定词修饰极性时弃权为0；不把“并非利好”直接认作利空。负向词附近的消退/缓解/减弱/趋缓/减轻或“不再”计+1并标 weakening；“未见压力缓解”保留负向。缓解只关联最近负向词，不跨分句。单因素同句正负作用冲突及问句不投基准票；风险准备金、风险敞口等技术名词不直接认作利空。条件语句单列 L3，不投 L1/L2 基准票，防止把风险情景当机构基准判断。",
             "4. 对象优先完整代码/公司名（不跨代码后缀合并）；无公司时非宏观 industry_l2 形成行业对象，否则用标题最先出现的 v2 宏观主题，缺主题时使用国家+宏观行业。公司报告不外溢为行业投票。无明确对象者不建序列。宏观主题/行业标签可能宽泛或错配，须人工核。",
             "5. 副本按 report_id 折叠，优先合格日期与 agree，再以所选元数据稳定排序；日期仅接受 agree/filename_vs_meta，后者尚有分歧。同机构同对象同因素同日汇总；正负冲突弃权，不制造同日反转。L1 枚举不同日期同机构的相反极性配对，0<间隔≤183天。",
             "6. L2 对每个末日取往前≤92天历史，枚举切点分成不重叠的前后阶段；每阶段每机构只取最近一日的一票（最新日冲突则弃权），不按报告篇数投票。前后严格多数方向相反且胜出方向各≥2家；前后全部证据总跨度≤92天。每末日每方向保留多数差距最大、胜出机构数更多、跨度更短的切点；可能重叠。样本机构构成可能变，不等于同一批机构都改口。",
             "7. L3 要求因素、极性与条件词同一分句，只是一条条件线索；后时点留空、间隔 null，不伪造前后报告，也不等于已证实利好/利空阈值。",
             "8. 热度直接复用 find_flips v2 个股表、≥30篇公司去重计数和主题表；行业只按显式标签映射到该表，其余0。这是固定选题代理，不是实测社媒流量。清晰度代理1/2按歧义标记降档，L3=1；L2两边各≥3家且无提取歧义才可估2。按热度×清晰度降序、清晰度、热度、等级L1/L2/L3、末日和稳定ID排序；该分数不是 SOP 的正文已核实清晰度，更不是14分打分卡。",
             "9. 首页英文代理沿用 v2：text_layer=en 且 first_page_en_words>0。只有3–5词也会标可用；不证明正文存在、英文段落可读或适合备料。", "",
             "## 按热度×清晰度前30", ""]
    lines += candidate_lines(candidates[:30])
    lines += ["## 因素汇总前10", "", "|因素|候选数|L1|L2|L3|对象数|", "|---|---:|---:|---:|---:|---:|"]
    for factor, count in factors.most_common(10):
        subset = [c for c in candidates if c["factor"] == factor]
        gc = Counter(c["grade"] for c in subset)
        lines.append(f"|{md(factor)}|{count}|{gc['L1']}|{gc['L2']}|{gc['L3']}|{len({c['object']['key'] for c in subset})}|")
    for target in ("摩根士丹利·小米", "高盛·存储/内存"):
        found = [c for c in candidates if any(target_matches(p, target) for p in c["earlier"] + c["later"])]
        observed = [p for p in observations if target_matches(p, target)]
        lines += ["", "## " + target, "",
                  f"候选 {len(found)}：" + json.dumps(dict(Counter(c["grade"] for c in found)), ensure_ascii=False) +
                  f"；可提取因素—极性标题观察 {len(observed)} 条（报告×因素，非唯一报告）。",
                  "命中不表示该机构已发生逻辑转向；未命中也不证明没有转向。", ""]
        lines += candidate_lines(found)
        lines += ["### 标题观察（包括无法形成相反时点配对的单边线索）", ""]
        lines += ["- " + point_line(p) for p in sorted(observed, key=lambda p: (p["date"], p["report_id"], p["factor"]))]
    lines += ["", "## 方法局限与未验证项", "",
              "标题共现不能证明因果、方向的承担者或真实机构基准判断。供给/需求、油价/内存价格、汇率、利率等因素族中，涨跌、地域、品种、期限、谁受益等条件可能不同；例如需求由强转弱，不等于同样需求条件的作用方向反转。原词和两侧标题全部保留，不能凭机器配对直接下结论。",
              "行业及宏观分组可能混入不同子行业/地域；公司字段可能错漏、代码后缀或前导零会拆散同一公司。多个因素可能共享同一作用词；方向词有时描述因素自身而非对对象的影响。否定、转折、英文形态、长距离依赖、截断标题和反问均可能漏判/误判。weakening 是压力减弱，不是新增利好；条件提示不代表阈值两边都已写出。",
              "本轮未读任何PDF，未验证真实发行日、原标题翻译、正文立场/页码/因果条件、同一团队、正文文字层、量化幅度/期限、金融专业判断、召回率/误报率或选题最终成立性。多机构票数只反映库中有信号标题，机构覆盖和选题偏差未校正。候选可能重叠，不能当独立事件计数。",
              "执行验证与合成夹具保留在 tmp/codex_runs/E-038/。使用：", "", "```sh",
              "PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/find_logic_flips.py",
              "PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_find_logic_flips.py", "```", "",
              "仅新增任务卡允许文件；没有PDF、rag_data、网络或外接盘访问，没有Git写操作、删除、安装或发布。看板、日志由Claude验收后串行汇总，本轮未改。", ""]
    return "\n".join(lines)


def validate_paths(catalog, out):
    catalog, out = Path(catalog).resolve(), Path(out).resolve()
    run_root = RUN_ROOT.resolve()
    if run_root != RUN_ROOT or DEFAULT_CATALOG.resolve() != DEFAULT_CATALOG or DEFAULT_OUT.resolve() != DEFAULT_OUT:
        raise ValueError("default/run path symlink escape")
    if catalog != DEFAULT_CATALOG and not (catalog.is_relative_to(run_root) and catalog.suffix == ".sqlite"):
        raise ValueError("catalog must be local catalog_v1 or an E-038 synthetic SQLite")
    if out != DEFAULT_OUT and not out.is_relative_to(run_root):
        raise ValueError("output must be logic_flips_v1 or an E-038 subdirectory")
    for name in ("logic_flips.jsonl", "report.md"):
        if (out / name).resolve().parent != out or (out / name).resolve() == catalog:
            raise ValueError("output symlink/path escape")
    for suffix in ("-wal", "-journal"):
        sidecar = Path(str(catalog) + suffix)
        if sidecar.exists() and sidecar.stat().st_size:
            raise ValueError("active catalog sidecar; immutable snapshot unsafe")
    return catalog, out


def build(catalog=DEFAULT_CATALOG, out=DEFAULT_OUT):
    catalog, out = validate_paths(catalog, out)
    before = fingerprint(catalog)
    with closing(sqlite3.connect(catalog.as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        conn.execute("PRAGMA query_only=ON")
        conn.row_factory = sqlite3.Row
        rows = [dict(r) for r in conn.execute("SELECT " + ",".join(CATALOG_COLUMNS) + " FROM catalog")]
    candidates, stats, coverage, observations = make_candidates(rows)
    if fingerprint(catalog) != before:
        raise ValueError("catalog changed during detection; no output written")
    provenance = {"catalog": str(catalog.relative_to(ROOT)), **before}
    out.mkdir(parents=True, exist_ok=True)
    (out / "logic_flips.jsonl").write_text("".join(json.dumps(c, ensure_ascii=False, sort_keys=True) + "\n" for c in candidates), encoding="utf-8")
    (out / "report.md").write_text(render_report(candidates, stats, coverage, observations, provenance), encoding="utf-8")
    return {"out": str(out.relative_to(ROOT)), "candidate_count": len(candidates),
            "grade_distribution": {g: sum(c["grade"] == g for c in candidates) for g in ("L1", "L2", "L3")},
            "stats": stats, "coverage": coverage, "catalog_provenance": provenance}


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    cli.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = cli.parse_args(argv)
    try:
        print(json.dumps(build(args.catalog, args.out), ensure_ascii=False, indent=2))
    except (ValueError, OSError, sqlite3.Error) as exc:
        cli.exit(1, f"find_logic_flips: {exc}\n")


if __name__ == "__main__":
    main()
