#!/usr/bin/env python3
"""Synthetic-only regression tests. Outputs stay in the E-046 scratch directory."""

import base64
from copy import deepcopy
import csv
import io
import json
from pathlib import Path
import subprocess
import unittest
from contextlib import redirect_stderr, redirect_stdout

import receipts as R

SAMPLE = json.loads((R.ROOT / "content/private/pilot/codec_sample.json").read_text(encoding="utf-8"))
OUT = R.ROOT / "tmp/codex_runs/E-046/unit-tests"
NODE = R.ROOT / "scripts/pilot/receipt_codec.cjs"


def node(mode, data):
    run = subprocess.run(["node", str(NODE), mode], input=data, text=True, capture_output=True, check=True)
    return run.stdout.strip()


def raw_token(text):
    return "RTR1:" + base64.urlsafe_b64encode(text.encode("utf-8")).decode().rstrip("=")


def records():
    first = deepcopy(SAMPLE)
    second = deepcopy(SAMPLE)
    second["lesson"] = "sample-two"
    second["q"][1].update(pick=0, ok=False, trap="T07")
    second["q"][2].update(pick=1, ok=False, trap="lang:by-to")
    third = deepcopy(SAMPLE)
    third["q"][0].update(pick=1, ok=True, trap=None)
    third["q"][1].update(pick=None, ok=None, trap=None)
    third["cloze"] = [None, 6]
    return first, second, third


class ReceiptTests(unittest.TestCase):
    def test_utf8_roundtrip(self):
        line = R.encode_receipt(SAMPLE)
        self.assertRegex(line, r"^RTR1:[A-Za-z0-9_-]+$")
        self.assertEqual(R.decode_receipt(line), SAMPLE)

    def test_node_python_same_sample_both_directions(self):
        js_line = node("encode", json.dumps(SAMPLE, ensure_ascii=False))
        self.assertEqual(R.decode_receipt(js_line), SAMPLE)
        py_line = R.encode_receipt(SAMPLE)
        self.assertEqual(json.loads(node("decode", py_line)), SAMPLE)
        self.assertEqual(js_line, py_line)

    def test_nulls_are_not_correct_or_zero(self):
        sample = records()[2]
        self.assertEqual(R.decode_receipt(R.encode_receipt(sample)), sample)
        self.assertIsNone(sample["cloze"][0])
        errors, occurrences = R.summarize([sample])
        self.assertEqual(errors, {"T10": 1})
        self.assertEqual(occurrences, {"T10": 1})

    def test_language_trap_spaces_survive_both_codecs(self):
        sample = deepcopy(SAMPLE)
        sample["q"][0]["trap"] = "lang:growth rate=share of sales"
        self.assertEqual(R.decode_receipt(node("encode", json.dumps(sample))), sample)
        self.assertEqual(json.loads(node("decode", R.encode_receipt(sample))), sample)

    def test_bad_code_variants(self):
        for line in ["RTR1:!!!", "RTR1:A", "RTR1:AB", "RTR1:_w", "RTR1:e30=", "RTR1:bm90LWpzb24", "RTR2:abcd", raw_token("[]")]:
            with self.subTest(line=line), self.assertRaises(ValueError):
                R.decode_receipt(line)

    def test_bad_lines_do_not_stop_or_echo_input(self):
        good = R.encode_receipt(SAMPLE)
        learners, errors = R.parse_receipts(f"## 同学A\nReceipt text\nRTR1:secret!\n{good}\nRTR1:A\n## 同学B\n{good}\n")
        self.assertEqual({k: len(v) for k, v in learners.items()}, {"同学A": 1, "同学B": 1})
        self.assertEqual(len(errors), 2)
        self.assertTrue(errors[0].startswith("line 3:"))
        self.assertNotIn("secret", " ".join(errors))

    def test_missing_heading_and_repeated_heading(self):
        line = R.encode_receipt(SAMPLE)
        learners, errors = R.parse_receipts(f"{line}\n## 同学A\n{line}\n## 同学A\n{line}\n")
        self.assertEqual(len(learners["未分组"]), 1)
        self.assertEqual(len(learners["同学A"]), 2)
        self.assertEqual(errors, [])

    def test_reject_extra_fields_and_invalid_values(self):
        changes = [lambda p: p.update(name="not allowed"), lambda p: p.update(v=True),
                   lambda p: p.update(d="2026-02-30"), lambda p: p.update(d="0000-01-01"),
                   lambda p: p.update(min=-1), lambda p: p.update(min=1.5),
                   lambda p: p.update(cloze=[7, 6]), lambda p: p.update(cloze=[True, 6]),
                   lambda p: p["q"][1].update(id="q1"), lambda p: p["q"][0].update(trap="T21"),
                   lambda p: p["q"][0].update(pick=True), lambda p: p["q"][0].update(pick=3),
                   lambda p: p["q"][0].update(ok=1), lambda p: p["q"][0].update(pick=None)]
        for change in changes:
            payload = deepcopy(SAMPLE)
            change(payload)
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                R.encode_receipt(payload)

    def test_non_json_numbers_rejected(self):
        malformed = json.dumps(SAMPLE).replace('"min": 7', '"min": NaN')
        with self.assertRaises(ValueError):
            R.decode_receipt(raw_token(malformed))

    def test_extreme_numbers_do_not_abort_batch(self):
        malformed = json.dumps(SAMPLE).replace('"min": 7', '"min": ' + '9' * 400)
        learners, errors = R.parse_receipts(raw_token(malformed) + "\n" + R.encode_receipt(SAMPLE))
        self.assertEqual(len(errors), 1)
        self.assertEqual(len(learners["未分组"]), 1)

    def test_summary_counts_and_opportunity_limit(self):
        first, second, third = records()
        errors, occurrences = R.summarize([first, second, third])
        self.assertEqual(errors, {"T08": 2, "T10": 2, "T07": 1, "lang:by-to": 1})
        self.assertEqual(occurrences, errors)
        # Preserve exactly what a selected option says even if a future correct option has a tag.
        correct = deepcopy(SAMPLE)
        correct["q"][0].update(ok=True, trap="T08")
        errors, occurrences = R.summarize([correct])
        self.assertEqual(errors["T08"], 0)
        self.assertEqual(occurrences["T08"], 1)

    def test_markdown_csv_and_top_three(self):
        first, second, third = records()
        report, summary = R.write_outputs({"同学A": [first, second], "同学B": [third]}, OUT / "summary", "2026-10-22")
        text = report.read_text(encoding="utf-8")
        self.assertIn("## 同学A", text)
        self.assertIn("预测不等于已发生：2 次", text)
        self.assertIn("sample-two", text)
        self.assertIn("synthetic-v1", text)
        self.assertIn("不是训练机会数", text)
        student_a_top = text.split("### 最常错的 3 类", 1)[1].split("## 同学B")[0]
        self.assertLess(student_a_top.index("T08"), student_a_top.index("T07"))
        self.assertLess(student_a_top.index("T07"), student_a_top.index("T10"))
        self.assertNotIn("lang:by-to", student_a_top)
        with summary.open(encoding="utf-8-sig", newline="") as stream:
            rows = {r["trap_id"]: r for r in csv.DictReader(stream)}
        self.assertEqual(len(rows), 21)
        self.assertEqual(rows["T08"], {"trap_id": "T08", "error_count": "2", "occurrence_count": "2"})
        self.assertEqual(rows["T20"]["occurrence_count"], "0")
        self.assertEqual(rows["lang:by-to"]["error_count"], "1")

    def test_cli_partial_success_and_output_date(self):
        OUT.mkdir(parents=True, exist_ok=True)
        source = OUT / "partial.txt"
        source.write_text("## 自造\nRTR1:!!!\n" + R.encode_receipt(SAMPLE) + "\n", encoding="utf-8")
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            status = R.main([str(source), "--out", str(OUT / "partial"), "--date", "2026-10-22"])
        self.assertEqual(status, 1)
        self.assertIn("line 2:", stderr.getvalue())
        self.assertTrue((OUT / "partial/误读档案_2026-10-22.md").is_file())

    def test_no_valid_receipt_writes_nothing(self):
        with self.assertRaisesRegex(ValueError, "no valid RTR1"):
            R.write_outputs({"无人": []}, OUT / "no-records", "2026-10-22")
        self.assertFalse((OUT / "no-records").exists())

    def test_default_output_is_private(self):
        self.assertEqual(R.DEFAULT_OUT, R.ROOT / "content/private/pilot/receipts")
        self.assertEqual(len(R.trap_names()), 20)


if __name__ == "__main__":
    unittest.main(verbosity=2)
