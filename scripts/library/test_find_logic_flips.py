#!/usr/bin/env python3
"""E-038 synthetic, retained catalogs only. No TemporaryDirectory cleanup.

PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_find_logic_flips.py
"""

from collections import Counter
from datetime import date, timedelta
import json
from pathlib import Path
import random
import sqlite3
import tempfile
import unittest

import find_logic_flips as logic


def row(rid, title, day="2026-01-01", broker="甲行", **extra):
    return {"report_id": rid, "topic": title, "date_meta": day, "broker": broker,
            "date_status": "agree", "company_name": "小米集团", "stock_code": "1810.HK",
            "industry_l1": "科技与互联网", "industry_l2": "消费电子",
            "text_layer": "en", "first_page_en_words": 300, **extra}


def memory_signals(title):
    return [s for s in logic.extract_signals(title) if s["factor"] == "内存/存储价格"]


def candidates(rows, grade):
    return [c for c in logic.make_candidates(rows)[0] if c["grade"] == grade]


class LogicTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        logic.RUN_ROOT.mkdir(parents=True, exist_ok=True)
        cls.retained = Path(tempfile.mkdtemp(prefix="test-", dir=logic.RUN_ROOT))
        print("Retained synthetic artifacts:", cls.retained, flush=True)

    def test_required_polarity_words(self):
        for term in logic.POSITIVE_TERMS:
            with self.subTest(term=term):
                self.assertEqual(memory_signals("内存价格" + term)[0]["polarity"], 1)
        for term in logic.NEGATIVE_TERMS:
            with self.subTest(term=term):
                self.assertEqual(memory_signals("内存价格" + term)[0]["polarity"], -1)

    def test_synonyms_case_and_raw_offsets(self):
        title = "前瞻：hBm价格提振利润"
        s = memory_signals(title)[0]
        self.assertEqual(s["factor_hit"]["term"], "hBm")
        self.assertEqual(s["polarity_hit"]["term"], "提振")
        for h in (s["factor_hit"], s["polarity_hit"]):
            self.assertEqual(title[h["start"]:h["end"]], h["term"])
        self.assertEqual(len(logic.FACTOR_PATTERNS), 17)

    def test_english_polarity(self):
        self.assertEqual(memory_signals("Memory prices support earnings")[0]["polarity"], 1)
        self.assertEqual(memory_signals("DRAM prices weigh on margins")[0]["polarity"], -1)
        self.assertEqual(memory_signals("Memory pressure is easing")[0]["polarity"], 1)
        self.assertEqual(memory_signals("Memory is no longer a headwind")[0]["polarity"], 1)

    def test_hbm_ticker_is_not_memory(self):
        self.assertEqual(memory_signals("Global Copper: Initiate on HBM at Buy High Risk and LUN at Buy"), [])
        self.assertEqual(memory_signals("HBM价格推动利润")[0]["polarity"], 1)

    def test_punctuation_no_factor_inheritance(self):
        for separator in ("，", ",", "；", ";", "。", ". "):
            with self.subTest(separator=separator):
                self.assertEqual(memory_signals("内存价格" + separator + "提振利润"), [])

    def test_contrasts_separate_clauses(self):
        for prefix in ("尽管", "虽然", ""):
            title = prefix + "内存价格支撑利润但存储成本压制毛利"
            signals = memory_signals(title)
            self.assertEqual([s["polarity"] for s in signals], [1, -1])
            self.assertNotEqual(signals[0]["clause"]["start"], signals[1]["clause"]["start"])
        self.assertEqual(memory_signals("内存价格支撑利润但风险增加")[0]["polarity"], 1)
        self.assertEqual(len(memory_signals("内存价格不但支撑利润")), 1)

    def test_weakening_not_new_tailwind(self):
        for term in ("缓解", "减弱", "消退", "趋缓", "减轻"):
            s = memory_signals("内存价格压力" + term)[0]
            self.assertEqual(s["polarity"], 1)
            self.assertTrue(s["weakening"])
            self.assertEqual(s["raw_polarity"], -1)
            self.assertIn(term, [h["term"] for h in s["modifiers"]])
        self.assertTrue(memory_signals("内存价格不再拖累利润")[0]["weakening"])

    def test_negated_weakening_stays_negative(self):
        for title in ("内存价格压力未见缓解", "未见内存价格压力缓解", "内存价格未见压力缓解", "内存价格压力没有缓解", "内存价格压力不再缓解"):
            with self.subTest(title=title):
                s = memory_signals(title)[0]
                self.assertEqual(s["polarity"], -1)
                self.assertFalse(s["weakening"])

    def test_relief_does_not_cross_clause_or_negative_term(self):
        self.assertEqual(memory_signals("内存压力，需求风险缓解")[0]["polarity"], -1)
        self.assertEqual(memory_signals("内存压力与需求风险缓解")[0]["polarity"], -1)

    def test_negation_abstains(self):
        for title in ("内存价格并非利好", "内存价格没有支撑利润", "Memory is not a tailwind", "无内存价格压力", "没有内存价格支撑"):
            with self.subTest(title=title):
                s = memory_signals(title)[0]
                self.assertEqual(s["polarity"], 0)
        self.assertFalse(candidates([row("1", "内存价格并非利好"), row("2", "内存价格拖累利润", "2026-02-01")], "L1"))

    def test_movement_not_confused_with_explicit_impact(self):
        s = memory_signals("内存价格上行压制利润")[0]
        self.assertEqual(s["polarity"], -1)
        self.assertEqual(s["polarity_hit"]["term"], "压制")
        self.assertIn("movement_word_not_causal_impact", memory_signals("内存价格上行")[0]["flags"])
        self.assertEqual(memory_signals("内存价格上行施压利润")[0]["polarity"], -1)

    def test_risk_compounds_and_questions_not_baseline(self):
        self.assertEqual(logic.extract_signals("人民币外汇风险准备金率下调"), [])
        rows = [row("1", "内存价格能否提振利润？"), row("2", "内存价格压制利润", "2026-02-01")]
        self.assertEqual(candidates(rows, "L1"), [])

    def test_single_factor_opposed_metrics_abstain(self):
        signals = logic.extract_signals("金价回调压制销售却支撑毛利")
        self.assertEqual(signals[0]["polarity"], 0)
        self.assertEqual({h["term"] for h in signals[0]["clause_polarity_hits"]}, {"压制", "支撑"})
        cs = candidates([row("1", "若金价过高将压制销售却支撑毛利")], "L3")
        self.assertEqual(len(cs), 1)
        self.assertEqual(cs[0]["earlier_votes"][0]["polarity"], 0)

    def test_l1_positive_to_negative_and_reverse(self):
        for a, b in (("支撑", "压制"), ("拖累", "提振")):
            cs = candidates([row("1", "内存价格" + a), row("2", "存储价格" + b, "2026-02-01")], "L1")
            self.assertEqual(len(cs), 1)
            self.assertEqual(cs[0]["interval_days"], 31)
            self.assertEqual(cs[0]["institution_counts"]["distinct_total"], 1)

    def test_l1_window_inclusive(self):
        initial = date(2026, 1, 1)
        for delta, expected in ((0, 0), (183, 1), (184, 0)):
            with self.subTest(delta=delta):
                cs = candidates([row("1", "内存价格支撑"), row("2", "内存价格压制", (initial + timedelta(days=delta)).isoformat())], "L1")
                self.assertEqual(len(cs), expected)

    def test_no_cross_broker_or_company_or_factor_l1(self):
        base = row("1", "内存价格支撑")
        for newer in (row("2", "内存价格压制", "2026-02-01", broker="乙行"),
                      row("2", "内存价格压制", "2026-02-01", stock_code="AAPL"),
                      row("2", "油价压制", "2026-02-01")):
            self.assertEqual(candidates([base, newer], "L1"), [])

    def test_same_date_conflict_abstains(self):
        rows = [row("1", "内存价格支撑"), row("2", "内存价格压制"), row("3", "内存价格压制", "2026-02-01")]
        self.assertEqual(candidates(rows, "L1"), [])
        self.assertEqual(logic.make_candidates(rows)[1]["ambiguous_house_dates"], 1)

    def test_l1_retains_weakening_flag(self):
        cs = candidates([row("1", "内存价格压力"), row("2", "内存价格压力缓解", "2026-02-01")], "L1")
        self.assertEqual(len(cs), 1)
        self.assertIn("weakening_not_new_tailwind", cs[0]["flags"])
        self.assertEqual(cs[0]["metadata_clarity"], 1)

    def four_house_rows(self, gap=92, reverse=False):
        end = (date(2026, 1, 1) + timedelta(days=gap)).isoformat()
        a, b = ("压制", "支撑") if reverse else ("支撑", "压制")
        return [row("1", "内存价格" + a, broker="甲行"), row("2", "内存价格" + a, broker="乙行"),
                row("3", "内存价格" + b, end, broker="丙行"), row("4", "内存价格" + b, end, broker="丁行")]

    def test_l2_majority_reversal_both_directions(self):
        for reverse in (False, True):
            cs = candidates(self.four_house_rows(reverse=reverse), "L2")
            self.assertEqual(len(cs), 1)
            self.assertEqual(cs[0]["institution_counts"]["distinct_total"], 4)
            self.assertEqual(cs[0]["interval_days"], 92)
            before, after = cs[0]["earlier"], cs[0]["later"]
            self.assertTrue({p["report_id"] for p in before}.isdisjoint(p["report_id"] for p in after))

    def test_l2_window_inclusive(self):
        self.assertEqual(len(candidates(self.four_house_rows(92), "L2")), 1)
        self.assertEqual(candidates(self.four_house_rows(93), "L2"), [])

    def test_l2_not_report_counts(self):
        rows = self.four_house_rows()
        rows[1]["broker"] = "甲行"
        self.assertEqual(candidates(rows, "L2"), [])

    def test_l2_tie_not_majority(self):
        rows = self.four_house_rows()
        rows.extend([row("5", "内存价格压制", broker="戊行"), row("6", "内存价格压制", broker="己行")])
        self.assertEqual(candidates(rows, "L2"), [])

    def test_latest_house_vote_cancels_older_vote(self):
        rows = [row("1", "内存价格支撑"), row("2", "内存价格压制", "2026-01-02"),
                row("3", "内存价格支撑", "2026-01-02")]
        days = logic.baseline_days(logic.prepare(rows)[2])
        self.assertEqual([(v["date"], v["polarity"]) for v in days], [("2026-01-01", 1), ("2026-01-02", 0)])
        # Two negative houses in the later phase; the latest conflict prevents
        # counting 甲行 as a second positive house in any preceding phase.
        rows.extend([row("4", "内存价格支撑", "2026-01-02", "乙行"),
                     row("5", "内存价格压制", "2026-01-03", "丙行"),
                     row("6", "内存价格压制", "2026-01-03", "丁行")])
        self.assertEqual(candidates(rows, "L2"), [])

    def test_l3_conditional_single_clause_only(self):
        rows = [row("1", "若内存价格过高将压制利润")]
        cs = candidates(rows, "L3")
        self.assertEqual(len(cs), 1)
        self.assertEqual(cs[0]["later"], [])
        self.assertIsNone(cs[0]["interval_days"])
        self.assertEqual([h["term"] for h in cs[0]["earlier"][0]["signals"][0]["condition_hits"]], ["若", "过高"])
        self.assertEqual(candidates([row("1", "若内存价格过高，利润承压")], "L3"), [])

    def test_conditional_not_house_baseline(self):
        rows = [row("1", "若内存价格下行会提振利润"), row("2", "内存价格压制利润", "2026-02-01")]
        self.assertEqual(candidates(rows, "L1"), [])
        self.assertTrue(candidates(rows, "L3"))

    def test_deduplicate_and_bad_date_status(self):
        rows = [row("1", "内存价格支撑"), row("1", "内存价格支撑", "2026-01-02", date_status="filename_vs_meta"),
                row("2", "内存价格压制", "2026-02-01"), row("3", "内存价格压制", date_status="folder_far"),
                row("4", "内存价格压制", "2026-02-30"), row("5", "内存价格压制", broker="unknown")]
        cs, stats, _, _ = logic.make_candidates(rows)
        self.assertEqual(Counter(c["grade"] for c in cs), {"L1": 1})
        self.assertEqual(stats["duplicate_rows_collapsed"], 1)
        self.assertEqual(stats["excluded_date_status"], 1)
        self.assertEqual(stats["excluded_invalid_date"], 1)
        self.assertEqual(stats["excluded_unknown_broker"], 1)

    def test_industry_and_macro_objects(self):
        a = row("1", "内存价格支撑利润", company_name="", stock_code="", industry_l2="半导体-存储")
        b = row("2", "内存价格压制利润", "2026-02-01", company_name="", stock_code="", industry_l2="半导体-存储")
        cs = candidates([a, b], "L1")
        self.assertEqual(cs[0]["object"]["kind"], "industry")
        self.assertEqual(cs[0]["heat"], 2)
        macro = row("3", "中国经济：油价压制需求", company_name="", stock_code="", industry_l2="宏观经济")
        self.assertEqual(logic.object_for(macro)["label"], "中国经济/GDP")

    def test_heat_reuses_v2_and_first_page_proxy(self):
        cs = candidates([row("1", "内存价格支撑", first_page_en_words=3), row("2", "内存价格压制", "2026-02-01", text_layer="none")], "L1")
        self.assertEqual(cs[0]["heat"], 2)
        self.assertEqual(cs[0]["first_page_english"]["available_reports"], 1)
        self.assertFalse(cs[0]["first_page_english"]["all_available"])

    def test_stable_under_input_order(self):
        rows = self.four_house_rows(30) + [row("5", "若内存价格过高将压制利润", "2026-01-15")]
        before = logic.make_candidates(rows)[0]
        random.Random(38).shuffle(rows)
        self.assertEqual(before, logic.make_candidates(rows)[0])

    def test_readonly_synthetic_catalog_and_build(self):
        path = self.retained / "fixture.sqlite"
        rows = self.four_house_rows(30) + [row("5", "若内存价格过高将压制利润", "2026-01-15")]
        with sqlite3.connect(path) as conn:
            conn.execute("CREATE TABLE catalog (" + ",".join(k + (" INTEGER" if k == "first_page_en_words" else " TEXT") for k in logic.CATALOG_COLUMNS) + ")")
            conn.executemany("INSERT INTO catalog VALUES (" + ",".join("?" for _ in logic.CATALOG_COLUMNS) + ")",
                             [tuple(r[k] for k in logic.CATALOG_COLUMNS) for r in rows])
        before = logic.fingerprint(path)
        out = self.retained / "output"
        summary = logic.build(path, out)
        self.assertEqual(logic.fingerprint(path), before)
        self.assertEqual(summary["grade_distribution"], {"L1": 0, "L2": 1, "L3": 1})
        content = (out / "logic_flips.jsonl").read_bytes()
        logic.build(path, out)
        self.assertEqual(content, (out / "logic_flips.jsonl").read_bytes())
        self.assertTrue((out / "report.md").is_file())
        (self.retained / "build_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    def test_path_restrictions(self):
        for path in (logic.ROOT / "rag_data/reports.db", Path("/Volumes/NAMEZY/catalog.sqlite")):
            with self.assertRaises(ValueError):
                logic.validate_paths(path, self.retained)
        with self.assertRaises(ValueError):
            logic.validate_paths(logic.DEFAULT_CATALOG, logic.ROOT / "content/private/library/flips_v2")

    def test_active_sidecar_rejected(self):
        path = self.retained / "active.sqlite"
        path.write_bytes(b"synthetic placeholder")
        Path(str(path) + "-wal").write_bytes(b"active sidecar fixture; retained")
        with self.assertRaises(ValueError):
            logic.validate_paths(path, self.retained / "active-out")


if __name__ == "__main__":
    unittest.main(verbosity=2)
