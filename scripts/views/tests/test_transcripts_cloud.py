#!/usr/bin/env python3
"""Offline tests for the cloud transcription / import / comparison scripts (no network, no API key).

    python3 -B -m unittest discover -s scripts/views/tests -v      # from the English repo root
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
VIEWS = HERE.parent
sys.path.insert(0, str(VIEWS))

import check_transcripts  # noqa: E402
import compare_transcripts  # noqa: E402
import import_transcript as imp  # noqa: E402
import transcribe_dashscope as ds  # noqa: E402
import transcribe_gemini as gem  # noqa: E402
import tx_common as tx  # noqa: E402
from zh_norm import char_times, norm  # noqa: E402

REPO = VIEWS.parent.parent
GOLD = REPO / "content/private/views/transcripts/ZR-MKT-10.json"


class Norm(unittest.TestCase):
    def test_numbers_and_case(self):
        self.assertEqual(norm("他认为二零二七年的第二季度"), norm("他认为2027年的第2季度"))
        self.assertEqual(norm("增长百分之二十"), norm("增长20%"))
        self.assertEqual(norm("三千五百万"), norm("3500万"))
        self.assertEqual(norm("一点五倍"), norm("1.5倍"))
        self.assertEqual(norm("H B M，"), norm("hbm"))
        self.assertEqual(norm("一百零五"), "105")
        self.assertEqual(norm("十五个"), "15个")
        self.assertEqual(norm("两个"), norm("2个"))
        self.assertEqual(norm("呃美光啊，嗯"), norm("美光"))
        self.assertEqual(norm("金额份额"), "金额份额")

    def test_char_times_spread_inside_sentence(self):
        text, times = char_times([{"start_ms": 0, "end_ms": 4000, "text": "美光见顶"}])
        self.assertEqual(text, "美光见顶")
        self.assertAlmostEqual(times[0], 0.5)
        self.assertAlmostEqual(times[3], 3.5)


class Chunks(unittest.TestCase):
    def test_cut_at_nearest_pause(self):
        spans = tx.plan_chunks(0, 3000, 1200, [(1190, 1191), (1210, 1212), (2395, 2397)])
        self.assertEqual(spans[0], (0, 1190.5))
        self.assertAlmostEqual(spans[1][1], 2396.0)
        self.assertEqual(spans[-1][1], 3000)

    def test_no_pause_and_short_tail(self):
        self.assertEqual(tx.plan_chunks(0, 2500, 1200, []), [(0, 1200), (1200, 2500)])
        self.assertEqual(tx.plan_chunks(0, 1250, 1200, []), [(0, 1250)])


def W(t, a, b):
    return {"text": t, "start_ms": a, "end_ms": b}


class Words(unittest.TestCase):
    def test_sentences_split_on_punct_and_pause(self):
        s = tx.words_to_sentences([W("今天", 0, 300), W("我们", 300, 600), W("讲", 600, 800), W("美光。", 800, 1200),
                                   W("HBM", 2500, 2900), W("demand", 2950, 3300), W("很强", 3300, 3800)])
        self.assertEqual([x["text"] for x in s], ["今天我们讲美光。", "HBM demand很强"])
        self.assertEqual((s[1]["start_ms"], s[1]["end_ms"]), (2500, 3800))

    def test_punctuation_copied_from_text(self):
        w = tx.attach_punct([W("今天", 0, 300), W("讲", 300, 500), W("美光", 500, 900), W("对吧", 900, 1200)],
                            "今天讲美光，对吧？")
        self.assertEqual([x["text"] for x in w], ["今天", "讲", "美光，", "对吧？"])


class GeminiParsing(unittest.TestCase):
    RESP = {"candidates": [{"finishReason": "STOP", "content": {"role": "model", "parts": [
        {"audioTranscription": {"speakerLabel": "spk_1", "words": [
            {"word": "存储", "startOffset": "0.100s", "endOffset": "0.500s"},
            {"word": "见顶", "startOffset": "0.500s", "endOffset": "0.900s"},
            {"word": "了", "startOffset": "0.900s", "endOffset": "1.000s"},
            {"word": "LTA", "startOffset": "2.200s", "endOffset": "2.600s"},
            {"word": "是", "startOffset": "2.600s", "endOffset": "2.800s"},
            {"word": "双刃剑", "startOffset": "2.800s", "endOffset": "3.400s"}]}},
        {"text": "存储见顶了。LTA是双刃剑。"}]}}],
        "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 30}}

    def test_word_timestamps(self):
        s = gem.parse_transcribe(self.RESP)
        self.assertEqual([x["text"] for x in s], ["存储见顶了。", "LTA是双刃剑。"])
        self.assertEqual((s[0]["start_ms"], s[1]["end_ms"]), (100, 3400))
        self.assertEqual(gem.usage_of(self.RESP), {"input_tokens": 120, "output_tokens": 30})

    def test_interactions_layout(self):
        resp = {"id": "i1", "status": "completed", "_api": "interactions", "steps": [{"content": [
            {"type": "text", "text": "存储见顶了。LTA是双刃剑。", "annotations": [
                {"type": "word_info", "text": "存储", "speaker": "spk_1", "start_offset": "0.100s", "end_offset": "0.500s"},
                {"type": "word_info", "text": "见顶", "speaker": "spk_1", "start_offset": "0.500s", "end_offset": "0.900s"},
                {"type": "word_info", "text": "了", "speaker": "spk_1", "start_offset": "0.900s", "end_offset": "1.000s"},
                {"type": "word_info", "text": "LTA", "speaker": "spk_1", "start_offset": "2.200s", "end_offset": "2.600s"},
                {"type": "word_info", "text": "是双刃剑", "speaker": "spk_1", "start_offset": "2.600s", "end_offset": "3.400s"}]}]}]}
        s = gem.parse_transcribe(resp)
        self.assertEqual([x["text"] for x in s], ["存储见顶了。", "LTA是双刃剑。"])
        with self.assertRaises(RuntimeError):
            gem.parse_transcribe({"id": "i2", "status": "failed", "error": {"message": "x"}})

    def test_truncated_response_fails(self):
        bad = json.loads(json.dumps(self.RESP))
        bad["candidates"][0]["finishReason"] = "MAX_TOKENS"
        with self.assertRaises(RuntimeError):
            gem.parse_transcribe(bad)

    def test_no_words_fails(self):
        with self.assertRaises(RuntimeError):
            gem.parse_transcribe({"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "x"}]}}]})

    def test_prompt_segments(self):
        resp = {"cli_text": '```json\n[{"start": 1.0, "end": 3.5, "text": "美光见顶"},'
                            ' {"start": 9.0, "end": 8.0, "text": "坏"}, {"start": 400, "end": 401, "text": "越界"}]\n```'}
        s = gem.parse_segments(resp, 300)
        self.assertEqual(s, [{"start_ms": 1000, "end_ms": 3500, "text": "美光见顶"}])


class DashScopeParsing(unittest.TestCase):
    def test_result_file(self):
        doc = {"file_url": "oss://x", "transcripts": [{"channel_id": 0, "text": "…", "sentences": [
            {"sentence_id": 0, "begin_time": 100, "end_time": 2300, "text": "美光2027年第2季度见顶。"},
            {"sentence_id": 1, "begin_time": 2400, "end_time": 2400, "text": "空"}]}]}
        self.assertEqual(ds.parse_result(doc), [{"start_ms": 100, "end_ms": 2300, "text": "美光2027年第2季度见顶。"}])

    def test_result_urls(self):
        self.assertEqual(ds.result_urls({"result": {"transcription_url": "https://a"}}), ["https://a"])
        self.assertEqual(ds.result_urls({"results": [{"subtask_status": "SUCCEEDED", "transcription_url": "https://b"}]}),
                         ["https://b"])
        with self.assertRaises(RuntimeError):
            ds.result_urls({"results": [{"subtask_status": "FAILED"}]})

    def test_multipart_puts_file_last(self):
        body, ctype = ds.multipart([("key", "dir/a.mp3"), ("policy", "p")], "file", "a.mp3", b"ID3")
        self.assertTrue(ctype.startswith("multipart/form-data; boundary="))
        self.assertLess(body.index(b'name="policy"'), body.index(b'name="file"'))
        self.assertTrue(body.rstrip().endswith(b"--"))


class Importers(unittest.TestCase):
    def test_srt(self):
        srt = "1\n00:00:01,000 --> 00:00:03,500\n今天讲美光\n\n2\n00:00:04,000 --> 00:00:06,000\n2027\n年见顶\n"
        self.assertEqual(imp.parse_cues(srt), [{"start_ms": 1000, "end_ms": 3500, "text": "今天讲美光"},
                                               {"start_ms": 4000, "end_ms": 6000, "text": "2027年见顶"}])

    def test_vtt(self):
        vtt = "WEBVTT\n\nNOTE x\n\ncue-1\n00:01.000 --> 00:04.200 align:start\n<v Speaker>HBM 很紧</v>\n"
        self.assertEqual(imp.parse_cues(vtt), [{"start_ms": 1000, "end_ms": 4200, "text": "HBM 很紧"}])

    def test_lrc(self):
        self.assertEqual(imp.parse_lrc("[ti:x]\n[01:02.50]长协是双刃剑\n"),
                         [{"start_ms": 62500, "end_ms": None, "text": "长协是双刃剑"}])

    def test_text_layouts(self):
        lines = ["美光第一期 文稿", "发言人1 00:00:05", "今天讲美光。", "第二句。", "发言人1", "00:01:10",
                 "然后讲长协", "[02:03] 括号时间", "00:03:00 - 00:03:20 发言人2：区间时间"]
        segs, pre = imp.parse_lines(lines)
        self.assertEqual(pre, 1)
        self.assertEqual([(s["start_ms"], s["end_ms"], s["text"]) for s in segs], [
            (5000, None, "今天讲美光。第二句。"), (70000, None, "然后讲长协"), (123000, None, "括号时间"),
            (180000, 200000, "区间时间")])

    def test_docx(self):
        xml = ('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/'
               'wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>发言人1 00:00:07</w:t></w:r></w:p>'
               '<w:p><w:r><w:t>存储</w:t></w:r><w:r><w:t>见顶</w:t></w:r></w:p></w:body></w:document>')
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "x.docx"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("word/document.xml", xml)
            segs, fmt, notes = imp.read_export(p)
        self.assertEqual((fmt, segs), ("docx", [{"start_ms": 7000, "end_ms": None, "text": "存储见顶"}]))

    def test_finish_fills_end_times(self):
        s = imp.finish([{"start_ms": 5000, "end_ms": None, "text": "a"}, {"start_ms": 1000, "end_ms": None, "text": "b"}],
                       60000, 500)
        self.assertEqual([(x["start_ms"], x["end_ms"]) for x in s], [(1500, 5500), (5500, 7500)])


class Checks(unittest.TestCase):
    ITEM = {"id": "ZR-T-01", "fingerprint": "fp1:x", "duration_s": 60.0}

    def doc(self, **kw):
        sents = [{"i": k, "start_ms": k * 3000, "end_ms": k * 3000 + 2800, "text": "今天我们讲美光的存储周期。好"}
                 for k in range(20)]
        d = {"schema": tx.SCHEMA, "id": "ZR-T-01", "fingerprint": "fp1:x", "model_tag": "gemini:gemini-3.5-transcribe",
             "engine": {"provider": "google-gemini-api"}, "timing": "word", "sentences": sents}
        d.update(kw)
        return d

    def test_cloud_transcript_passes(self):
        err, warn, st = check_transcripts.check_one(self.doc(), self.ITEM)
        self.assertEqual(err, [])
        self.assertEqual(st["engine"], "gemini")

    def test_missing_engine_record_and_unknown_tag(self):
        err, _, _ = check_transcripts.check_one(self.doc(engine=None), self.ITEM)
        self.assertTrue(any("engine record" in e for e in err))
        err, _, _ = check_transcripts.check_one(self.doc(model_tag="whisper:large"), self.ITEM)
        self.assertTrue(any("model_tag" in e for e in err))

    def test_coarse_timing(self):
        d = self.doc(sentences=[{"i": 0, "start_ms": 0, "end_ms": 59000, "text": "很长" * 150}])
        _, warn, _ = check_transcripts.check_one(d, self.ITEM)
        self.assertTrue(any("paragraph-level" in w for w in warn))


MANIFEST = REPO / "content/private/views/manifest.json"


@unittest.skipUnless(MANIFEST.exists(), "manifest not present")
class MatchExportName(unittest.TestCase):
    def test_match_by_title(self):
        m = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual(imp.match_id(m, "美光科技第一期的研究视频，讲解了存储行业的主要讨论焦点_文稿.docx"), "ZR-MU-01")
        self.assertEqual(imp.match_id(m, "Adobe 奥多比深度研究视频02 #Adobe_xWT111.mp4_字幕.srt"), "ZR-ADBE-02")
        with self.assertRaises(SystemExit):
            imp.match_id(m, "研究视频.docx")


@unittest.skipUnless(GOLD.exists(), "gold transcript not present")
class CompareOnGold(unittest.TestCase):
    def test_merged_shifted_copy_passes(self):
        gold = json.loads(GOLD.read_text(encoding="utf-8"))
        s = gold["sentences"]
        merged = []
        for k in range(0, len(s), 3):  # three sentences per segment, shifted by +1 s, Arabic numerals
            grp = s[k:k + 3]
            merged.append({"start_ms": grp[0]["start_ms"] + 1000, "end_ms": grp[-1]["end_ms"] + 1000,
                           "text": "".join(x["text"] for x in grp).replace("二零二", "202")})
        ta, tma = char_times(s)
        tb, tmb = char_times(merged)
        matched, drifts = compare_transcripts.align(ta, tma, tb, tmb)
        sim = 2 * matched / (len(ta) + len(tb))
        self.assertGreater(sim, 0.99)
        med = sorted(drifts)[len(drifts) // 2]
        self.assertLess(abs(med - 1.0), 0.8)

    def test_wrong_offset_fails(self):
        gold = json.loads(GOLD.read_text(encoding="utf-8"))
        shifted = [dict(x, start_ms=x["start_ms"] + 60000, end_ms=x["end_ms"] + 60000) for x in gold["sentences"]]
        ta, tma = char_times(gold["sentences"])
        tb, tmb = char_times(shifted)
        matched, _ = compare_transcripts.align(ta, tma, tb, tmb)
        self.assertLess(2 * matched / (len(ta) + len(tb)), 0.85)


if __name__ == "__main__":
    unittest.main()
