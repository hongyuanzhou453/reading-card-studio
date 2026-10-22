#!/usr/bin/env python3
"""E-034 synthetic catalog/CLI tests. Retain fixtures; never read real PDFs."""

from contextlib import closing
from datetime import date
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import find_flips as finder


def report(number, day, title="黄金看涨", broker="机构甲", code="", name="", **extra):
    row = dict(report_id=f"{number:016x}", filepath=f"metadata-only/{number}.pdf",
               broker=broker, date_meta=day, date_status="agree", topic=title,
               stock_code=code, company_name=name, is_industry_report=0,
               rating_raw="", rating_action_raw="", pages=8, text_layer="en", first_page_en_words=300)
    row.update(extra)
    return row


def candidates(rows):
    return finder.make_candidates(rows)[0]


class FlipTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        finder.RUN_ROOT.mkdir(parents=True, exist_ok=True)
        cls.kept = Path(tempfile.mkdtemp(prefix="tests_", dir=finder.RUN_ROOT))
        print(f"retained_test_directory={cls.kept}", flush=True)

    def fixture(self, rows, name=None):
        directory = self.kept / (name or self._testMethodName)
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / "catalog.sqlite"
        with closing(sqlite3.connect(path)) as conn:
            conn.execute("CREATE TABLE catalog (" + ",".join(finder.CATALOG_COLUMNS) + ")")
            conn.executemany("INSERT INTO catalog VALUES (" + ",".join("?" for _ in finder.CATALOG_COLUMNS) + ")",
                             [tuple(r.get(k) for k in finder.CATALOG_COLUMNS) for r in rows])
            conn.commit()
        return path, directory / "out"

    def test_a_opposing_view(self):
        result = candidates([report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空")])
        self.assertEqual([(c["grade_candidate"], c["object"]["label"]) for c in result], [("A", "黄金")])
        self.assertEqual(result[0]["initial_scores"]["change_strength"], 2)

    def test_a_allocation_tier_change(self):
        result = candidates([report(1, "2026-01-05", "港股超配"), report(2, "2026-03-05", "港股降至均配")])
        self.assertEqual([c["grade_candidate"] for c in result], ["A"])
        self.assertEqual(result[0]["matched_pairs"][0]["axes"], ["allocation"])

    def test_explicit_tier_change_without_old_level_is_only_a_lead(self):
        result = candidates([report(1, "2026-06-03", "港股降至均配"), report(2, "2026-06-06", "港股评级下调至标配")])
        self.assertEqual([c["grade_candidate"] for c in result], ["A"])
        self.assertEqual(result[0]["matched_pairs"][0]["match_basis"], "explicit_allocation_change_in_title_prior_level_unknown")
        self.assertEqual(result[0]["timepoints"][0]["axes"]["allocation"], [0])
        self.assertEqual(candidates([report(1, "2026-06-03", "港股维持均配"), report(2, "2026-06-06", "港股维持均配")]), [])

    def test_missing_company_metadata_does_not_turn_stock_rating_into_index(self):
        self.assertEqual(candidates([report(1, "2026-01-05", "示例公司A股上调至买入评级"),
                                     report(2, "2026-03-05", "另一公司A股下调至卖出")]), [])

    def test_oil_revision_does_not_borrow_neighbor_company_rating(self):
        rows = [report(1, "2026-03-23", "研究720：示例公司上调评级、油价预测上调，中国宏观"),
                report(2, "2026-06-15", "原油分析：下调油价预测")]
        result = candidates(rows)
        self.assertEqual([(c["object"]["label"], c["grade_candidate"]) for c in result], [("原油", "A")])

    def test_foreign_rate_paths_do_not_become_fed(self):
        titles = ["India RBI policy review: December rate cut expected", "日本经济：预计央行加息", "美联储已经降息"]
        for title in titles:
            points = finder.object_reports(report(1, "2026-01-05", title))
            self.assertFalse(any(o["key"] == "topic:美联储" and p["axes"] for o, p in points), title)
        result = candidates([report(1, "2026-01-05", "美国经济：预计降息"), report(2, "2026-03-05", "美国经济：预计加息")])
        self.assertEqual([c["grade_candidate"] for c in result], ["A"])

    def test_index_metadata_is_not_a_company(self):
        result = candidates([report(1, "2026-01-05", "乐观", code="MXCN", name="MSCI中国指数"),
                             report(2, "2026-03-05", "悲观", code="MXCN", name="MSCI中国指数")])
        self.assertEqual(result[0]["object"]["kind"], "topic")
        self.assertEqual(result[0]["object"]["label"], "MSCI中国")

    def test_index_outside_topic_vocabulary_not_mistaken_for_company(self):
        self.assertEqual(candidates([report(1, "2026-01-05", "上调盈利预测", code="KOSPI", name="韩国综合股价指数"),
                                     report(2, "2026-03-05", "下调盈利预测", code="KOSPI", name="韩国综合股价指数")]), [])

    def test_a_opposite_forecast_verbs_without_house_view(self):
        result = candidates([report(1, "2026-01-05", "原油上调价格预测"), report(2, "2026-03-05", "原油下调价格预测")])
        self.assertEqual([c["grade_candidate"] for c in result], ["A"])

    def test_b_forecast_cut_but_still_bullish(self):
        result = candidates([report(1, "2026-01-05", "黄金看涨，上调价格预测"),
                             report(2, "2026-03-05", "黄金仍看涨，下调价格预测")])
        self.assertEqual([c["grade_candidate"] for c in result], ["B"])
        self.assertEqual(result[0]["matched_pairs"][0]["match_basis"], "same_direction_forecast_revision")

    def test_b_repeated_same_direction_forecast_revisions(self):
        result = candidates([report(1, "2026-01-05", "原油上修价格预测"), report(2, "2026-03-05", "原油上调价格预测")])
        self.assertEqual([c["grade_candidate"] for c in result], ["B"])

    def test_b_softening_is_general_not_gs_override(self):
        result = candidates([report(1, "2026-01-05", "原油结构性看涨，短期谨慎"),
                             report(2, "2026-03-05", "原油价格将放缓而非逆转涨势")])
        self.assertEqual([c["grade_candidate"] for c in result], ["B"])
        self.assertEqual(result[0]["matched_pairs"][0]["match_basis"], "same_direction_softening_no_numeric_revision_extracted")
        self.assertFalse(any(s["forecast_revision"] for p in result[0]["timepoints"] for s in p["signals"]))

    def test_c_same_iso_week_different_reports(self):
        result = candidates([report(1, "2026-01-05", "智能手机乐观"), report(2, "2026-01-11", "智能手机悲观")])
        self.assertEqual([c["grade_candidate"] for c in result], ["C"])
        self.assertEqual(result[0]["initial_scores"]["change_strength"], 1)
        self.assertIn("teams_unverified", result[0]["matched_pairs"][0]["match_basis"])

    def test_c_same_day_counts_one_date_no_extra_evidence(self):
        result = candidates([report(1, "2026-01-05"), report(2, "2026-01-05", "黄金看空")])
        self.assertEqual(result[0]["grade_candidate"], "C")
        self.assertEqual(result[0]["evidence_metrics"]["timepoint_dates_count"], 1)
        self.assertEqual(result[0]["initial_scores"]["evidence_availability"], 0)

    def test_different_iso_weeks_even_one_day_gap_is_a(self):
        result = candidates([report(1, "2026-01-04"), report(2, "2026-01-05", "黄金看空")])
        self.assertEqual([c["grade_candidate"] for c in result], ["A"])

    def test_iso_week_across_year_boundary_is_c(self):
        result = candidates([report(1, "2025-12-31"), report(2, "2026-01-01", "黄金看空")])
        self.assertEqual([c["grade_candidate"] for c in result], ["C"])

    def test_twelve_calendar_months_boundary(self):
        self.assertEqual(len(candidates([report(1, "2025-01-05"), report(2, "2026-01-05", "黄金看空")])), 1)
        self.assertEqual(candidates([report(1, "2025-01-05"), report(2, "2026-01-06", "黄金看空")]), [])
        self.assertEqual(finder.anniversary(date(2024, 2, 29)), date(2025, 2, 28))
        self.assertEqual(len(candidates([report(1, "2024-02-29"), report(2, "2025-02-28", "黄金看空")])), 1)
        self.assertEqual(candidates([report(1, "2024-02-29"), report(2, "2025-03-01", "黄金看空")]), [])

    def test_windows_do_not_chain_but_keep_cross_boundary_pairs(self):
        result = candidates([report(1, "2024-01-05"), report(2, "2024-11-05", "黄金看空"),
                             report(3, "2025-09-05")])
        self.assertEqual(len(result), 2)
        pairs = {(p["earlier_report_id"], p["later_report_id"]) for c in result for p in c["matched_pairs"]}
        self.assertEqual(pairs, {(f"{1:016x}", f"{2:016x}"), (f"{2:016x}", f"{3:016x}")})
        for c in result:
            self.assertLessEqual(date.fromisoformat(c["window_end"]), finder.anniversary(date.fromisoformat(c["window_start"])))

    def test_rating_only_metadata_does_not_seed(self):
        result = candidates([report(1, "2026-01-05", "公司近况", code="A.US", rating_raw="买入", rating_action_raw="上调"),
                             report(2, "2026-03-05", "公司近况", code="A.US", rating_raw="卖出", rating_action_raw="下调")])
        self.assertEqual(result, [])

    def test_company_rating_changes_block_selection(self):
        result = candidates([report(1, "2026-01-05", "上调评级至买入", code="A.US", name="示例公司"),
                             report(2, "2026-03-05", "下调评级至卖出", code="A.US", name="示例公司")])
        self.assertEqual(result[0]["initial_scores"]["card_compliance"], 0)
        self.assertTrue(result[0]["selection_blocked"])

    def test_company_operating_view_changes_need_manual_alternative(self):
        result = candidates([report(1, "2026-01-05", "公司前景乐观", code="A.US"), report(2, "2026-03-05", "公司前景悲观", code="A.US")])
        self.assertEqual(result[0]["initial_scores"]["card_compliance"], 1)
        self.assertFalse(result[0]["selection_blocked"])

    def test_commodity_compliance_and_manual_scores(self):
        c = candidates([report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空")])[0]
        self.assertEqual(c["initial_scores"]["card_compliance"], 2)
        self.assertIsNone(c["initial_scores"]["reason_clarity"])
        self.assertIsNone(c["initial_scores"]["teaching_value"])
        self.assertEqual(c["total_score_lower_bound"], 7)

    def test_english_ratio_and_no_body_claim(self):
        rows = [report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空"), report(3, "2026-05-05", "黄金看涨")]
        c = candidates(rows)[0]
        self.assertEqual(c["initial_scores"]["evidence_availability"], 2)
        rows[-1]["text_layer"] = "none"
        c = candidates(rows)[0]
        self.assertAlmostEqual(c["evidence_metrics"]["english_first_page_ratio"], 2/3)
        self.assertEqual(c["initial_scores"]["evidence_availability"], 1)
        for r in rows:
            r["first_page_en_words"] = 0
        self.assertEqual(candidates(rows)[0]["initial_scores"]["evidence_availability"], 0)

    def test_repeated_ids_and_same_day_versions(self):
        r = report(1, "2026-01-05")
        rows = [r, dict(r, date_status="filename_vs_meta", date_meta="2026-01-06", filepath="a.pdf"),
                report(2, "2026-03-05", "黄金看空"), report(3, "2026-03-05", "黄金看空")]
        result, stats, _ = finder.make_candidates(rows)
        self.assertEqual(stats["duplicate_rows_collapsed"], 1)
        self.assertEqual(len(result[0]["timepoints"]), 3)
        self.assertEqual(result[0]["evidence_metrics"]["timepoint_dates_count"], 2)
        self.assertEqual(result[0]["window_start"], "2026-01-05")

    def test_invalid_dates_status_and_unknown_broker(self):
        rows = [report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空", date_status="folder_far"),
                report(3, "2026-02-30", "黄金看空"), report(4, "2026-03-05", "黄金看空", broker="unknown")]
        self.assertEqual(candidates(rows), [])
        rows[1]["date_status"] = "filename_vs_meta"
        self.assertEqual(len(candidates(rows)), 1)

    def test_company_precedence_and_name_fallback(self):
        for code in ("6181.HK", ""):
            with self.subTest(code=code):
                result = candidates([report(1, "2026-01-05", "金价看涨", code=code, name="老铺黄金"),
                                     report(2, "2026-03-05", "金价看空", code=code, name="老铺黄金")])
                self.assertEqual(len(result), 1)
                self.assertEqual(result[0]["object"]["kind"], "company")

    def test_no_cross_broker_or_cross_code_merging(self):
        self.assertEqual(candidates([report(1, "2026-01-05", broker="甲"), report(2, "2026-03-05", "黄金看空", broker="乙")]), [])
        self.assertEqual(candidates([report(1, "2026-01-05", "乐观", code="A.US"), report(2, "2026-03-05", "悲观", code="B.US")]), [])
        result = candidates([report(1, "2026-01-05", "乐观", code="a.us", name="甲"), report(2, "2026-03-05", "悲观", code="A.US", name="乙")])
        self.assertEqual(len(result), 1)

    def test_object_scoping_a_shares_not_hk_tier(self):
        rows = [report(1, "2026-01-05", "A股维持超配，港股超配"),
                report(2, "2026-03-05", "A股维持超配，港股降至均配")]
        result = candidates(rows)
        self.assertEqual([(c["object"]["label"], c["grade_candidate"]) for c in result], [("港股/恒生", "A")])

    def test_gold_holiday_miners_and_options_not_house_view(self):
        for title in ("黄金周乐观", "黄金股评级上调", "Goldilocks optimistic", "Goldman Sachs optimistic", "黄金看涨期权需求增加"):
            with self.subTest(title=title):
                self.assertEqual(candidates([report(1, "2026-01-05", title), report(2, "2026-03-05", "黄金看空")]), [])

    def test_different_axes_and_mixed_title_not_reversal(self):
        self.assertEqual(candidates([report(1, "2026-01-05", "黄金结构性看涨，短期谨慎"),
                                     report(2, "2026-03-05", "黄金看涨")]), [])
        self.assertEqual(candidates([report(1, "2026-01-05", "黄金看涨"), report(2, "2026-03-05", "黄金风险上升")]), [])

    def test_required_vocabulary(self):
        for term in ("黄金", "金价", "原油", "油价", "A股", "港股", "恒生", "MSCI中国", "中国股票", "人民币", "美元", "日元", "中国房地产", "存储", "内存", "DRAM", "HBM", "智能手机", "AI资本开支", "半导体设备", "白酒", "茅台", "新能源车", "美联储", "美国通胀", "中国GDP"):
            with self.subTest(term=term):
                self.assertTrue(candidates([report(1, "2026-01-05", term + "乐观"), report(2, "2026-03-05", term + "悲观")]))
        for earlier, later in (("上修预测", "下修预测"), ("见顶", "触底"), ("已过峰值", "触底"), ("风险上升", "风险下降"), ("超配", "低配"), ("增持", "减持")):
            with self.subTest(earlier=earlier):
                self.assertTrue(candidates([report(1, "2026-01-05", "原油" + earlier), report(2, "2026-03-05", "原油" + later)]))

    def test_deterministic_reordering(self):
        rows = [report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空"), report(3, "2026-05-05")]
        self.assertEqual(candidates(rows), candidates(list(reversed(rows))))

    def test_sqlite_end_to_end_read_only_and_retained_fixtures(self):
        path, out = self.fixture([report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空")])
        before = finder.fingerprint(path)
        real_connect = sqlite3.connect
        traces, uris = [], []
        def read_only_connect(database, **kwargs):
            uris.append(database)
            conn = real_connect(database, **kwargs)
            conn.set_trace_callback(traces.append)
            conn.set_authorizer(lambda action, *args: sqlite3.SQLITE_DENY if action in {
                sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE, sqlite3.SQLITE_DELETE,
                sqlite3.SQLITE_CREATE_TABLE, sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DROP_TABLE,
            } else sqlite3.SQLITE_OK)
            return conn
        with patch.object(finder.sqlite3, "connect", side_effect=read_only_connect):
            summary = finder.build(path, out)
        self.assertEqual(before, finder.fingerprint(path))
        self.assertTrue(all("?mode=ro&immutable=1" in uri for uri in uris))
        self.assertIn("PRAGMA query_only=ON", traces)
        self.assertEqual(summary["candidate_count"], 1)
        self.assertEqual({p.name for p in path.parent.iterdir()}, {"catalog.sqlite", "out"})
        self.assertEqual({p.name for p in out.iterdir()}, {"flips.jsonl", "report.md"})
        output = (out / "flips.jsonl").read_bytes()
        finder.build(path, out)
        self.assertEqual(output, (out / "flips.jsonl").read_bytes())
        self.assertTrue(path.exists())

    def test_cli_and_path_guards(self):
        path, out = self.fixture([report(1, "2026-01-05"), report(2, "2026-03-05", "黄金看空")])
        result = subprocess.run([sys.executable, "-B", str(Path(finder.__file__)), "--catalog", str(path), "--out", str(out)],
                                capture_output=True, text=True, check=False)
        (path.parent / "cli.stdout.json").write_text(result.stdout, encoding="utf-8")
        (path.parent / "cli.stderr.txt").write_text(result.stderr, encoding="utf-8")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["candidate_count"], 1)
        with self.assertRaises(ValueError):
            finder.validate_paths(finder.ROOT / "content/private/library/events_v1/events.sqlite", out)
        with self.assertRaises(ValueError):
            finder.validate_paths(path, finder.ROOT / "docs")
        escaped = path.parent / "escape"
        escaped.symlink_to(finder.ROOT / "docs", target_is_directory=True)
        with self.assertRaises(ValueError):
            finder.validate_paths(path, escaped)

    def test_active_wal_rejected_without_output(self):
        path, out = self.fixture([])
        Path(str(path) + "-wal").write_bytes(b"synthetic active sidecar")
        with self.assertRaisesRegex(ValueError, "sidecar"):
            finder.build(path, out)
        self.assertFalse(out.exists())

    def test_catalog_change_rejected_before_outputs(self):
        path, out = self.fixture([])
        before = finder.fingerprint(path)
        changed = {**before, "sha256": "changed"}
        with patch.object(finder, "fingerprint", side_effect=[before, changed]):
            with self.assertRaisesRegex(ValueError, "changed"):
                finder.build(path, out)
        self.assertFalse(out.exists())

    def test_empty_catalog_still_produces_report(self):
        path, out = self.fixture([])
        summary = finder.build(path, out)
        self.assertEqual(summary["candidate_count"], 0)
        self.assertEqual((out / "flips.jsonl").read_text(), "")
        self.assertIn("候选 **0**", (out / "report.md").read_text())


if __name__ == "__main__":
    unittest.main(verbosity=2)
