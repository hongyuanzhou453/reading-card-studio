"""Terms scan: what each bank's own report terms say about redistribution and AI use.

For each of the top brokers, take the most recent English reports with a text layer (default 10 per broker),
read the first page and the last 10 pages, split into sentences and flag:
  ai_prohibit  - an AI term + a prohibition + a use verb in one sentence (e.g. "may not be used as an input to any AI application")
  ai_own_use   - the bank says AI tools may have been used to prepare or translate the report
  no_redistrib - may not be reproduced / redistributed / disclosed / forwarded, or not for distribution
Usage: /opt/anaconda3/bin/python3 scripts/library/terms_scan.py [--per-broker 10] [--brokers 24]
Writes content/private/library/terms_scan.json (flags per report and the shortest example sentence per broker and flag).
Prints counts per broker and a short (30-word) excerpt per flag so the classifier can be checked.
"""
from __future__ import annotations

import argparse
import collections
import re
import time
from multiprocessing import Pool

from libcommon import PRIVATE_DIR, language, load_meta, page_texts, pdf_path, write_json

AI_ACR = re.compile(r"\bA\.?I\.?(?![A-Za-z])")
AI_WORDS = re.compile(r"artificial intelligence|machine[- ]learning|large language models?|\bLLMs?\b|generative (?:AI|artificial)|\bGenAI\b|natural language processing|\bchatbots?\b", re.I)
PROHIBIT = re.compile(r"\b(?:may not|must not|shall not|cannot|can not|will not|should not|not (?:be )?permitted|prohibit\w*|forbidden|without (?:the )?(?:prior |express )*(?:written )?(?:consent|permission|authori[sz]ation|approval)|agree\w* not to|refrain from|restrict\w*|not to)\b", re.I)
USE = re.compile(r"\b(?:input\w*|upload\w*|ingest\w*|train\w*|fed|feed\w*|enter\w* into|load\w* into|incorporat\w*|use[ds]?|using|process\w*|scrap\w*|cop(?:y|ied|ying)|reproduc\w*|summari[sz]\w*|analy[sz]\w*)\b", re.I)
OWN_USE = re.compile(
    r"(?:may|might|could) (?:have been|be) used in (?:the )?(?:preparation|production|drafting|creation)"
    r"|\b(?:prepared|produced|drafted|translated|generated)\b[^.]{0,40}\b(?:with the (?:assistance|help|use|support) of|using|by means of)\b[^.]{0,30}(?:\bAI\b|artificial intelligence|machine translation|generative)", re.I)
DOC_REF = re.compile(r"\b(?:report|reports|document|documents|material|materials|publication|publications|research|content|contents|information)\b", re.I)
PROHIBIT_STRONG = re.compile(r"\b(?:may not|must not|shall not|cannot|can not|not (?:be )?permitted|prohibit\w*|agree\w* not to|without (?:the )?(?:prior |express )*(?:written )?(?:consent|permission))\b", re.I)
AI_USE_CTX = re.compile(r"\b(?:train\w*|fine-?tun\w*|finetun\w*|input\w*|upload\w*|ingest\w*|prompt\w*|develop\w*|feed\w*|in connection with)\b|\b(?:in|into|to) (?:any |an )?(?:third[- ]?party )?(?:AI|artificial intelligence|machine)", re.I)
REDIST_VERB = r"(?:reproduc|redistribut|re-distribut|retransmit|distribut|disclos|cop(?:y|ie)|forward|pass(?:ed)? on|transmit|publish|shar|circulat|resell|sold|sell)\w*"
NO_REDIST = re.compile(
    r"\b(?:may not|must not|shall not|is not to|are not to|cannot|can not|not to|agree\w* not to)\b(?:\s+\w+){0,6}?\s+" + REDIST_VERB
    + r"|\bnot for (?:re-?)?distribution\b|\bwithout (?:the )?(?:prior )?(?:express )?written (?:consent|permission)", re.I)
SPLIT = re.compile(r"(?<=[.;!?])\s+(?=[A-Z(\"“'‘])")


def sentences(text: str):
    text = re.sub(r"-\n(?=[a-z])", "", text)
    text = re.sub(r"\s+", " ", text)
    return [s.strip() for s in SPLIT.split(text) if 20 <= len(s.strip()) <= 1500]


def classify(sent: str):
    flags = set()
    ai = bool(AI_ACR.search(sent) or AI_WORDS.search(sent))
    if ai and PROHIBIT_STRONG.search(sent) and DOC_REF.search(sent) and AI_USE_CTX.search(sent):
        flags.add("ai_prohibit")
    elif ai and OWN_USE.search(sent):
        flags.add("ai_own_use")
    if NO_REDIST.search(sent):
        flags.add("no_redistrib")
    return flags


def score(sent: str) -> int:
    """Prefer sentences that address the reader about this document."""
    return (2 if re.search(r"\b(?:you|recipient|recipients|reader)\b", sent, re.I) else 0) + \
        (1 if re.search(r"\bthis (?:report|document|material|publication)\b|\bresearch\b", sent, re.I) else 0) - len(sent) / 1000


def scan(path):
    try:
        first, n = page_texts(path, [0, 1])
        if language("\n".join(first)) != "en":
            return None
        tail, _ = page_texts(path, list(range(-10, 0)))
        found = collections.defaultdict(list)
        for s in sentences("\n".join(tail)):
            for f in classify(s):
                found[f].append(s)
        return {"pages": n, "flags": {f: v[:3] for f, v in found.items()}}
    except Exception as e:  # noqa: BLE001
        return {"error": type(e).__name__}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-broker", type=int, default=10)
    ap.add_argument("--brokers", type=int, default=24)
    ap.add_argument("--max-tries", type=int, default=60)
    a = ap.parse_args()
    t0 = time.time()
    rows = [r for r in load_meta(("2026",)) if r.get("broker") and r.get("broker") != "未知券商"]
    top = [b for b, _ in collections.Counter(r["broker"] for r in rows).most_common(a.brokers)]
    result = {}
    with Pool(6) as pool:
        for b in top:
            cands = sorted((r for r in rows if r["broker"] == b), key=lambda r: r.get("date") or "", reverse=True)[: a.max_tries]
            picked = []
            for r, res in zip(cands, pool.imap(scan, [pdf_path(r) for r in cands], chunksize=2)):
                if res and "flags" in res:
                    picked.append({"filepath": r["filepath"], "date": r.get("date"), **res})
                if len(picked) >= a.per_broker:
                    break
            result[b] = picked
            c = collections.Counter(f for p in picked for f in p["flags"])
            print(f"{b}\tn={len(picked)}\tai_prohibit={c['ai_prohibit']}\tai_own_use={c['ai_own_use']}\tno_redistrib={c['no_redistrib']}", flush=True)
    examples = {}
    for b, picked in result.items():
        ex = {}
        for f in ("ai_prohibit", "ai_own_use", "no_redistrib"):
            sents = [s for p in picked for s in p["flags"].get(f, [])]
            if sents:
                ex[f] = max(sents, key=score)
        examples[b] = ex
    write_json(PRIVATE_DIR / "terms_scan.json", {"per_broker": result, "examples": examples})
    print("--- example excerpts (first 30 words) ---")
    for b, ex in examples.items():
        for f, s in ex.items():
            print(f"{b} | {f} | {' '.join(s.split()[:30])}")
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
