#!/usr/bin/env python3
"""Copy an approved plan; resumable byte copies, never SQLite on the source."""

import argparse
import fcntl
import hashlib
import os
from pathlib import Path

from migrate_common import (BLOCK, MigrationError, SourceChanged, check_volume,
                            cli_error, inventory, json_read, json_write,
                            load_plan, matches, plan_id, sha256, signature,
                            source_metadata, timestamp, tree_path, volume_info)


def stage_file(source, stage, item, *, restart=False, progress=None):
    """Resume only after comparing the entire existing prefix with source bytes."""
    before = source_metadata(source, item)
    state = stage.with_suffix(".json")
    resume = 0
    if stage.is_symlink():
        raise MigrationError("Unexpected staging symlink: " + str(stage))
    if item["kind"] == "symlink":
        if os.path.lexists(stage):
            raise MigrationError("Symlink staging collision")
        os.symlink(item["link_target"], stage)
        if signature(source) != before:
            raise SourceChanged("Source symlink changed: " + item["path"])
        return before, 0
    if stage.exists() and not stage.is_file():
        raise MigrationError("Unexpected staging type")
    if (not restart and stage.exists() and state.exists()
            and json_read(state).get("source_signature") == before):
        resume = stage.stat().st_size
        if resume > item["bytes"]:
            resume = 0
    digest = hashlib.sha256()
    with source.open("rb") as src:
        if resume:
            with stage.open("rb") as old:
                left = resume
                while left:
                    block = src.read(min(BLOCK, left))
                    if not block or block != old.read(len(block)):
                        raise MigrationError("Resume prefix corrupted: " + item["path"]
                                             + "; use a fresh target/plan")
                    digest.update(block)
                    left -= len(block)
        else:
            src.seek(0)
        json_write(state, {"source_signature": before})
        with stage.open("ab" if resume else "wb") as dst:
            offset = resume
            for block in iter(lambda: src.read(BLOCK), b""):
                dst.write(block)
                offset += len(block)
                digest.update(block)
                if progress:
                    progress(item["path"], offset)
            dst.flush()
            os.fsync(dst.fileno())
    if signature(source) != before:
        raise SourceChanged("Source changed while copying: " + item["path"])
    if stage.stat().st_size != item["bytes"] or digest.hexdigest() != item["sha256"]:
        raise MigrationError("Manifest size/SHA256 mismatch: " + item["path"])
    # Hash destination independently; the streaming hash above is of source reads.
    if not matches(stage, item):
        raise MigrationError("Destination size/SHA256 mismatch: " + item["path"])
    os.utime(stage, ns=(before["mtime_ns"], before["mtime_ns"]))
    return before, resume


def verify_source_group(source, items, before):
    for item in items:
        path = tree_path(source, item["path"])
        if signature(path) != before[item["path"]] or not matches(path, item):
            raise SourceChanged("Database source unit changed: " + item["path"])
    # Catch changes to an earlier file while a later file was being hashed.
    if any(signature(tree_path(source, i["path"])) != before[i["path"]] for i in items):
        raise SourceChanged("Database source unit changed during final hashing")


def copy_unit(unit, files, source, target, work, *, retries, progress, events):
    items = [files[p] for p in unit["paths"]]
    is_db = unit["kind"] == "database"
    for attempt in range(retries + 1 if is_db else 1):
        before = {i["path"]: source_metadata(tree_path(source, i["path"]), i) for i in items}
        restart = bool(attempt)
        if is_db:
            unit_state = work / ("database-unit-%d.json" % items[0]["index"])
            if unit_state.exists() and json_read(unit_state).get("snapshot") != before:
                restart = True
                events.append({"event": "database_unit_restart", "attempt": attempt + 1,
                               "paths": unit["paths"], "reason": "source snapshot changed since interruption"})
                if any(os.path.lexists(tree_path(target, i["path"])) for i in items):
                    raise MigrationError("Source changed during interrupted DB promotion; use a fresh target")
            json_write(unit_state, {"snapshot": before})
        try:
            # A DB retry always recopies *every* member, without reusing prefixes.
            for item in items:
                dest = tree_path(target, item["path"])
                if os.path.lexists(dest):
                    if not matches(dest, item):
                        raise MigrationError("Existing target differs; refusing overwrite: " + str(dest))
                    continue
                stage = work / (str(item["index"]) + ".part")
                if item["kind"] == "symlink" and os.path.lexists(stage):
                    if not matches(stage, item):
                        raise MigrationError("Staged symlink differs")
                else:
                    _, resumed = stage_file(tree_path(source, item["path"]), stage, item,
                                            restart=restart, progress=progress)
                    if resumed:
                        events.append({"event": "resumed", "path": item["path"], "bytes": resumed})
            if is_db:
                verify_source_group(source, items, before)
            elif signature(tree_path(source, items[0]["path"])) != before[items[0]["path"]]:
                raise SourceChanged("Source changed: " + items[0]["path"])
            # Promote only after all three DB members have passed both checks.
            for item in items:
                dest = tree_path(target, item["path"])
                if not os.path.lexists(dest):
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    os.rename(work / (str(item["index"]) + ".part"), dest)
            return before
        except (MigrationError, OSError) as exc:
            changed = isinstance(exc, (SourceChanged, FileNotFoundError))
            if is_db and not changed:
                try:
                    changed = any(signature(tree_path(source, i["path"])) != before[i["path"]]
                                  for i in items)
                except FileNotFoundError:
                    changed = True
            if not is_db or not changed:
                raise
            events.append({"event": "database_unit_restart", "attempt": attempt + 1,
                           "paths": unit["paths"], "reason": str(exc)})
            # A changed DB invalidates all pending members, even on process restart.
            for item in items:
                stage = work / (str(item["index"]) + ".part")
                if stage.exists() and not stage.is_symlink():
                    with stage.open("wb"):
                        pass
                    json_write(stage.with_suffix(".json"), {"source_signature": None})
            if attempt == retries:
                raise MigrationError("Database unit kept changing; freeze writers and regenerate manifest/plan") from exc
            # The immutable manifest still governs the retry. Changed content will
            # fail metadata/hash checks; never silently accept a fresh checksum.
    raise MigrationError("Unreachable copy-unit state")


def run_copy(plan_path, *, execute=False, retries=2, probe=volume_info, progress=None):
    plan, source, target, work = load_plan(plan_path)
    if retries < 0:
        raise MigrationError("--db-retries must be >= 0")
    if sha256(Path(plan["manifest"])) != plan["manifest_sha256"]:
        raise MigrationError("Manifest changed after planning")
    if inventory(source) != {i["path"] for i in plan["files"]}:
        raise MigrationError("Source inventory differs from plan")
    if not execute:
        info = probe(target)
        check_volume(info, plan["required_free_bytes"])
        return {"status": "DRY_RUN", "files": len(plan["files"]), "bytes": plan["total_bytes"]}
    owner = work / "owner.json"
    identity = plan_id(plan)
    if work.exists():
        if work.is_symlink() or not work.is_dir() or json_read(owner).get("plan_id") != identity:
            raise MigrationError("Work directory does not belong to this exact plan")
    else:
        if target.exists() and (not target.is_dir() or any(target.iterdir())):
            raise MigrationError("Refusing a nonempty target without an owned work directory")
        check_volume(probe(target), plan["required_free_bytes"])
        work.mkdir(parents=True, exist_ok=False)
        json_write(owner, {"plan_id": identity}, exclusive=True)
    lock = work / "session.lock"
    if lock.is_symlink():
        raise MigrationError("Unexpected lock symlink")
    with lock.open("a+b") as lock_handle:
        try:
            fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise MigrationError("Another copy/db_check process holds this plan") from exc
        if (work / "database-opened.json").exists():
            raise MigrationError("SQLite already opened the target; byte-copy resume refused; use a fresh target")
        target.mkdir(parents=True, exist_ok=True)
        receipt_path = work / "copy-receipt.json"
        receipt = {"status": "COPYING", "plan_id": identity, "started_at": timestamp(), "events": []}
        json_write(receipt_path, receipt)
        files = {i["path"]: dict(i, index=n) for n, i in enumerate(plan["files"])}
        if inventory(target) - set(files):
            raise MigrationError("Unexpected files in target")
        allocated_by_path = {}
        for item in files.values():
            dest = tree_path(target, item["path"])
            staged = work / (str(item["index"]) + ".part")
            present = dest if os.path.lexists(dest) else staged
            allocated_by_path[item["path"]] = (min(item["bytes"], present.lstat().st_size)
                                               if os.path.lexists(present) else 0)
        allocated = sum(allocated_by_path.values())
        verified = {}
        try:
            for unit in plan["units"]:
                check_volume(probe(target), plan["required_free_bytes"] - allocated)
                verified.update(copy_unit(unit, files, source, target, work, retries=retries,
                                          progress=progress, events=receipt["events"]))
                for relative in unit["paths"]:
                    allocated += files[relative]["bytes"] - allocated_by_path[relative]
                    allocated_by_path[relative] = files[relative]["bytes"]
            if inventory(target) != set(files) or inventory(source) != set(files):
                raise MigrationError("Final source/target inventory differs from plan")
            if any(signature(tree_path(source, p)) != sig for p, sig in verified.items()):
                raise MigrationError("Source changed after its unit was copied; no success receipt")
            receipt.update(status="VERIFIED", finished_at=timestamp(),
                           files=len(files), bytes=plan["total_bytes"])
            json_write(receipt_path, receipt)
        except BaseException as exc:
            receipt.update(status="INCOMPLETE", error=str(exc), finished_at=timestamp())
            json_write(receipt_path, receipt)
            raise
        return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("--execute", action="store_true", help="Without this flag: read-only preview")
    parser.add_argument("--db-retries", type=int, default=2, help="Whole-unit retries after source changes")
    args = parser.parse_args()
    result = run_copy(args.plan, execute=args.execute, retries=args.db_retries)
    print("%s: files=%d bytes=%d" % (result["status"], result["files"], result["bytes"]))
    for event in result.get("events", []):
        print(event)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli_error(main))
