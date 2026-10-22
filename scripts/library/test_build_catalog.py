#!/usr/bin/env python3
"""E-027 focused tests. All synthetic fixtures are retained under RUN_ROOT.

No real report body is used; mkdtemp is deliberate (no cleanup/deletion).
Run: PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_build_catalog.py
"""
import sys

sys.dont_write_bytecode = True

from contextlib import redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import build_catalog as catalog

os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
catalog.RUN_ROOT.mkdir(parents=True, exist_ok=True)
FIXTURES = Path(tempfile.mkdtemp(prefix="synthetic-tests-", dir=catalog.RUN_ROOT))


def synthetic_pdf(pages=1, text="Fixture Alpha Token"):
    """Small valid PDF, handwritten using only bytes and standard library."""
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b""]
    kids = []
    for i in range(pages):
        page_id = len(objects) + 1
        kids.append(f"{page_id} 0 R")
        font_id = 3 + 2 * pages
        objects.append((f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                        f"/Resources << /Font << /F1 {font_id} 0 R >> >> "
                        f"/Contents {page_id + 1} 0 R >>").encode())
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode("ascii")
        objects.append(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n"
                       + stream + b"\nendstream")
    objects[1] = f"<< /Type /Pages /Count {pages} /Kids [{' '.join(kids)}] >>".encode()
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    output = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(output)
    output.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend((f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
                   f"startxref\n{xref}\n%%EOF\n").encode())
    return bytes(output)


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.work = Path(tempfile.mkdtemp(prefix=self._testMethodName + "-", dir=FIXTURES))
        self.root, self.output = self.work / "source", self.work / "result"
        for year in catalog.YEARS:
            (self.root / year).mkdir(parents=True)
        (self.root / "output").mkdir()
        self.relative = "2026年/6月/6.1/Broker-Fixture-260601.pdf"
        self.path = self.root / self.relative
        self.path.parent.mkdir(parents=True)
        self.path.write_bytes(synthetic_pdf(2))
        self.rows = [self.meta(self.relative)]
        self.write_meta()

    def meta(self, relative):
        return {"filepath": str(self.root / relative), "filename": Path(relative).name,
                "broker": "Fixture Broker", "broker_raw": "Fixture", "date": "2026-06-01",
                "topic": "Synthetic topic", "company_name": "Fixture Co", "stock_code": "TEST",
                "industry_l1": "Fixture", "industry_l2": "", "is_industry_report": False,
                "rating": "Fixture rating", "rating_action": "Fixture action"}

    def write_meta(self):
        (self.root / "output/2026_report_meta.jsonl").write_text(
            "".join(catalog.json_line(r) + "\n" for r in self.rows), encoding="utf-8")

    def build(self, limit=None):
        args = catalog.parser().parse_args(["--library-root", str(self.root), "--output",
            str(self.output), "--workers", "2", *(["--limit", str(limit)] if limit else [])])
        with redirect_stdout(io.StringIO()):
            return catalog.build(args)

    def records(self):
        return [json.loads(line) for line in (self.output / "catalog.jsonl").read_text().splitlines()]

    def test_filename_dates(self):
        cases = {
            "Broker-topic-260601.pdf": "2026-06-01",
            "Broker-topic-260601-a0b12fE9.pdf": "2026-06-01",
            "Broker-topic-20250827【17页】.pdf": "2025-08-27",
            "20250901-Broker-Topic.pdf": "2025-09-01",
            "2025-10-01-Broker-Topic.pdf": "2025-10-01",
            "2025-02-30-Broker-Topic.pdf": None,
            "Broker-240229.pdf": "2024-02-29",
            "Broker-260230.pdf": None,
            "Broker-260601-nothex.pdf": None,
            "Broker-123456260601.pdf": None,
            "Broker-260601-extra.pdf": None,
            "Broker-undated.pdf": None,
        }
        for name, expected in cases.items():
            with self.subTest(name=name):
                self.assertEqual(catalog.filename_date(name), expected)

    def test_folder_dates_and_conflicts(self):
        cases = {
            "2026年/6月/6.1/x.pdf": "2026-06-01",
            "2025年/2025年12月/2025-12-05-2025年12月05日-实时更新/x.pdf": "2025-12-05",
            "2025年/2025年10月/2025-10-01 New/x.pdf": "2025-10-01",
            "2025年/2025年9月/外资研报 - 2025-09-08/x.pdf": "2025-09-08",
            "2025年/2025年9月/2025-09-08_to_2025-09-09/x.pdf": None,
            "2026年/6月/7.1/x.pdf": None,
            "2026年/2025年6月/6.1/x.pdf": None,
            "2026年/6月/2025-06-01/x.pdf": None,
            "2026年/2月/2.30/x.pdf": None,
            "2026年/6月/unknown/x.pdf": None,
        }
        for path, expected in cases.items():
            with self.subTest(path=path):
                self.assertEqual(catalog.folder_date(path), expected)

    def test_date_status_priority_and_boundary(self):
        self.assertEqual(catalog.date_status("2026-06-01", "2026-06-01", "2026-06-08"), "agree")
        self.assertEqual(catalog.date_status("2026-06-01", "2026-06-01", "2026-06-09"), "folder_far")
        self.assertEqual(catalog.date_status("2026-06-01", "2026-06-01", "2026-05-24"), "folder_far")
        self.assertEqual(catalog.date_status("2027-07-30", "2026-07-30", "2026-08-30"), "filename_vs_meta")
        self.assertEqual(catalog.date_status("bad", "2026-06-01", "2026-06-01"), "unparsable")
        self.assertEqual(catalog.date_status("2027-07-30", "2026-07-30", None), "unparsable")

    def test_first_page_counts(self):
        self.assertEqual(catalog.first_page_counts("Two words can't fail-test"), (4, "en"))
        self.assertEqual(catalog.first_page_counts("中文测试 ABC"), (1, "zh"))
        self.assertEqual(catalog.first_page_counts("123\n\f"), (0, "none"))

    def test_real_tools_on_synthetic_pdf(self):
        data, errors = catalog.pdf_measurements(self.path)
        self.assertEqual(errors, [])
        self.assertEqual(data["pages"], 2)
        self.assertEqual(data["first_page_en_words"], 3)
        self.assertEqual(data["text_layer"], "en")
        self.assertEqual(data["sha256"], hashlib.sha256(self.path.read_bytes()).hexdigest())

    def test_inventory_differences_appledouble_and_duplicate_meta(self):
        missing = "2026年/6月/6.1/Missing-260601.pdf"
        self.rows.extend([self.rows[0].copy(), self.meta(missing), {"filepath": "/invalid/outside.pdf"}])
        self.write_meta()
        extra = self.path.with_name("Extra-260601.pdf")
        extra.write_bytes(synthetic_pdf())
        self.path.with_name("._Excluded.pdf").write_bytes(b"not a pdf")
        (self.root / "output/._2026_report_meta.jsonl").write_bytes(b"not JSON")
        meta, actual, diff = catalog.read_inventory(self.root)
        self.assertEqual(len(actual), 2)
        self.assertEqual(diff["metadata_only"], [missing])
        self.assertEqual(diff["filesystem_only"], [extra.relative_to(self.root).as_posix()])
        self.assertEqual(len(diff["duplicate_metadata_paths"]), 1)
        self.assertEqual(len(diff["invalid_metadata_rows"]), 1)
        self.assertEqual(len(meta), 2)

    def test_dry_run_creates_no_output(self):
        args = catalog.parser().parse_args(["--library-root", str(self.root), "--output",
                                           str(self.output), "--dry-run"])
        with redirect_stdout(io.StringIO()):
            diff = catalog.build(args)
        self.assertEqual(diff["actual_pdfs"], 1)
        self.assertFalse(self.output.exists())

    def test_resume_reuses_pdf_and_refreshes_metadata(self):
        with patch.object(catalog, "pdf_measurements", wraps=catalog.pdf_measurements) as probe:
            first = self.build()
            self.rows[0]["broker"] = "Updated broker"
            self.write_meta()
            second = self.build()
        self.assertEqual(probe.call_count, 1)
        self.assertEqual((first["measured"], second["reused"]), (1, 1))
        self.assertEqual(second["ignored_cache_lines"], 0)
        row = self.records()[0]
        self.assertEqual(row["broker"], "Updated broker")
        self.assertEqual(row["rating_raw"], "Fixture rating")
        self.assertIs(row["is_industry_report"], False)
        self.assertEqual(second["missing"]["is_industry_report"], 0)

    def test_resume_invalidated_by_bytes(self):
        self.build()
        stat = self.path.stat()
        self.path.write_bytes(synthetic_pdf(3))
        os.utime(self.path, ns=(stat.st_atime_ns, stat.st_mtime_ns))
        result = self.build()
        self.assertEqual((result["measured"], self.records()[0]["pages"]), (1, 3))

    def test_resume_invalidated_by_mtime(self):
        self.build()
        stat = self.path.stat()
        os.utime(self.path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1000000000))
        self.assertEqual(self.build()["measured"], 1)

    def test_interrupted_checkpoint_preserves_valid_rows(self):
        self.build()
        with (self.output / "checkpoint.jsonl").open("a") as stream:
            stream.write('{"partial":')
        result = self.build()
        self.assertEqual(result["reused"], 1)
        self.assertEqual(result["ignored_cache_lines"], 1)

    def test_limit_resume_duplicates_and_name_conflicts(self):
        same = self.root / "2025年/2025年6月/2025-06-01/Copy-250601.pdf"
        same.parent.mkdir(parents=True)
        same.write_bytes(self.path.read_bytes())
        conflict = self.root / "2026年/6月/6.2" / self.path.name
        conflict.parent.mkdir(parents=True)
        conflict.write_bytes(synthetic_pdf(3))
        self.rows.extend([self.meta(same.relative_to(self.root).as_posix()),
                          self.meta(conflict.relative_to(self.root).as_posix())])
        self.write_meta()
        limited = self.build(limit=1)
        full = self.build()
        self.assertEqual((limited["records"], limited["unprocessed"]), (1, 2))
        self.assertEqual((full["records"], full["reused"], full["measured"]), (3, 1, 2))
        self.assertEqual(full["duplicate_groups"], 1)
        self.assertEqual(full["name_conflict_groups"], 1)
        rows = self.records()
        duplicated = [r for r in rows if r["dup_group"]]
        self.assertEqual(len(duplicated), 2)
        self.assertEqual(duplicated[0]["report_id"], duplicated[1]["report_id"])
        self.assertEqual(len(duplicated[0]["dup_group"]), 2)
        self.assertEqual(sum(bool(r["name_conflict"]) for r in rows), 2)

    def test_sqlite_matches_jsonl_and_has_indexes_no_body(self):
        self.build()
        records = self.records()
        with sqlite3.connect(f"file:{self.output / 'catalog.sqlite'}?mode=ro", uri=True) as db:
            db.row_factory = sqlite3.Row
            self.assertEqual(db.execute("PRAGMA quick_check").fetchone()[0], "ok")
            saved = dict(db.execute("SELECT * FROM catalog").fetchone())
            for key in catalog.JSON_FIELDS:
                saved[key] = json.loads(saved[key])
            saved["is_industry_report"] = bool(saved["is_industry_report"])
            self.assertEqual(saved, records[0])
            indexes = {row[1] for row in db.execute("PRAGMA index_list(catalog)")}
            self.assertTrue({"idx_catalog_" + key for key in
                ("broker", "date_meta", "company_name", "stock_code")} <= indexes)
            self.assertEqual(db.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0], 1)
        for file in self.output.iterdir():
            self.assertNotIn(b"Fixture Alpha Token", file.read_bytes())
        self.assertFalse((self.output / "catalog.sqlite-journal").exists())
        self.assertFalse((self.output / "catalog.sqlite-wal").exists())

    def test_bad_pdf_error_and_retry(self):
        self.path.write_bytes(b"synthetic invalid PDF")
        result = self.build()
        self.assertEqual(result["error_records"], 1)
        self.assertEqual(self.records()[0]["text_layer"], "error")
        self.assertIsNone(self.records()[0]["pages"])
        self.assertEqual(self.build()["measured"], 1)

    def test_timeout_does_not_store_tool_output(self):
        with patch.object(catalog.subprocess, "run", side_effect=[
            subprocess.CompletedProcess([], 0, b"Pages: 2\n"),
            subprocess.TimeoutExpired([], 1, output=b"DO NOT STORE THIS")]):
            data, errors = catalog.pdf_measurements(self.path)
        self.assertEqual(data["text_layer"], "error")
        self.assertEqual(errors, ["pdftotext_timeout"])
        self.assertNotIn("DO NOT STORE", catalog.json_line(data))

    def test_source_changed_during_read_is_not_cached_as_success(self):
        original = catalog.pdf_measurements

        def changing(path, timeout):
            data, errors = original(path, timeout)
            with path.open("ab") as stream:
                stream.write(b"\n% synthetic change\n")
            return data, errors

        with patch.object(catalog, "pdf_measurements", side_effect=changing):
            item, hit = catalog.measure_one(self.root, self.relative, None, 60)
        self.assertFalse(hit)
        self.assertIn("source_changed_during_read", item["errors"])
        self.assertIsNone(item["data"]["sha256"])

    def test_output_guard_and_metadata_path_guard(self):
        with self.assertRaises(ValueError):
            catalog.allowed_output(self.root / "new", self.root)
        with self.assertRaises(ValueError):
            catalog.allowed_output(Path("/Volumes/NAMEZY/forbidden"), self.root)
        for path in ("rag_data/reports.db", "../outside.pdf", "2026年/._x.pdf"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                catalog.normalized_path(path, self.root)

    def test_short_id_collision_stops(self):
        rows = [{"report_id": "f" * 16, "sha256": "f" * 16 + tail * 48,
                 "filename": tail + ".pdf", "filepath": tail + ".pdf"} for tail in ("a", "b")]
        with self.assertRaisesRegex(ValueError, "prefix_collision"):
            catalog.mark_duplicates(rows)


if __name__ == "__main__":
    print(f"Retained synthetic fixture directory: {FIXTURES}", flush=True)
    unittest.main(verbosity=2)
