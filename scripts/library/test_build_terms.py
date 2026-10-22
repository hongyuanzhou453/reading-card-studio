#!/usr/bin/env python3
"""E-028: invented English only; retained fixtures, no cleanup/dependencies."""
from __future__ import annotations

import sys
sys.dont_write_bytecode = True

import contextlib
import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
import build_terms as terms

# Every rule has its own positive and near-miss negative, independent of PDFs.
CASES = {
    "NR01": ("Not for redistribution.", "This report is for distribution to our clients."),
    "NR02": ("This report may not be reprinted or redistributed.",
             "The securities described in this report may not be sold in Atlantis."),
    "NR03": ("This report may be reproduced only with permission, never without our written consent.",
             "You may use this report in an AI system without our written consent."),
    "NR04": ("No part of this report may be copied in any format.",
             "This report may be copied for your records."),
    "AI01": ("You must not use this report to train a machine learning model.",
             "This report says AI demand may not accelerate this year."),
    "AI02": ("You may use this research in an artificial intelligence system only after approval, never without our written consent.",
             "AI tools may have been used in the preparation of this research."),
    "AP01": ("This report must not be copied through automated processing or scraping.",
             "This report discusses growing demand for automated processing."),
    "AP02": ("You may not extract this research by data mining without prior written permission.",
             "This report uses data mining for its economic forecasts."),
    "PU01": ("This report is for the use of our named client only.",
             "For the use of examples, consult the report appendix."),
    "PU02": ("This report is addressed to the intended recipient.",
             "We discuss potential recipients of the new software."),
    "PU03": ("This report is for your personal use only.",
             "This report discusses the personal use of computers."),
}


def make_pdf(path, pages):
    """Tiny uncompressed, self-authored PDF fixture. No report source text."""
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    page_ids = []
    for text in pages:
        page_id = len(objects) + 1
        page_ids.append(page_id)
        stream_id = page_id + 1
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1000 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {stream_id} 0 R >>".encode())
        safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 10 Tf 40 740 Td ({safe}) Tj ET".encode("ascii")
        objects.append(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(str(i) + ' 0 R' for i in page_ids)}] /Count {len(page_ids)} >>".encode()
    data = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(f"{index} 0 obj\n".encode() + obj + b"\nendobj\n")
    start = len(data)
    data.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        data.extend(f"{offset:010d} 00000 n \n".encode())
    data.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode())
    path.write_bytes(data)


class RuleTests(unittest.TestCase):
    def test_all_rules_have_positive_and_negative_cases(self):
        self.assertEqual(set(CASES), {key for key, _, _ in terms.RULES})
        for key, flag, patterns in terms.COMPILED_RULES:
            positive, negative = CASES[key]
            with self.subTest(rule=key, kind="positive"):
                self.assertIn(key, terms.match_page(positive)[flag])
            with self.subTest(rule=key, kind="negative"):
                self.assertNotIn(key, terms.match_page(negative)[flag])

    def test_financial_and_own_use_near_misses(self):
        for sent in ("This report discusses AI demand and semiconductor capacity.",
                     "This report says AI demand may not accelerate this year.",
                     "Artificial intelligence tools may have been used in the preparation of this report.",
                     "This report uses machine learning to study consumer demand.",
                     "This report discusses data mining software revenue.",
                     "This report describes securities that may not be sold in Atlantis.",
                     "The use of this report in an AI system is not prohibited."):
            with self.subTest(sentence=sent):
                self.assertFalse(any(terms.match_page(sent).values()))

    def test_sentence_boundaries_and_abbreviations(self):
        # A separate confidentiality sentence must not turn an AI demand sentence
        # into an AI restriction. Broker initials must not break a real clause.
        hits = terms.match_page("AI demand is rising in this report. This report may not be copied.")
        self.assertFalse(hits["ai_restriction"])
        self.assertTrue(hits["no_redistribution"])
        self.assertTrue(terms.match_page("J.P. Example research may not be uploaded to an AI system.")["ai_restriction"])
        self.assertTrue(terms.match_page("This report may not be used for artificial intel-\nligence.")["ai_restriction"])
        self.assertFalse(terms.match_page("The AI industry grows by 2.5 percent. This report may not be reproduced.")["ai_restriction"])

    def test_ai_and_automated_variants(self):
        for name in ("AI", "artificial intelligence", "machine learning", "large language model", "text and data mining"):
            with self.subTest(term=name):
                self.assertTrue(terms.match_page(f"You may not use this report in {name} systems.")["ai_restriction"])
        for name in ("automated processing", "scraping", "data mining"):
            self.assertTrue(terms.match_page(f"This research must not be copied by {name}.")["automated_processing"])

    def test_pages(self):
        self.assertEqual(terms.selected_pages(1), [1])
        self.assertEqual(terms.selected_pages(2), [1, 2])
        self.assertEqual(terms.selected_pages(3), [1, 2, 3])
        self.assertEqual(terms.selected_pages(8), [1, 7, 8])
        self.assertEqual(terms.page_ranges([1, 7, 8]), [[1, 1], [7, 8]])
        for value in (None, 0, -1, True):
            with self.assertRaises(ValueError):
                terms.selected_pages(value)


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        terms.RUN_ROOT.mkdir(parents=True, exist_ok=True)
        cls.fixture = Path(tempfile.mkdtemp(prefix="test_terms_", dir=terms.RUN_ROOT))
        cls.root = cls.fixture / "source"
        cls.raw = cls.root / "2025年"
        cls.raw.mkdir(parents=True)
        print("Retained E-028 test directory:", cls.fixture, flush=True)
        cls.rows = []
        import hashlib
        for name, texts, layer in (
            ("a.pdf", ["AI demand is rising.", "This report may not be copied.",
                       "Ordinary research discussion.", "Ordinary research conclusion."], "en"),
            ("b.pdf", ["For your personal use only.", "This report may not be uploaded to an AI system.",
                       "This report must not be copied by automated processing."], "en"),
            ("c.pdf", ["For your personal use only.", "This report may not be uploaded to an AI system.",
                       "This report must not be copied by automated processing."], "en"),
            ("d.pdf", ["No readable English classification."], "zh")):
            path = cls.raw / name
            make_pdf(path, texts)
            stat = path.stat()
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            cls.rows.append({"filepath": "2025年/" + name, "report_id": digest[:16], "sha256": digest,
                "bytes": stat.st_size, "mtime": stat.st_mtime_ns, "pages": len(texts), "text_layer": layer,
                "broker": "Test Broker", "date_meta": "2025-01-01"})
        cls.catalog = cls.fixture / "catalog.jsonl"
        cls.catalog.write_text("\n".join(terms.json_line(row) for row in cls.rows) + "\n")
        cls.old = cls.fixture / "old.json"
        cls.old.write_text('{"per_broker":{},"examples":{}}\n')

    def args(self, output, limit=None):
        return terms.parser().parse_args(["--library-root", str(self.root), "--catalog", str(self.catalog),
            "--old-scan", str(self.old), "--output", str(output), "--workers", "2", *(["--limit", str(limit)] if limit else [])])

    def test_limit_full_resume_sqlite_and_partial_checkpoint(self):
        output = self.fixture / "build"
        with contextlib.redirect_stdout(io.StringIO()):
            first = terms.build(self.args(output, 2))
            # Simulate a truncated append without deleting or truncating a file.
            with (output / "checkpoint.jsonl").open("a") as stream:
                stream.write('{"interrupted":')
            second = terms.build(self.args(output))
            third = terms.build(self.args(output))
        self.assertEqual(first["records"], 2)
        self.assertEqual((second["records"], second["reused"], second["measured"]), (4, 2, 2))
        self.assertEqual(second["ignored_cache_lines"], 1)
        self.assertEqual((third["reused"], third["measured"]), (4, 0))
        rows = [json.loads(line) for line in (output / "terms.jsonl").read_text().splitlines()]
        self.assertFalse(rows[0]["no_redistribution"])  # excluded middle page 2
        self.assertEqual(rows[0]["scanned_pages"], [1, 3, 4])
        self.assertTrue(all(rows[1][flag] for flag in terms.FLAGS))
        self.assertEqual(rows[1]["evidence"]["ai_restriction"], [{"page": 2, "rule_id": "AI01"}])
        self.assertEqual(rows[3]["status"], "skipped_no_text")
        self.assertEqual(rows[3]["scanned_pages"], [])
        with sqlite3.connect(f"file:{output / 'terms.sqlite'}?mode=ro&immutable=1", uri=True) as db:
            self.assertEqual(db.execute("PRAGMA quick_check").fetchone()[0], "ok")
            self.assertEqual(db.execute("SELECT count(*),count(DISTINCT report_id) FROM terms").fetchone(), (4, 3))
            self.assertIn("idx_terms_broker", {r[1] for r in db.execute("PRAGMA index_list(terms)")})
            db.row_factory = sqlite3.Row
            sql_rows = []
            for record in db.execute("SELECT * FROM terms ORDER BY filepath"):
                item = dict(record)
                for key in terms.JSON_FIELDS:
                    item[key] = json.loads(item[key])
                for flag in terms.FLAGS:
                    item[flag] = bool(item[flag])
                sql_rows.append(item)
            self.assertEqual(rows, sql_rows)
        # No synthetic sentence survives in serialized outputs/caches/report.
        for path in output.iterdir():
            if path.suffix != ".sqlite":
                self.assertNotIn("AI demand is rising", path.read_text())
                self.assertNotIn("must not be copied by automated", path.read_text())
        self.assertFalse(list(output.glob("*-wal")) + list(output.glob("*-shm")) + list(output.glob("*-journal")))

    def test_cache_identity_invalidation_and_source_stat(self):
        row = self.rows[1]
        item, hit = terms.scan_one(self.root, row, None, "version1", 5)
        self.assertFalse(hit)
        self.assertEqual(item["result"]["status"], "ok")
        with patch.object(terms, "read_pages", side_effect=AssertionError("must reuse")):
            _, hit = terms.scan_one(self.root, row, item, "version1", 5)
            self.assertTrue(hit)
        with patch.object(terms, "read_pages", return_value=({}, ["test_error"])) as mock:
            new, hit = terms.scan_one(self.root, row, item, "version2", 5)
            self.assertFalse(hit)
            self.assertEqual(new["result"]["status"], "error")
            self.assertEqual(mock.call_count, 1)
            terms.scan_one(self.root, row, new, "version2", 5)
            self.assertEqual(mock.call_count, 2)  # errors retry
        changed = dict(row, bytes=row["bytes"] + 1)
        new, _ = terms.scan_one(self.root, changed, item, "version1", 5)
        self.assertEqual(new["result"]["errors"], ["source_differs_from_catalog"])

    def test_no_text_does_not_read_pdf(self):
        with patch.object(terms, "safe_source", side_effect=AssertionError("must skip")):
            item, _ = terms.scan_one(self.root, self.rows[3], None, "v1", 5)
            self.assertEqual(item["result"]["status"], "skipped_no_text")

    def test_tool_failure_and_page_separators(self):
        with patch.object(terms.subprocess, "run", side_effect=subprocess.TimeoutExpired("pdftotext", 1, output=b"PRIVATE")):
            texts, errors = terms.read_pages(Path("dummy"), [1, 9, 10], 1)
            self.assertEqual(texts, {})
            self.assertEqual(len(errors), 2)
            self.assertNotIn("PRIVATE", str(errors))
        with patch.object(terms.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"No separator", b"PRIVATE")):
            _, errors = terms.read_pages(Path("dummy"), [1], 1)
            self.assertEqual(errors, ["page_separator_mismatch_1_1"])

    def test_paths_and_output_allowlist(self):
        for path in ("rag_data/reports.db", "2025年/../../rag_data/reports.db", "/tmp/file.pdf", "2025年/._a.pdf"):
            with self.assertRaises(ValueError):
                terms.safe_source(self.root, path)
        for path in (self.root / "out", terms.REPO / "docs/terms", terms.REPO / "content/private/library/catalog_v1"):
            with self.assertRaises(ValueError):
                terms.allowed_output(path, self.root)
        terms.allowed_output(self.fixture / "safe", self.root)


if __name__ == "__main__":
    unittest.main(verbosity=2)
