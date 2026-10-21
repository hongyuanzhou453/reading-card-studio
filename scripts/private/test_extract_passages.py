#!/usr/bin/env python3
"""Text-fixture tests and a private live PDF regression, without text in logs."""
from __future__ import annotations

import contextlib
import errno
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest import mock

sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"

import extract_passages as extractor


def passage(start="Alpha begins", end="Omega ends."):
    return {"id": "P1", "page": 1, "start": start, "end": end}


class AnchorTests(unittest.TestCase):
    def test_normal_includes_both_anchors(self):
        result = extractor.extract_passage(
            "Heading. Alpha begins a short example. Omega ends. Footer.", passage()
        )
        expected = "Alpha begins a short example. Omega ends."
        self.assertEqual(result["text"], expected)  # Original synthetic fixture only.
        self.assertEqual(result["words"], 7)
        self.assertEqual(result["sha256"], hashlib.sha256(expected.encode()).hexdigest())

    def test_missing_anchor_identifies_which_anchor(self):
        for key in ("start", "end"):
            data = passage()
            data[key] = "Absent phrase"
            with self.subTest(anchor=key), self.assertRaisesRegex(
                extractor.ExtractionError, rf"P1 page=1 {key}: not found"
            ):
                extractor.extract_passage("Alpha begins a sample. Omega ends.", data)

    def test_duplicate_anchor_identifies_which_anchor(self):
        for key, extra in (("start", "Alpha begins"), ("end", "Omega ends.")):
            with self.subTest(anchor=key), self.assertRaisesRegex(
                extractor.ExtractionError, rf"P1 page=1 {key}: occurs 2 times"
            ):
                extractor.extract_passage(
                    "Alpha begins a sample. Omega ends. " + extra, passage()
                )

    def test_reverse_order(self):
        with self.assertRaisesRegex(extractor.ExtractionError, "P1 page=1 end: must follow start"):
            extractor.extract_passage("Omega ends. Alpha begins here.", passage())

    def test_cross_line_whitespace(self):
        result = extractor.extract_passage(
            "Header\fAlpha\n begins\twith   spaces.\r\nOmega\nends. Footer",
            passage("Alpha\t begins", "Omega\nends."),
        )
        self.assertEqual(result["text"], "Alpha begins with spaces. Omega ends.")

    def test_overlapping_duplicate_occurrences(self):
        with self.assertRaisesRegex(extractor.ExtractionError, "start: occurs 2 times"):
            extractor.extract_passage("alpha alpha alpha final.", passage("alpha alpha", "final."))

    def test_start_and_end_must_not_overlap(self):
        with self.assertRaisesRegex(extractor.ExtractionError, "end: must follow start"):
            extractor.extract_passage("Alpha begins here.", passage("Alpha begins", "begins here."))

    def test_anchor_word_limit(self):
        for value in ("", " ", "one two three four five six seven eight nine"):
            with self.subTest(value=value), self.assertRaisesRegex(extractor.ExtractionError, "start: expected 1-8 words"):
                extractor.extract_passage("Alpha begins a sample. Omega ends.", passage(value))

    def test_no_match_inside_longer_word(self):
        with self.assertRaisesRegex(extractor.ExtractionError, "start: not found"):
            extractor.extract_passage("Alphabet begins. Omega ends.", passage("Alpha"))


class ProtectionTests(unittest.TestCase):
    probe = extractor.VOLUME / "synthetic-probe.pdf"

    def test_denied_write_open_proves_protection(self):
        for code in (errno.EPERM, errno.EACCES, errno.EROFS):
            with self.subTest(errno=code), mock.patch.object(Path, "is_file", return_value=True), mock.patch.object(
                extractor.os, "open", side_effect=OSError(code, "synthetic refusal")
            ) as opened:
                self.assertTrue(extractor.volume_is_readonly(self.probe))
                flags = opened.call_args.args[1]
                self.assertTrue(flags & os.O_WRONLY)
                self.assertFalse(flags & (os.O_CREAT | os.O_TRUNC))

    def test_successful_probe_closes_without_write(self):
        with mock.patch.object(Path, "is_file", return_value=True), mock.patch.object(
            extractor.os, "open", return_value=123
        ), mock.patch.object(extractor.os, "close") as closed:
            self.assertFalse(extractor.volume_is_readonly(self.probe))
            closed.assert_called_once_with(123)

    def test_unknown_probe_failure_is_not_proof(self):
        with mock.patch.object(Path, "is_file", return_value=True), mock.patch.object(
            extractor.os, "open", side_effect=FileNotFoundError(errno.ENOENT, "synthetic")
        ), self.assertRaisesRegex(extractor.ExtractionError, "probe failed"):
            extractor.volume_is_readonly(self.probe)

    def test_existing_protection_avoids_nested_sandbox(self):
        with mock.patch.object(extractor, "volume_is_readonly", return_value=True), mock.patch.object(
            extractor, "reexec_in_sandbox"
        ) as restart:
            extractor.ensure_volume_readonly(self.probe)
            restart.assert_not_called()

    def test_writable_volume_requires_restart(self):
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.object(
            extractor, "volume_is_readonly", return_value=False
        ), mock.patch.object(extractor, "reexec_in_sandbox", side_effect=extractor.ExtractionError("restart")) as restart:
            with self.assertRaisesRegex(extractor.ExtractionError, "restart"):
                extractor.ensure_volume_readonly(self.probe)
            restart.assert_called_once()

    def test_marker_cannot_bypass_write_proof(self):
        with mock.patch.dict(os.environ, {extractor.SANDBOX_MARKER: "1"}), mock.patch.object(
            extractor, "volume_is_readonly", return_value=False
        ), mock.patch.object(extractor, "reexec_in_sandbox") as restart:
            with self.assertRaisesRegex(extractor.ExtractionError, "still writable"):
                extractor.ensure_volume_readonly(self.probe)
            restart.assert_not_called()

    def test_restart_uses_required_profile_and_no_bytecode(self):
        with mock.patch.object(extractor.os, "execve", side_effect=OSError("synthetic failure")) as execute:
            with self.assertRaisesRegex(extractor.ExtractionError, "sandbox-exec unavailable"):
                extractor.reexec_in_sandbox()
            program, args, env = execute.call_args.args
            self.assertEqual(program, "/usr/bin/sandbox-exec")
            self.assertEqual(args[1:3], ["-p", extractor.PROFILE])
            self.assertIn("-B", args)
            self.assertEqual(env["PYTHONDONTWRITEBYTECODE"], "1")

    def test_output_id_cannot_escape_private_build(self):
        with self.assertRaisesRegex(extractor.ExtractionError, "invalid output id"):
            extractor.write_build({"id": "../public"})

    def test_build_directory_symlink_rejected_before_write(self):
        with mock.patch.object(Path, "resolve", return_value=Path("/tmp/outside")), self.assertRaisesRegex(
            extractor.ExtractionError, "must not contain symlinks"
        ):
            extractor.write_build({"id": "synthetic"})

    def test_output_hardlink_rejected_before_truncate(self):
        with mock.patch.object(Path, "resolve", return_value=extractor.BUILD_DIR), mock.patch.object(
            Path, "mkdir"
        ), mock.patch.object(Path, "is_symlink", return_value=False), mock.patch.object(
            Path, "exists", return_value=False
        ), mock.patch.object(extractor.os, "open", return_value=123), mock.patch.object(
            extractor.os, "fdopen"
        ) as wrapped, mock.patch.object(
            extractor.os, "fstat", return_value=SimpleNamespace(st_mode=0o100600, st_nlink=2)
        ):
            with self.assertRaisesRegex(extractor.ExtractionError, "without hardlinks"):
                extractor.write_build({"id": "synthetic"})
            output = wrapped.return_value.__enter__.return_value
            output.truncate.assert_not_called()
            output.write.assert_not_called()


class ValidationTests(unittest.TestCase):
    def test_pdf_hash_mismatch_stops_before_tools(self):
        lesson = {"id": "synthetic", "report": {"pdf_path": str(ProtectionTests.probe), "pdf_sha256": "0" * 64}}
        with mock.patch.object(Path, "is_file", return_value=True), mock.patch.object(Path, "stat"), mock.patch.object(
            extractor, "ensure_volume_readonly"
        ), mock.patch.object(extractor, "file_sha256", return_value="1" * 64), mock.patch.object(extractor, "run_tool") as run:
            with self.assertRaisesRegex(extractor.ExtractionError, "sha256 mismatch"):
                extractor.build_lesson(lesson, "pdftotext", "pdfinfo", "test", "fixed")
            run.assert_not_called()

    def test_pdf_page_mismatch_stops_before_extraction(self):
        lesson = {"id": "synthetic", "report": {
            "pdf_path": str(ProtectionTests.probe), "pdf_sha256": "0" * 64, "page_count": 1,
        }}
        with mock.patch.object(Path, "is_file", return_value=True), mock.patch.object(Path, "stat"), mock.patch.object(
            extractor, "ensure_volume_readonly"
        ), mock.patch.object(extractor, "file_sha256", return_value="0" * 64), mock.patch.object(
            extractor, "run_tool", return_value="Pages: 2\n"
        ) as run:
            with self.assertRaisesRegex(extractor.ExtractionError, "page_count mismatch"):
                extractor.build_lesson(lesson, "pdftotext", "pdfinfo", "test", "fixed")
            self.assertEqual(run.call_count, 1)

    def test_raw_tool_errors_are_suppressed(self):
        result = subprocess.CompletedProcess([], 1, "SYNTHETIC_PRIVATE_TEXT", "SYNTHETIC_PRIVATE_TEXT")
        with mock.patch.object(extractor.subprocess, "run", return_value=result), self.assertRaisesRegex(
            extractor.ExtractionError, "tool exit=1"
        ) as error:
            extractor.run_tool(["synthetic"], "P1 page=1")
        self.assertNotIn("SYNTHETIC_PRIVATE_TEXT", str(error.exception))

    def test_no_output_written_when_course_extraction_fails(self):
        with mock.patch.object(extractor, "tool_paths", return_value=("pdftotext", "pdfinfo", "test")), mock.patch.object(
            extractor, "read_lesson", return_value={}
        ), mock.patch.object(extractor, "build_lesson", side_effect=extractor.ExtractionError("P4 page=4 end: not found")), mock.patch.object(
            extractor, "write_build"
        ) as write, contextlib.redirect_stdout(io.StringIO()) as stdout, contextlib.redirect_stderr(io.StringIO()) as stderr:
            self.assertEqual(extractor.main(["synthetic.json"]), 1)
            write.assert_not_called()
            self.assertEqual(stdout.getvalue(), "")
            self.assertIn("P4 page=4 end: not found", stderr.getvalue())

    def test_fixed_time_requires_timezone_and_normalizes_utc(self):
        self.assertEqual(extractor.extraction_time("2026-10-21T09:00:00+09:00"), "2026-10-21T00:00:00Z")
        with self.assertRaisesRegex(extractor.ExtractionError, "timezone"):
            extractor.extraction_time("2026-10-21T00:00:00")


class LiveSampleTests(unittest.TestCase):
    def test_four_private_passages_are_reproducible(self):
        sample = extractor.INPUT_DIR / "p-m04-ms-fomc.json"
        self.assertTrue(sample.is_file(), "required live sample is missing")
        lesson = extractor.read_lesson(sample)
        pdf = Path(lesson["report"]["pdf_path"])
        self.assertTrue(pdf.is_file(), "required live PDF is missing")
        before = pdf.stat()
        command = [
            sys.executable, "-B", str(Path(extractor.__file__).resolve()),
            "--fixed-time", "2026-10-21T00:00:00Z", str(sample),
        ]
        runs = []
        for _ in range(2):
            result = subprocess.run(
                command, cwd=extractor.ROOT, capture_output=True, encoding="utf-8",
                env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"),
            )
            if result.returncode:
                self.fail(f"live extraction exit={result.returncode} (diagnostics suppressed; run extractor for metadata error)")
            self.assertTrue(result.stderr == "", "unexpected diagnostics (content suppressed)")
            metadata = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(len(metadata), 4)
            for entry in metadata:
                self.assertTrue(set(entry) == {"id", "page", "words", "sha256"}, "stdout must be metadata only")
            data = (extractor.BUILD_DIR / f"{lesson['id']}.passages.json").read_bytes()
            build = json.loads(data)
            self.assertEqual(len(build["passages"]), 4)
            self.assertTrue([p["id"] for p in build["passages"]] == ["P1", "P2", "P3", "P4"], "passage IDs differ")
            for p in build["passages"]:
                self.assertTrue(40 <= p["words"] <= 250, f"{p['id']} page={p['page']}: word count outside 40-250")
                self.assertTrue(p["words"] == len(p["text"].split()), f"{p['id']}: word count mismatch")
                self.assertTrue(
                    p["sha256"] == hashlib.sha256(p["text"].encode("utf-8")).hexdigest(),
                    f"{p['id']}: text sha256 mismatch",
                )
            runs.append((data, [p["sha256"] for p in build["passages"]]))
        self.assertTrue(runs[0][0] == runs[1][0], "fixed-time output bytes differ (text suppressed)")
        self.assertTrue(runs[0][1] == runs[1][1], "passage hashes differ")
        after = pdf.stat()
        self.assertTrue(
            (before.st_size, before.st_mtime_ns) == (after.st_size, after.st_mtime_ns),
            "source PDF size or mtime changed",
        )


if __name__ == "__main__":
    unittest.main()
