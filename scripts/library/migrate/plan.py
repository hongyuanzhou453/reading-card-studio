#!/usr/bin/env python3
"""Read-only migration planning. No copying and no SQLite connections."""

import argparse
import math
from pathlib import Path

from migrate_common import (SCHEMA, MigrationError, canonical, check_volume,
                            cli_error, inside, inventory, json_write,
                            read_manifest, sha256, source_metadata, timestamp,
                            tree_path, units_for, volume_info, writable_path)


def create_plan(source, target, manifest, output, *, manifest_prefix="",
                reserve_bytes=1024 ** 3, speed_mib_s=30.0, probe=volume_info):
    source = canonical(source)
    if not source.is_dir():
        raise MigrationError("Source must be an existing directory")
    target = writable_path(target, source)
    if inside(source, target) or target == target.parent:
        raise MigrationError("Source/target overlap or target is a filesystem root")
    work = writable_path(target.with_name(target.name + ".migration-work"), source)
    output = writable_path(output, source)
    if inside(output, target) or inside(output, work):
        raise MigrationError("Plan must live outside target/work")
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise MigrationError("New plan requires an absent or empty target directory")
    if work.exists():
        raise MigrationError("Work directory exists; resume its original plan")
    if reserve_bytes < 0 or not math.isfinite(speed_mib_s) or speed_mib_s <= 0:
        raise MigrationError("Invalid reserve/speed")
    manifest = canonical(manifest)
    manifest_hash = sha256(manifest)
    items = read_manifest(manifest, manifest_prefix)
    actual = inventory(source)
    expected = {i["path"] for i in items}
    if actual != expected:
        raise MigrationError("Manifest coverage differs: missing=%s extra=%s"
                             % (sorted(expected - actual)[:10], sorted(actual - expected)[:10]))
    for item in items:
        item["source_signature"] = source_metadata(tree_path(source, item["path"]), item)
    if sha256(manifest) != manifest_hash:
        raise MigrationError("Manifest changed while planning")
    units = units_for(items)
    total = sum(i["bytes"] for i in items)
    # WAL pages may grow the target main file during the optional checkpoint.
    wal_headroom = sum(i["bytes"] for i in items
                       if any(i["path"] == u["paths"][1] for u in units if u["kind"] == "database"))
    required = total + reserve_bytes + wal_headroom
    info = probe(target)
    check_volume(info, required)
    if info["filesystem"].lower() == "exfat" and any(i["kind"] == "symlink" for i in items):
        raise MigrationError("exFAT cannot preserve manifest symlinks; choose APFS for this tree")
    plan = {"schema": SCHEMA, "created_at": timestamp(), "dry_run": True,
            "source": str(source), "target": str(target), "work": str(work),
            "manifest": str(manifest), "manifest_prefix": manifest_prefix,
            "manifest_sha256": manifest_hash, "files": items, "units": units,
            "total_bytes": total, "reserve_bytes": reserve_bytes,
            "wal_headroom_bytes": wal_headroom, "required_free_bytes": required,
            "target_volume": info, "assumed_speed_mib_s": speed_mib_s,
            "estimated_copy_seconds": math.ceil(total / (speed_mib_s * 1024 ** 2)),
            "estimate_scope": "copy only; hashing, small files, DB checks and splitting excluded"}
    json_write(output, plan, exclusive=True)
    return plan


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--manifest-prefix", default="", help="Strip this G-005 root-relative prefix")
    parser.add_argument("--reserve-bytes", type=int, default=1024 ** 3)
    parser.add_argument("--speed-mib-s", type=float, default=30.0, help="Estimate assumption, not measured throughput")
    parser.add_argument("--dry-run", action="store_true", help="Always true; this script cannot copy")
    args = parser.parse_args()
    plan = create_plan(args.source, args.target, args.manifest, args.out,
                       manifest_prefix=args.manifest_prefix,
                       reserve_bytes=args.reserve_bytes, speed_mib_s=args.speed_mib_s)
    for unit in plan["units"]:
        label = "MUST COPY TOGETHER" if unit["kind"] == "database" else "FILE"
        print(label + ": " + " | ".join(unit["paths"]))
    print("DRY_RUN: files=%d bytes=%d fs=%s free=%d required=%d copy_estimate=%ds plan=%s"
          % (len(plan["files"]), plan["total_bytes"], plan["target_volume"]["filesystem"],
             plan["target_volume"]["free_bytes"], plan["required_free_bytes"],
             plan["estimated_copy_seconds"], args.out))
    return 0


if __name__ == "__main__":
    raise SystemExit(cli_error(main))
