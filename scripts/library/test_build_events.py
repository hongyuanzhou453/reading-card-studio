#!/usr/bin/env python3
"""Synthetic catalog regression tests; retain every temporary directory."""

from contextlib import closing
from datetime import date
import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

import build_events as builder
import find_reports as finder


def report(number, day, topic="季度业绩回顾", code="TEST.US", name="示例公司", broker="摩根士丹利", status="agree", **extra):
    return dict(report_id=f"{number:016x}", date_meta=day, date_status=status,
                topic=topic, stock_code=code, company_name=name, broker=broker,
                pages=12, text_layer="en", first_page_en_words=400,
                filepath=f"fixture/{number}.pdf", **extra)


def build(rows, kind="earnings"):
    events, _ = builder.build_events(rows)
    return [e for e in events if e["kind"] == kind]


class EventTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        builder.RUN_ROOT.mkdir(parents=True, exist_ok=True)
        cls.kept = Path(tempfile.mkdtemp(prefix="tests_", dir=builder.RUN_ROOT))
        print(f"retained_test_directory={cls.kept}", flush=True)

    def test_earnings_inclusive_span_no_chaining(self):
        rows = [report(i, f"2026-01-{d:02}") for i, d in enumerate((1, 11, 12, 21, 22), 1)]
        events = build(rows)
        self.assertEqual([[r["date"] for r in e["reports"]] for e in events],
                         [["2026-01-01", "2026-01-11"], ["2026-01-12", "2026-01-21", "2026-01-22"]])
        self.assertEqual(events[0]["event_date_inferred"], "2025-12-31")
        self.assertEqual(events[0]["event_date_status"], "inferred")

    def test_macro_five_day_inclusive_span_no_chaining(self):
        rows = [report(i, f"2026-02-{d:02}", "美国 CPI 回顾", code="", name="") for i, d in enumerate((1, 6, 7), 1)]
        events = build(rows, "macro")
        self.assertEqual([e["reports_count"] for e in events], [2, 1])
        self.assertEqual(events[0]["subject"], "美国 CPI")
        self.assertEqual(events[0]["event_date_inferred"], "2026-01-31")

    def test_previews_never_enter_earnings(self):
        rows = [report(1, "2026-03-01", "1Q earnings preview"), report(2, "2026-03-02", "一季度业绩前瞻"),
                report(3, "2026-03-03", "一季度业绩回顾")]
        self.assertEqual([r["report_id"] for e in build(rows) for r in e["reports"]], [f"{3:016x}"])
        previews = build(rows, "preview")
        self.assertEqual(previews[0]["reports_count"], 2)
        self.assertIsNone(previews[0]["event_date_inferred"])
        self.assertEqual(previews[0]["event_date_status"], "not_inferred_preview")

    def test_macro_clause_preview_does_not_hide_cpi_review(self):
        row = report(1, "2026-09-14", "美国核心CPI超预期：美联储、日本央行和英国央行本周会议", code="", name="")
        events, _ = builder.build_events([row])
        cpi = next(e for e in events if e["macro_topic"] == "CPI")
        self.assertEqual(cpi["kind"], "macro")
        self.assertEqual(cpi["region"], "美国")
        boj = next(e for e in events if e["macro_topic"] == "日央行")
        self.assertEqual(boj["kind"], "preview")
        self.assertEqual(boj["region"], "日本")

    def test_macro_preview_repeated_theme_not_both_kinds(self):
        events, _ = builder.build_events([report(1, "2026-01-01", "美国CPI前瞻；美国CPI分析", code="", name="")])
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["kind"], "preview")

    def test_macro_preview_heading_governs_following_topics(self):
        row = report(1, "2026-01-01", "本周数据前瞻：美国CPI、PCE", code="", name="")
        events, _ = builder.build_events([row])
        self.assertEqual({e["macro_topic"] for e in events}, {"CPI", "PCE"})
        self.assertEqual({e["kind"] for e in events}, {"preview"})

    def test_country_groups_and_unspecified_region_stay_separate(self):
        rows = [report(i, "2026-04-01", topic, code="", name="") for i, topic in enumerate(("美国CPI分析", "中国CPI分析", "日本CPI分析", "CPI分析"), 1)]
        self.assertEqual({e["region"] for e in build(rows, "macro")}, {"美国", "中国", "日本", "未指明地区"})

    def test_macro_minutes_and_decisions_are_distinct(self):
        row = report(1, "2026-04-02", "美联储FOMC会议纪要解读", code="", name="")
        events = build([row], "macro")
        self.assertEqual([e["macro_topic"] for e in events], ["央行会议纪要"])
        self.assertEqual(build([report(2, "2026-04-02", "行业专家会议纪要", code="", name="")], "macro"), [])

    def test_date_status_filter_and_meta_date_policy(self):
        rows = [report(1, "2026-05-01", status="filename_vs_meta", date_filename="2026-05-09"),
                report(2, "2026-05-02", status="folder_far"), report(3, "bad", status="unparsable"),
                report(4, "2026-02-30"), report(5, "0001-01-01")]
        events = build(rows)
        self.assertEqual(events[0]["reports_count"], 1)
        self.assertEqual(events[0]["reports"][0]["date"], "2026-05-01")
        self.assertEqual(events[0]["event_date_inferred"], "2026-04-30")

    def test_company_fallback_and_distinct_codes(self):
        rows = [report(1, "2026-05-01", code=""), report(2, "2026-05-02", code=""),
                report(3, "2026-05-01", code="OTHER.US"), report(4, "2026-05-01", code="", name="")]
        self.assertEqual(sorted(e["reports_count"] for e in build(rows)), [1, 2])

    def test_ticker_case_and_name_variants_share_one_group(self):
        events = build([report(1, "2026-05-01", code="test.us", name="甲"), report(2, "2026-05-02", code="TEST.US", name="乙")])
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["company_name"], "乙 / 甲")

    def test_keyword_vocabulary(self):
        for word in ("业绩", "财报", "季度", "季报", "年报", "earnings", "RESULTS", "1Q26", "Q4", "F1Q", "FQ3", "FQ", "H1", "H2"):
            with self.subTest(word=word):
                self.assertEqual(len(build([report(1, "2026-06-01", word)])), 1)
        self.assertEqual(build([report(1, "2026-06-01", "SHIFT Q40")]), [])

    def test_backfill_is_generic_limited_and_not_a_seed(self):
        rows = [report(1, "2026-06-03"), report(2, "2026-06-02", "增长动能持续"),
                report(3, "2026-06-03", "好故事需要休息"), report(4, "2026-06-01", "增长动能持续"),
                report(5, "2026-06-04", "科技大会核心要点"), report(6, "2026-06-04", "业绩前瞻")]
        events = build(rows)
        self.assertEqual({r["report_id"] for r in events[0]["reports"]}, {f"{i:016x}" for i in (1, 2, 3)})
        self.assertEqual(events[0]["event_date_inferred"], "2026-06-01")
        self.assertEqual(events[0]["seed_window_start"], "2026-06-03")
        self.assertEqual(events[0]["confidence"], "low")
        self.assertEqual(build([report(9, "2026-06-03", "好故事需要休息")]), [])

    def test_backfill_assigned_once_and_does_not_extend_span(self):
        rows = [report(1, "2026-06-01"), report(2, "2026-06-11"), report(3, "2026-06-12"),
                report(4, "2026-06-12", "增长持续"), report(5, "2026-05-31", "增长持续")]
        events = build(rows)
        memberships = [(e["event_id"], r["report_id"]) for e in events for r in e["reports"]]
        self.assertEqual(sum(rid == f"{4:016x}" for _, rid in memberships), 1)
        self.assertEqual(sum(rid == f"{5:016x}" for _, rid in memberships), 0)
        for e in events:
            self.assertLessEqual((date.fromisoformat(e["window_end"]) - date.fromisoformat(e["window_start"])).days, 10)

    def test_duplicates_and_broker_count(self):
        row = report(1, "2026-07-01")
        duplicate = dict(row, filepath="copy.pdf", date_status="folder_far")
        rows = [row, duplicate, report(2, "2026-07-02"), report(3, "2026-07-02", broker="德银")]
        events, stats = builder.build_events(rows)
        self.assertEqual(stats["duplicate_rows_collapsed"], 1)
        self.assertEqual(events[0]["reports_count"], 3)
        self.assertEqual(events[0]["brokers_count"], 2)
        self.assertEqual(events[0]["confidence"], "medium")

    def test_confidence_uses_seeds_and_date_agreement(self):
        rows = [report(i, "2026-07-01", broker=b) for i, b in enumerate(("摩根士丹利", "高盛", "德银"), 1)]
        self.assertEqual(build(rows)[0]["confidence"], "high")
        self.assertEqual(build(rows + [report(4, "2026-07-01", "持续增长")])[0]["confidence"], "medium")
        rows[0]["date_status"] = "filename_vs_meta"
        self.assertEqual(build(rows)[0]["confidence"], "medium")

    def test_preferred_list_exact_and_negative(self):
        events = build([report(1, "2026-07-01", broker="晨星"), report(2, "2026-07-01", broker="高盛")])
        flags = {r["broker"]: r["d014_preferred_institution"] for r in events[0]["reports"]}
        self.assertEqual(flags, {"晨星": True, "高盛": False})

    def test_order_independence_and_stable_ids(self):
        rows = [report(1, "2026-08-03"), report(2, "2026-08-02", "强劲增长"), report(3, "2026-08-04", "earnings preview")]
        self.assertEqual(builder.build_events(rows), builder.build_events(list(reversed(rows))))

    def make_database(self, label="fixture"):
        folder = self.kept / label
        folder.mkdir(exist_ok=True)
        rows = [report(1, "2026-09-02", broker="高盛"), report(2, "2026-09-03", broker="摩根士丹利"),
                report(3, "2026-09-04", "results preview"),
                report(4, "2026-09-14", "美国CPI回顾", code="", name="", broker="德银")]
        events, _ = builder.build_events(rows)
        path = folder / "events.sqlite"
        builder.write_sqlite(events, path)
        return rows, events, path

    def test_sqlite_exact_round_trip_and_two_tables(self):
        _, events, path = self.make_database("round_trip")
        self.assertEqual(builder.read_events_sqlite(path), sorted(events, key=lambda e: e["event_id"]))
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
            self.assertEqual({r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}, {"events", "event_reports"})
            self.assertEqual(conn.execute("PRAGMA integrity_check").fetchone()[0], "ok")

    def test_identical_database_rerun_readonly_and_changed_refused(self):
        _, events, path = self.make_database("rerun")
        raw, stat = path.read_bytes(), path.stat()
        builder.write_sqlite(events, path)
        self.assertEqual(path.read_bytes(), raw)
        self.assertEqual(path.stat().st_mtime_ns, stat.st_mtime_ns)
        with self.assertRaisesRegex(ValueError, "fresh --out"):
            builder.write_sqlite([], path)
        self.assertEqual(path.read_bytes(), raw)

    def test_query_company_month_preferred_days_and_event(self):
        _, events, path = self.make_database("query")
        cli = finder.parser()
        def query(*args):
            return finder.query(cli.parse_args(["--db", str(path), *args]))
        result = query("--company", "test", "--kind", "earnings", "--month", "2026-09")
        self.assertEqual(result["events_count"], 1)
        self.assertEqual(result["events"][0]["returned_reports_count"], 2)
        preferred = query("--company", "TEST.US", "--preferred-only", "--kind", "earnings")
        self.assertEqual([r["broker"] for e in preferred["events"] for r in e["reports"]], ["摩根士丹利"])
        event = result["events"][0]
        self.assertEqual(query("--event", event["event_id"], "--days", "0")["events_count"], 0)
        self.assertEqual(query("--event", event["event_id"], "--days", "1")["events"][0]["returned_reports_count"], 1)
        self.assertEqual(query("--event", event["event_id"], "--days", "2")["events"][0]["returned_reports_count"], 2)
        self.assertEqual(query("--company", "示例", "--kind", "earnings")["events_count"], 1)
        self.assertEqual(query("--company", "%")["events_count"], 0)
        self.assertEqual(query("--macro", "美国 CPI")["events_count"], 1)
        self.assertEqual(query("--company", "TEST", "--month", "2026-08")["events_count"], 0)
        self.assertEqual(query("--company", "TEST", "--kind", "preview")["events"][0]["event_date_inferred"], None)
        with self.assertRaisesRegex(ValueError, "previews"):
            query("--company", "TEST", "--kind", "preview", "--days", "2")

    def test_cli_json_table_and_errors(self):
        _, _, path = self.make_database("cli")
        command = [sys.executable, "-B", str(Path(finder.__file__)), "--db", str(path)]
        raw, stat = path.read_bytes(), path.stat()
        for args in (["--company", "TEST", "--kind", "earnings", "--json"], ["--macro", "CPI"]):
            result = subprocess.run(command + args, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            if "--json" in args:
                self.assertEqual(json.loads(result.stdout)["events_count"], 1)
            else:
                self.assertIn("文字层/首页英文词数", result.stdout)
                self.assertIn("德银", result.stdout)
        for args in (["--company", "TEST", "--month", "2026-13"], ["--event", "missing", "--days", "-1"], ["--macro", "CPI", "--company", "TEST"]):
            result = subprocess.run(command + args, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
        self.assertEqual(path.read_bytes(), raw)
        self.assertEqual(path.stat().st_mtime_ns, stat.st_mtime_ns)
        self.assertEqual({p.name for p in path.parent.iterdir()}, {"events.sqlite"})

    def test_end_to_end_build_preserves_catalog_and_reruns(self):
        folder = self.kept / "full_build"
        folder.mkdir()
        catalog = folder / "catalog.jsonl"
        catalog.write_text(json.dumps(report(1, "2026-09-01"), ensure_ascii=False) + "\n", encoding="utf-8")
        original, stat = catalog.read_bytes(), catalog.stat()
        out = folder / "out"
        summary = builder.build(catalog, out)
        self.assertEqual(summary["events"], 1)
        self.assertEqual(summary["catalog_sha256"], hashlib.sha256(original).hexdigest())
        self.assertEqual({p.name for p in out.iterdir()}, {"events.jsonl", "events.sqlite", "report.md"})
        builder.build(catalog, out)
        self.assertEqual(catalog.read_bytes(), original)
        self.assertEqual(catalog.stat().st_mtime_ns, stat.st_mtime_ns)

    def test_path_guards_prevent_source_library_access(self):
        with self.assertRaisesRegex(ValueError, "--out"):
            builder.build(builder.DEFAULT_CATALOG, "/Volumes/NAMEZY/no-write")
        with self.assertRaisesRegex(ValueError, "--catalog"):
            builder.build(Path("/Volumes/NAMEZY/no-read.jsonl"), self.kept / "unused")
        args = finder.parser().parse_args(["--event", "test", "--db", "/Volumes/NAMEZY/rag_data/reports.db"])
        with self.assertRaisesRegex(ValueError, "--db"):
            finder.query(args)


if __name__ == "__main__":
    unittest.main(verbosity=2)
