#!/usr/bin/env python3
"""Text normalisation for comparing Mandarin transcripts made by different engines.

FunASR writes numbers as Chinese characters (二零二七年, 百分之二十), while Gemini, Qwen and most
exported subtitles write Arabic numerals (2027年, 20%). Comparing raw text would count every
number as an error, so both sides go through the same steps:

1. NFKC (full-width letters and digits become half-width) and lower case;
2. 百分之X becomes X, and the percent sign is dropped;
3. runs of Chinese numerals become Arabic digits: digit-by-digit when the run has no unit
   (二零二七 -> 2027), by place value when it has 十/百/千 (三千五百 -> 3500); 万 and 亿 stay as
   characters, so 三千五百万 and 3500万 both become 3500万;
4. punctuation and whitespace are removed (so 1.5 and 一点五 both become 15);
5. filler syllables (呃 嗯 啊 哦 噢 唉 哎 诶 欸) are removed: engines differ most in whether they
   keep them, and they carry no content.

The steps are applied to both transcripts, so a numeral inside a word (一些, 统一) changes the
same way on both sides and does not count as a difference. Only used for comparison; the
transcripts themselves are never rewritten.
"""
from __future__ import annotations

import re
import unicodedata

PUNCT = re.compile(r"[\s，。、？！：；“”‘’（）《》【】…—\-,.?!:;\"'()\[\]%％·・~～/\\|<>「」『』〈〉_*#]+")
DIGITS = {"零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
UNITS = {"十": 10, "百": 100, "千": 1000}
NUM_RUN = re.compile(r"[零〇一二两三四五六七八九十百千]+")
PERCENT = re.compile(r"百分之(?=[零〇一二两三四五六七八九十百千\d])")
FILLERS = re.compile(r"[呃嗯啊哦噢唉哎诶欸]+")
DECIMAL = re.compile(r"(?<=[零〇一二两三四五六七八九十\d])点(?=[零〇一二两三四五六七八九\d])")


def _run_to_digits(run: str) -> str:
    if not any(c in UNITS for c in run):
        return "".join(str(DIGITS[c]) for c in run)
    total, cur = 0, 0
    for c in run:
        if c in DIGITS:
            cur = DIGITS[c]
        else:  # unit
            total += (cur or 1) * UNITS[c]
            cur = 0
    return str(total + cur)


def numerals(s: str) -> str:
    """Chinese numerals to Arabic digits (see module docstring)."""
    s = PERCENT.sub("", s)
    s = DECIMAL.sub(".", s)
    return NUM_RUN.sub(lambda m: _run_to_digits(m.group(0)), s)


def norm(s: str, *, digits: bool = True, fillers: bool = True) -> str:
    """Comparison form of a piece of transcript text."""
    s = unicodedata.normalize("NFKC", s or "").lower()
    if digits:
        s = numerals(s)
    if fillers:
        s = FILLERS.sub("", s)
    return PUNCT.sub("", s)


def plain(s: str) -> str:
    """Punctuation-free form without numeral conversion (same as the older check scripts)."""
    return PUNCT.sub("", s or "")


def char_times(sentences: list[dict], *, digits: bool = True, fillers: bool = True) -> tuple[str, list[float]]:
    """Normalised text of a transcript plus an estimated time (seconds) for every character.

    Within a sentence the characters are spread evenly between start_ms and end_ms; this is
    accurate to about a second for sentence-level timestamps and lets transcripts with very
    different segment lengths (word timestamps, sentences, exported paragraphs) be compared.
    """
    text, times = [], []
    for x in sentences:
        n = norm(x.get("text", ""), digits=digits, fillers=fillers)
        if not n:
            continue
        a, b = x["start_ms"] / 1000, x["end_ms"] / 1000
        step = (b - a) / len(n)
        text.append(n)
        times.extend(a + step * (k + 0.5) for k in range(len(n)))
    return "".join(text), times
