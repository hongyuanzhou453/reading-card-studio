#!/usr/bin/env python3
"""Transcribe 智润 lecture audio with Alibaba Cloud Model Studio (百炼 / DashScope): Qwen3-ASR or Fun-ASR.

Alternative to transcribe_gemini.py (D-024). Run from the English repo root with system python3:

    export DASHSCOPE_API_KEY=...     # 百炼 API key (Beijing region by default); never written to a file
    python3 -B scripts/views/transcribe_dashscope.py --ids ZR-MKT-10 --alt
    python3 -B scripts/views/transcribe_dashscope.py --priority P1 --limit 5
    python3 -B scripts/views/transcribe_dashscope.py --ids ZR-MU-01 --alt --model fun-asr

How it works: the audio (or --window span) is converted to mono 16 kHz MP3, uploaded to the free
百炼 temporary storage (oss:// URL valid 48 h, bound to the model and the account), submitted as an
asynchronous file-transcription task, polled until it finishes, and the sentence timestamps are
saved as zhirun-transcript/v1. Whole files go in one task (Qwen3-ASR-Flash-Filetrans accepts up
to 12 hours), so there are no chunk seams.

Models: qwen3-asr-flash-filetrans (default; ITN on, so numbers come out as digits), fun-asr or
paraformer-v2 (support --vocabulary-id hot words created in the 百炼 console).

The coding model inside Qwen Code ("qcode") cannot listen to audio; this script is how a Qwen
model does the transcription. Any agent (Gemini, Qwen Code) can run it.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import time
import uuid
from pathlib import Path

import tx_common as tx

HOSTS = {"cn": "https://dashscope.aliyuncs.com", "intl": "https://dashscope-intl.aliyuncs.com"}
MODELS = ("qwen3-asr-flash-filetrans", "fun-asr", "paraformer-v2")


def auth(key: str, oss: bool = False) -> dict:
    h = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if oss:
        h["X-DashScope-OssResourceResolve"] = "enable"
    return h


def multipart(fields: list[tuple[str, str]], file_field: str, file_name: str, data: bytes) -> tuple[bytes, str]:
    boundary = "----zr" + uuid.uuid4().hex
    out = bytearray()
    for k, v in fields:
        out += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    out += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{file_name}\"\r\n"
            f"Content-Type: audio/mpeg\r\n\r\n").encode()
    out += data + f"\r\n--{boundary}--\r\n".encode()
    return bytes(out), f"multipart/form-data; boundary={boundary}"


def upload_temp(host: str, key: str, model: str, path: Path) -> str:
    """Upload to 百炼 temporary storage and return the oss:// URL (valid 48 h)."""
    _, _, pol = tx.http("GET", f"{host}/api/v1/uploads?action=getPolicy&model={model}", headers=auth(key), timeout=60)
    d = pol.get("data") or {}
    if not d.get("upload_host"):
        raise RuntimeError(f"getPolicy failed: {json.dumps(pol, ensure_ascii=False)[:300]}")
    if d.get("max_file_size_mb") and path.stat().st_size > float(d["max_file_size_mb"]) * 1024 * 1024:
        raise RuntimeError(f"{path.name} is larger than {d['max_file_size_mb']} MB allowed for {model}")
    obj = f"{d['upload_dir']}/{path.name}"
    fields = [("OSSAccessKeyId", d["oss_access_key_id"]), ("Signature", d["signature"]), ("policy", d["policy"]),
              ("x-oss-object-acl", d.get("x_oss_object_acl", "private")),
              ("x-oss-forbid-overwrite", d.get("x_oss_forbid_overwrite", "true")), ("key", obj),
              ("success_action_status", "200")]
    body, ctype = multipart(fields, "file", path.name, path.read_bytes())
    tx.http("POST", d["upload_host"], data=body, headers={"Content-Type": ctype}, timeout=900, retries=2, raw=True)
    return f"oss://{obj}"


def submit(host: str, key: str, model: str, url: str, vocabulary_id: str | None) -> str:
    if model == "qwen3-asr-flash-filetrans":
        body = {"model": model, "input": {"file_url": url},
                "parameters": {"channel_id": [0], "enable_itn": True, "enable_words": False}}
    else:
        params = {"channel_id": [0], "language_hints": ["zh", "en"]}
        if vocabulary_id:
            params["vocabulary_id"] = vocabulary_id
        body = {"model": model, "input": {"file_urls": [url]}, "parameters": params}
    h = auth(key, oss=url.startswith("oss://"))
    h["X-DashScope-Async"] = "enable"
    _, _, r = tx.http("POST", f"{host}/api/v1/services/audio/asr/transcription", headers=h,
                      data=json.dumps(body).encode(), timeout=120)
    tid = (r.get("output") or {}).get("task_id")
    if not tid:
        raise RuntimeError(f"no task_id: {json.dumps(r, ensure_ascii=False)[:300]}")
    return tid


def wait(host: str, key: str, task_id: str, timeout_s: float) -> dict:
    t0, delay = time.time(), 5
    while time.time() - t0 < timeout_s:
        _, _, r = tx.http("GET", f"{host}/api/v1/tasks/{task_id}", headers=auth(key), timeout=60)
        out = r.get("output") or {}
        st = out.get("task_status")
        if st == "SUCCEEDED":
            return out
        if st in ("FAILED", "CANCELED", "UNKNOWN"):
            raise RuntimeError(f"task {st}: {json.dumps(out, ensure_ascii=False)[:400]}")
        time.sleep(delay)
        delay = min(30, delay + 5)
    raise RuntimeError(f"task {task_id} still running after {timeout_s:.0f} s (rerun later with --task-id)")


def result_urls(out: dict) -> list[str]:
    res = out.get("result")
    if isinstance(res, dict) and res.get("transcription_url"):
        return [res["transcription_url"]]
    urls = []
    for x in out.get("results") or []:
        if x.get("subtask_status", "SUCCEEDED") != "SUCCEEDED":
            raise RuntimeError(f"subtask failed: {json.dumps(x, ensure_ascii=False)[:300]}")
        if x.get("transcription_url"):
            urls.append(x["transcription_url"])
    if not urls:
        raise RuntimeError(f"no transcription_url in task output: {json.dumps(out, ensure_ascii=False)[:300]}")
    return urls


def parse_result(doc: dict) -> list[dict]:
    """百炼 result file (transcripts[].sentences[] with begin_time/end_time in ms) -> sentences."""
    out = []
    for tr in doc.get("transcripts") or []:
        if tr.get("channel_id", 0) != 0:
            continue
        for s in tr.get("sentences") or []:
            text = (s.get("text") or "").strip()
            a, b = int(s.get("begin_time", 0)), int(s.get("end_time", 0))
            if text and b > a:
                out.append({"start_ms": a, "end_ms": b, "text": text})
    if not out:
        raise RuntimeError("result file has no sentences")
    return out


def run_item(item: dict, a: argparse.Namespace, root: Path, key: str) -> tuple[Path, dict]:
    tag = f"dashscope:{a.model}"
    dst = tx.output_path(item["id"], tag, a.alt, a.out_dir)
    if dst.exists() and not a.redo:
        raise FileExistsError(f"{dst} exists (use --redo, or --alt for a comparison copy)")
    host = HOSTS[a.region]
    cache = tx.WORK / "dashscope" / item["id"]
    cache.mkdir(parents=True, exist_ok=True)
    dur = float(item["duration_s"] or 0)
    t0, t1 = (a.window[0], min(a.window[1], dur)) if a.window else (0.0, dur)
    raw = cache / f"{a.model}-{int(t0 * 1000)}-{int(t1 * 1000)}.json"
    started = time.time()
    if raw.exists() and not a.redo:
        doc = json.loads(raw.read_text(encoding="utf-8"))
    else:
        task_id = a.task_id
        if not task_id:
            src = tx.audio_source(root, item, verify=not a.no_verify)
            with tempfile.TemporaryDirectory(prefix="zr_ds_") as td:
                mp3 = tx.extract(src, Path(td) / f"{item['id']}.mp3", t0 or None, (t1 - t0) if a.window else None)
                url = upload_temp(host, key, a.model, mp3)
            task_id = submit(host, key, a.model, url, a.vocabulary_id)
            print(f"   task {task_id} submitted")
        out = wait(host, key, task_id, a.timeout)
        doc = {"task_id": task_id, "results": []}
        for u in result_urls(out):
            _, _, r = tx.http("GET", u, timeout=120)
            doc["results"].append(r)
        tx.write_json(raw, doc)
    sents = []
    for r in doc["results"]:
        sents += parse_result(r)
    if a.window and t0:
        for s in sents:
            s["start_ms"] += int(t0 * 1000)
            s["end_ms"] += int(t0 * 1000)
    sents = tx.renumber(sents)
    out = tx.base_record(item, tag)
    out.update({
        "engine": {"provider": "aliyun-dashscope", "engine": "filetrans", "model": a.model, "region": a.region,
                   "itn": a.model == "qwen3-asr-flash-filetrans", "vocabulary_id": a.vocabulary_id,
                   "task_id": doc.get("task_id")},
        "timing": "sentence",
        "hotwords": None,
        "window": [t0, t1] if a.window else None,
        "created_at": tx.now_iso(),
        "runtime_s": round(time.time() - started, 1),
        "text_chars": sum(len(x["text"]) for x in sents),
        "sentences": sents,
    })
    tx.write_json(dst, out)
    return dst, out


def main() -> int:
    tx.require_repo_root()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ids", default="")
    ap.add_argument("--priority", default="P1")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--model", default=MODELS[0], choices=MODELS)
    ap.add_argument("--region", default="cn", choices=tuple(HOSTS))
    ap.add_argument("--vocabulary-id", default=None, help="hot-word list id (fun-asr / paraformer-v2 only)")
    ap.add_argument("--window", nargs=2, type=float, metavar=("START_S", "END_S"))
    ap.add_argument("--task-id", default=None, help="resume waiting for an already submitted task (one id)")
    ap.add_argument("--timeout", type=float, default=3600, help="seconds to wait for one task")
    ap.add_argument("--alt", action="store_true")
    ap.add_argument("--out-dir", default=None)
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--no-verify", action="store_true")
    ap.add_argument("--zhirun-root", default=None)
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    tx.use_out_dir(a.out_dir)
    if a.status:
        tx.status()
        return 0
    if a.window and not (a.alt or a.out_dir):
        sys.exit("--window makes a partial transcript: add --alt or --out-dir")
    if a.vocabulary_id and a.model == "qwen3-asr-flash-filetrans":
        sys.exit("--vocabulary-id works with fun-asr / paraformer-v2 only")
    manifest = tx.load_manifest()
    todo = tx.select(manifest, a.ids, a.priority, a.limit, a.redo)
    if a.task_id and len(todo) != 1:
        sys.exit("--task-id needs exactly one id")
    minutes = sum(((min(a.window[1], i["duration_s"] or 0) - a.window[0]) if a.window else (i["duration_s"] or 0))
                  for i in todo) / 60
    print(f"{len(todo)} file(s), {minutes:.0f} audio minutes; model {a.model} ({a.region})")
    if a.dry_run or not todo:
        for i in todo:
            print(" ", i["id"], f"{(i['duration_s'] or 0) / 60:.1f} min")
        return 0
    key = tx.api_key("DASHSCOPE_API_KEY")
    if not key:
        print("no API key: export DASHSCOPE_API_KEY (百炼) in this terminal first", file=sys.stderr)
        return 2
    root = tx.zhirun_root(manifest, a.zhirun_root)
    if not root.exists() and not a.task_id:
        print(f"智润 folder not found: {root}", file=sys.stderr)
        return 2
    failures = 0
    for n, item in enumerate(todo, 1):
        rec = {"id": item["id"], "engine": f"dashscope:{a.model}", "started": tx.now_iso(), "window": a.window}
        print(f"[{n}/{len(todo)}] {item['id']} ({(item['duration_s'] or 0) / 60:.0f} min)")
        dst = tx.output_path(item["id"], f"dashscope:{a.model}", a.alt, a.out_dir)
        if dst.exists() and not a.redo:
            print(f"   skip: {dst} already exists (--redo to replace)")
            continue
        try:
            dst, out = run_item(item, a, root, key)
            rec.update(ok=True, out=str(dst), sentences=len(out["sentences"]), runtime_s=out["runtime_s"],
                       model_tag=out["model_tag"])
            print(f"   ok: {len(out['sentences'])} sentences -> {dst}")
        except Exception as e:
            failures += 1
            rec.update(ok=False, error=f"{type(e).__name__}: {e}"[:400])
            print(f"   FAILED: {rec['error']}", file=sys.stderr)
            if re.search(r"HTTP (400|401|403|404)\b", str(e)):
                tx.append_log(rec)
                print("stopping: this error will repeat for every file (key, permission, model or request "
                      "format).", file=sys.stderr)
                return 2
        tx.append_log(rec)
    print(f"done; failures: {failures}. Next: python3 -B scripts/views/check_transcripts.py" + (" --alt" if a.alt else ""))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
