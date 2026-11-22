#!/usr/bin/env python3
"""Transcribe 智润 lecture audio with Google Gemini in the cloud (D-024: no ASR on the Mac).

Run from the English repo root with the system python3 (standard library + ffmpeg only):

    export GEMINI_API_KEY=...        # or GOOGLE_API_KEY; never written to any file
    python3 -B scripts/views/transcribe_gemini.py --status
    python3 -B scripts/views/transcribe_gemini.py --ids ZR-MKT-10 --alt          # pilot against gold
    python3 -B scripts/views/transcribe_gemini.py --priority P1 --limit 5        # batch
    python3 -B scripts/views/transcribe_gemini.py --ids ZR-MU-01 --alt --window 0 600

Engines
  transcribe  gemini-3.5-transcribe, the dedicated speech-to-text model: word timestamps,
              VERBATIM mode, 20-minute chunks cut at pauses (the model allows 30 minutes
              with word timestamps). Default and preferred.
  prompt      a general Gemini model asked for timed sentences as JSON (5-minute chunks).
              Timestamps come from the language model and drift more; use only when the
              transcribe model is unavailable.
  cli         same prompt through the local `gemini` command (Gemini CLI login, no API key);
              5-minute chunks. Experimental: run the pilot first.

Output: content/private/views/transcripts/<id>.json (zhirun-transcript/v1). With --alt the
file goes to transcripts/alt/<id>.<tag>.json instead, so a gold transcript is never replaced.
Raw API responses are cached in tmp/views/gemini/<id>/ (gitignored) and reused on reruns.
Each run appends a line to content/private/views/asr_log.jsonl. The 智润 folder is only read.

Privacy: free-tier Gemini API traffic may be used by Google to improve its products; 智润 is a
paid course (R0z), so use a key from a billed project. Cost of the transcribe model is about
US$0.005 per audio minute (pricing page, 2026-10): P1 (49 h) is about US$15, all 109 h about $33.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import tx_common as tx

BASE = "https://generativelanguage.googleapis.com"
DEFAULT_MODEL = {"transcribe": "gemini-3.5-transcribe", "prompt": "gemini-3.8-flash", "cli": ""}
DEFAULT_CHUNK_S = {"transcribe": 1200, "prompt": 300, "cli": 300}
MAX_CHUNK_S = {"transcribe": 1740, "prompt": 900, "cli": 900}
USD_PER_MIN = {"transcribe": 0.005}
FATAL = re.compile(r"HTTP (400|401|403|404)\b")

PROMPT = ("请逐字转写这段普通话财经讲座音频（时长 {dur:.0f} 秒）。夹杂的英文术语、公司名、股票代码按原样写英文，"
          "不要翻译；保留口头语和重复，不要总结、改写或省略。按自然句切分，每句给出相对本段音频开头的开始和结束时间"
          "（秒，保留一位小数）。只输出 JSON 数组，每项形如 {{\"start\": 12.3, \"end\": 15.8, \"text\": \"……\"}}，"
          "不要输出其他文字。可能出现的专有名词：{terms}")
SCHEMA_JSON = {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
    "start": {"type": "NUMBER"}, "end": {"type": "NUMBER"}, "text": {"type": "STRING"}},
    "required": ["start", "end", "text"]}}


# ---------------------------------------------------------------- Gemini API

def headers(key: str) -> dict:
    return {"x-goog-api-key": key, "Content-Type": "application/json"}


def upload(path: Path, key: str, mime: str = "audio/mp3") -> dict:
    size = path.stat().st_size
    _, h, _ = tx.http("POST", f"{BASE}/upload/v1beta/files", data=json.dumps({"file": {"display_name": path.name}}).encode(),
                      headers={"x-goog-api-key": key, "X-Goog-Upload-Protocol": "resumable",
                               "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": str(size),
                               "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json"},
                      timeout=120, raw=True)
    url = {k.lower(): v for k, v in h.items()}.get("x-goog-upload-url")
    if not url:
        raise RuntimeError("Files API did not return an upload URL")
    _, _, body = tx.http("POST", url, data=path.read_bytes(), timeout=900, retries=2,
                         headers={"Content-Length": str(size), "X-Goog-Upload-Offset": "0",
                                  "X-Goog-Upload-Command": "upload, finalize"})
    info = body.get("file", body)
    for _ in range(60):
        if info.get("state") in (None, "ACTIVE"):
            return info
        if info.get("state") == "FAILED":
            raise RuntimeError(f"file processing failed: {info.get('error')}")
        time.sleep(2)
        _, _, info = tx.http("GET", f"{BASE}/v1beta/{info['name']}", headers=headers(key), timeout=60)
    raise RuntimeError("uploaded file did not become ACTIVE in 2 minutes")


def delete_remote(info: dict, key: str) -> None:
    try:
        tx.http("DELETE", f"{BASE}/v1beta/{info['name']}", headers=headers(key), timeout=60, retries=1, raw=True)
    except Exception as e:  # files expire after 48 h anyway
        print(f"   (could not delete uploaded file {info.get('name')}: {e})", file=sys.stderr)


def generate(model: str, body: dict, key: str) -> dict:
    _, _, resp = tx.http("POST", f"{BASE}/v1beta/models/{model}:generateContent", headers=headers(key),
                         data=json.dumps(body).encode(), timeout=1200)
    return resp


def interactions(model: str, info: dict, lang: str, key: str) -> dict:
    """Same request through the Interactions API (the newer documented surface)."""
    cfg = {"mode": {"type": "verbatim", "timestamp_granularities": ["word"]}}
    if lang != "auto":
        cfg["language_codes"] = [lang]
    body = {"model": model, "input": [{"type": "audio", "uri": info["uri"], "mime_type": info.get("mimeType") or "audio/mp3"}],
            "generation_config": {"transcription_config": cfg}}
    _, _, resp = tx.http("POST", f"{BASE}/v1beta/interactions", headers=headers(key), data=json.dumps(body).encode(),
                         timeout=1200)
    for _ in range(240):  # long jobs may come back unfinished: poll until done (20 min)
        if resp.get("status") not in ("in_progress", "queued", "running", "pending") or not resp.get("id"):
            break
        time.sleep(5)
        _, _, resp = tx.http("GET", f"{BASE}/v1beta/interactions/{resp['id']}", headers=headers(key), timeout=120)
    resp["_api"] = "interactions"
    return resp


def call_api(engine: str, model: str, mp3: Path, key: str, lang: str, terms: list[str], dur_s: float,
             keep_remote: bool, api: str = "auto") -> dict:
    info = upload(mp3, key)
    try:
        part = {"fileData": {"fileUri": info["uri"], "mimeType": info.get("mimeType") or "audio/mp3"}}
        if engine == "transcribe":
            if api in ("auto", "generate"):
                cfg = {"wordTimestamp": True, "mode": "VERBATIM"}
                if lang != "auto":
                    cfg["languageCodes"] = [lang]
                body = {"contents": [{"parts": [part]}], "generationConfig": {"audioTranscriptionConfig": cfg}}
                try:
                    resp = generate(model, body, key)
                    resp["_api"] = "generateContent"
                    return resp
                except RuntimeError as e:
                    if api == "generate" or not re.search(r"HTTP (400|404)", str(e)):
                        raise
                    print(f"   generateContent refused ({str(e)[:120]}); trying the Interactions API", file=sys.stderr)
            return interactions(model, info, lang, key)
        body = {"contents": [{"parts": [{"text": PROMPT.format(dur=dur_s, terms="、".join(terms))}, part]}],
                "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA_JSON,
                                     "temperature": 0}}
        return generate(model, body, key)
    finally:
        if not keep_remote:
            delete_remote(info, key)


def call_cli(model: str, mp3: Path, terms: list[str], dur_s: float) -> dict:
    exe = shutil.which("gemini")
    if not exe:
        raise RuntimeError("`gemini` command not found (Gemini CLI)")
    prompt = PROMPT.format(dur=dur_s, terms="、".join(terms)) + f" @{mp3.name}"
    cmd = [exe, "-p", prompt, "--output-format", "json"] + (["-m", model] if model else [])
    p = subprocess.run(cmd, cwd=mp3.parent, capture_output=True, text=True, timeout=900)
    if p.returncode != 0:
        raise RuntimeError(f"gemini CLI exit {p.returncode}: {(p.stderr or p.stdout)[-800:]}")
    out = p.stdout.strip()
    try:
        out = json.loads(out).get("response", out)
    except Exception:
        pass
    return {"cli_text": out}


# ---------------------------------------------------------------- parsing

def secs_to_ms(v) -> int:
    if v is None:
        return 0
    if isinstance(v, (int, float)):
        return int(round(float(v) * 1000))
    if isinstance(v, dict):
        return int(int(v.get("seconds", 0)) * 1000 + int(v.get("nanos", 0)) / 1e6)
    return int(round(float(str(v).rstrip("s")) * 1000))


def _walk(obj, words: list, texts: list) -> None:
    if isinstance(obj, dict):
        start = obj.get("startOffset", obj.get("start_offset"))
        if start is not None and ("word" in obj or "text" in obj):
            t = obj.get("word") if obj.get("word") is not None else obj.get("text", "")
            a = secs_to_ms(start)
            b = secs_to_ms(obj.get("endOffset", obj.get("end_offset"))) or a
            words.append({"text": t, "start_ms": a, "end_ms": max(a, b)})
            return
        if isinstance(obj.get("text"), str):
            texts.append(obj["text"])
        for k, v in obj.items():
            if k not in ("text", "usageMetadata", "promptFeedback", "usage"):
                _walk(v, words, texts)
    elif isinstance(obj, list):
        for v in obj:
            _walk(v, words, texts)


def parse_transcribe(resp: dict) -> list[dict]:
    """Word-timestamp response (generateContent or Interactions API) -> sentences relative to the chunk."""
    if "candidates" in resp:
        cands = resp.get("candidates") or []
        if not cands:
            raise RuntimeError(f"no candidates in response: {json.dumps(resp.get('promptFeedback'), ensure_ascii=False)[:300]}")
        if cands[0].get("finishReason") not in (None, "STOP", "FINISH_REASON_UNSPECIFIED"):
            raise RuntimeError(f"finishReason {cands[0].get('finishReason')} (chunk too long or blocked)")
        body = cands[0].get("content") or {}
    else:
        if resp.get("status") in ("failed", "cancelled", "incomplete"):
            raise RuntimeError(f"interaction {resp.get('status')}: {json.dumps(resp.get('error'), ensure_ascii=False)[:300]}")
        body = {k: v for k, v in resp.items() if k in ("steps", "outputs", "output", "content")}
    words, texts = [], []
    _walk(body, words, texts)
    if not words:
        raise RuntimeError("response has no word timestamps (model or timestamp option not supported?)")
    words.sort(key=lambda w: w["start_ms"])
    return tx.words_to_sentences(tx.attach_punct(words, "".join(texts)))


def json_array(text: str) -> list:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    i, j = text.find("["), text.rfind("]")
    if i < 0 or j < i:
        raise RuntimeError(f"no JSON array in model output: {text[:200]!r}")
    return json.loads(text[i:j + 1])


def parse_segments(resp: dict, dur_s: float) -> list[dict]:
    """Timed-sentence JSON from a general model (API or CLI) -> sentences relative to the chunk."""
    if "cli_text" in resp:
        text = resp["cli_text"]
    else:
        cands = resp.get("candidates") or []
        if not cands:
            raise RuntimeError("no candidates in response")
        if cands[0].get("finishReason") not in (None, "STOP"):
            raise RuntimeError(f"finishReason {cands[0].get('finishReason')}")
        text = "".join(p.get("text", "") for p in (cands[0].get("content") or {}).get("parts") or [])
    out = []
    for x in json_array(text):
        try:
            a, b, t = float(x["start"]), float(x["end"]), str(x["text"]).strip()
        except Exception:
            continue
        if not t or b <= a or a < 0 or b > dur_s + 5:
            continue
        out.append({"start_ms": int(a * 1000), "end_ms": int(b * 1000), "text": t})
    if not out:
        raise RuntimeError("model returned no usable timed sentences")
    return out


def usage_of(resp: dict) -> dict:
    u = resp.get("usageMetadata") or {}
    if u:
        return {"input_tokens": u.get("promptTokenCount", 0), "output_tokens": u.get("candidatesTokenCount", 0)}
    u = resp.get("usage") or {}
    return {"input_tokens": u.get("total_input_tokens", u.get("input_tokens", 0)),
            "output_tokens": u.get("total_output_tokens", u.get("output_tokens", 0))}


# ---------------------------------------------------------------- one item

def tag_for(a: argparse.Namespace) -> str:
    return {"transcribe": f"gemini:{a.model}", "prompt": f"gemini:prompt:{a.model}",
            "cli": f"gemini:cli:{a.model or 'default'}"}[a.engine]


def run_item(item: dict, a: argparse.Namespace, root: Path, key: str | None) -> tuple[Path, dict]:
    engine, model = a.engine, a.model
    tag = tag_for(a)
    dst = tx.output_path(item["id"], tag, a.alt, a.out_dir)
    if dst.exists() and not a.redo:
        raise FileExistsError(f"{dst} exists (use --redo, or --alt for a comparison copy)")
    src = tx.audio_source(root, item, verify=not a.no_verify)
    dur = float(item["duration_s"] or 0)
    t0, t1 = (a.window[0], min(a.window[1], dur)) if a.window else (0.0, dur)
    cache = tx.WORK / "gemini" / item["id"]
    cache.mkdir(parents=True, exist_ok=True)
    pfile = cache / "pauses.json"
    if pfile.exists() and json.loads(pfile.read_text())["fingerprint"] == item["fingerprint"]:
        pauses = [tuple(p) for p in json.loads(pfile.read_text())["pauses"]]
    else:
        pauses = tx.silences(src)
        tx.write_json(pfile, {"fingerprint": item["fingerprint"], "pauses": pauses})
    spans = []
    for s0, e0 in tx.plan_chunks(t0, t1, a.chunk_s, pauses):  # a merged tail can make a span too long
        n = int((e0 - s0) // MAX_CHUNK_S[engine]) + 1
        spans += [(s0 + (e0 - s0) * j / n, s0 + (e0 - s0) * (j + 1) / n) for j in range(n)]
    terms = tx.hotwords(item)
    sentences, chunks, usage, t_start = [], [], {"input_tokens": 0, "output_tokens": 0}, time.time()
    slug = re.sub(r"[^A-Za-z0-9.]+", "-", f"{engine}-{model or 'default'}")
    apis = ""
    with tempfile.TemporaryDirectory(prefix="zr_gem_") as td:
        for k, (s, e) in enumerate(spans):
            raw = cache / f"{slug}-{int(s * 1000)}-{int(e * 1000)}.json"
            if raw.exists() and not a.redo:
                resp = json.loads(raw.read_text(encoding="utf-8"))
            else:
                mp3 = tx.extract(src, Path(td) / f"chunk{k:02d}.mp3", s, e - s)
                if engine == "cli":
                    resp = call_cli(model, mp3, terms, e - s)
                else:
                    resp = call_api(engine, model, mp3, key, a.lang, terms, e - s, a.keep_remote, a.api)
                tx.write_json(raw, resp)
            if resp.get("_api"):
                apis = resp["_api"]
            part = parse_transcribe(resp) if engine == "transcribe" else parse_segments(resp, e - s)
            limit = int((e - s) * 1000) + 2000
            part = [x for x in part if x["start_ms"] < limit]
            for x in part:
                x["start_ms"] += int(s * 1000)
                x["end_ms"] = min(int(s * 1000) + limit, x["end_ms"] + int(s * 1000))
            u = usage_of(resp)
            usage = {k2: usage[k2] + u[k2] for k2 in usage}
            chunks.append({"k": k, "start_ms": int(s * 1000), "end_ms": int(e * 1000), "sentences": len(part)})
            sentences += part
            print(f"   chunk {k + 1}/{len(spans)} {s / 60:.1f}-{e / 60:.1f} min: {len(part)} sentences")
    sents = tx.renumber(sentences)
    out = tx.base_record(item, tag)
    out.update({
        "engine": {"provider": "gemini-cli" if engine == "cli" else "google-gemini-api", "engine": engine,
                   "model": model or "default", "language": a.lang, "mode": "VERBATIM", "api": apis or None,
                   "word_timestamps": engine == "transcribe", "chunk_s": a.chunk_s},
        "timing": "word" if engine == "transcribe" else "segment-llm",
        "hotwords": None if engine == "transcribe" else " ".join(terms),
        "window": [t0, t1] if a.window else None,
        "chunks": chunks,
        "usage": usage,
        "created_at": tx.now_iso(),
        "runtime_s": round(time.time() - t_start, 1),
        "text_chars": sum(len(x["text"]) for x in sents),
        "sentences": sents,
    })
    tx.write_json(dst, out)
    return dst, out


def main() -> int:
    tx.require_repo_root()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ids", default="", help="comma list of manifest ids")
    ap.add_argument("--priority", default="P1", help="comma list of P1,P2,P3 (ignored with --ids)")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--engine", default="transcribe", choices=("transcribe", "prompt", "cli"))
    ap.add_argument("--model", default=None, help="model id (default depends on the engine)")
    ap.add_argument("--chunk-s", type=float, default=None, help="chunk length in seconds")
    ap.add_argument("--lang", default="auto", help="BCP-47 code such as cmn-Hans-CN, or auto (code-switching)")
    ap.add_argument("--api", default="auto", choices=("auto", "generate", "interactions"),
                    help="transcribe engine: generateContent, the Interactions API, or auto (first, then second)")
    ap.add_argument("--window", nargs=2, type=float, metavar=("START_S", "END_S"), help="only this span (pilots)")
    ap.add_argument("--alt", action="store_true", help="write to transcripts/alt/ (comparison copy)")
    ap.add_argument("--out-dir", default=None)
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--keep-remote", action="store_true", help="do not delete uploaded audio from the Files API")
    ap.add_argument("--no-verify", action="store_true", help="skip the audio fingerprint check")
    ap.add_argument("--zhirun-root", default=None)
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    tx.use_out_dir(a.out_dir)
    if a.status:
        tx.status()
        return 0
    a.model = a.model if a.model is not None else DEFAULT_MODEL[a.engine]
    a.chunk_s = a.chunk_s or DEFAULT_CHUNK_S[a.engine]
    if a.chunk_s > MAX_CHUNK_S[a.engine]:
        sys.exit(f"--chunk-s {a.chunk_s:.0f} is above the {MAX_CHUNK_S[a.engine]} s limit for the {a.engine} engine")
    if a.window and not (a.alt or a.out_dir):
        sys.exit("--window makes a partial transcript: add --alt or --out-dir")

    manifest = tx.load_manifest()
    todo = tx.select(manifest, a.ids, a.priority, a.limit, a.redo)
    minutes = sum(((min(a.window[1], i["duration_s"] or 0) - a.window[0]) if a.window else (i["duration_s"] or 0))
                  for i in todo) / 60
    cost = f", about US${minutes * USD_PER_MIN[a.engine]:.2f}" if a.engine in USD_PER_MIN else ""
    print(f"{len(todo)} file(s), {minutes:.0f} audio minutes{cost}; engine {a.engine} {a.model or '(CLI default)'}")
    if a.dry_run or not todo:
        for i in todo:
            print(" ", i["id"], f"{(i['duration_s'] or 0) / 60:.1f} min", i["audio_rel"][:60])
        return 0
    key = None
    if a.engine != "cli":
        key = tx.api_key("GEMINI_API_KEY", "GOOGLE_API_KEY")
        if not key:
            print("no API key: export GEMINI_API_KEY (or GOOGLE_API_KEY) in this terminal first; "
                  "or use --engine cli with a logged-in Gemini CLI", file=sys.stderr)
            return 2
    root = tx.zhirun_root(manifest, a.zhirun_root)
    if not root.exists():
        print(f"智润 folder not found: {root}", file=sys.stderr)
        return 2
    failures = 0
    for n, item in enumerate(todo, 1):
        rec = {"id": item["id"], "engine": f"gemini:{a.engine}", "model": a.model or "default",
               "started": tx.now_iso(), "window": a.window}
        span = f"{a.window[0] / 60:.1f}-{a.window[1] / 60:.1f} of " if a.window else ""
        print(f"[{n}/{len(todo)}] {item['id']} ({span}{(item['duration_s'] or 0) / 60:.0f} min)")
        dst = tx.output_path(item["id"], tag_for(a), a.alt, a.out_dir)
        if dst.exists() and not a.redo:
            print(f"   skip: {dst} already exists (--redo to replace)")
            continue
        try:
            dst, out = run_item(item, a, root, key)
            rec.update(ok=True, out=str(dst), sentences=len(out["sentences"]), runtime_s=out["runtime_s"],
                       usage=out["usage"], model_tag=out["model_tag"])
            print(f"   ok: {len(out['sentences'])} sentences -> {dst}")
        except Exception as e:  # keep going; the log records the failure
            failures += 1
            rec.update(ok=False, error=f"{type(e).__name__}: {e}"[:400])
            print(f"   FAILED: {rec['error']}", file=sys.stderr)
            if FATAL.search(str(e)):
                tx.append_log(rec)
                print("stopping: this error will repeat for every file (key, permission, model or request "
                      "format). Nothing else was sent.", file=sys.stderr)
                return 2
        tx.append_log(rec)
    print(f"done; failures: {failures}. Next: python3 -B scripts/views/check_transcripts.py"
          + (" --alt" if a.alt else ""))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
