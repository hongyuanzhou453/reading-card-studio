"""Shared safety checks for the offline migration tools; no source SQLite access."""

import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import plistlib
import re
import shutil
import stat
import subprocess
import sys
import time

SCHEMA = "e048-migration/v1"
BLOCK = 8 * 1024 * 1024
PROTECTED_VOLUME = Path("/Volumes/NAMEZY")


class MigrationError(Exception):
    pass


class SourceChanged(MigrationError):
    pass


def inside(path, root):
    return path == root or root in path.parents


def canonical(path):
    return Path(path).expanduser().absolute().resolve()


def safe_relative(value):
    if not isinstance(value, str) or not value:
        raise MigrationError("Empty relative path")
    p = PurePosixPath(value)
    if (p.is_absolute() or value == "." or ".." in p.parts or str(p) != value
            or any(c in value for c in "\t\r\n\x00")
            or any(c in value for c in ("\\t", "\\n", "\\r"))):
        raise MigrationError("Unsafe or ambiguously escaped manifest path: " + repr(value))
    return value


def tree_path(root, relative):
    """Reject symlink parents. The leaf may be a symlink handled with lstat."""
    safe_relative(relative)
    p = root
    for part in PurePosixPath(relative).parts[:-1]:
        p = p / part
        if p.is_symlink() or (p.exists() and not p.is_dir()):
            raise MigrationError("Non-directory or symlink parent: " + str(p))
    return root / relative


def writable_path(path, source):
    p = Path(path).expanduser().absolute()
    # Do not follow an existing output symlink, including a symlinked parent.
    for component in (p, *p.parents):
        if component.is_symlink():
            raise MigrationError("Symlink in output path: " + str(component))
    p = p.resolve()
    if inside(p, source) or inside(p, PROTECTED_VOLUME):
        raise MigrationError("Refusing output on source/protected volume: " + str(p))
    return p


def signature(path):
    s = path.lstat()
    return {"bytes": s.st_size, "mtime_ns": s.st_mtime_ns,
            "ctime_ns": s.st_ctime_ns, "inode": s.st_ino,
            "device": s.st_dev, "mode": stat.S_IFMT(s.st_mode)}


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(BLOCK), b""):
            digest.update(block)
    return digest.hexdigest()


def matches(path, item):
    if not os.path.lexists(path):
        return False
    s = path.lstat()
    if item["kind"] == "symlink":
        return (stat.S_ISLNK(s.st_mode) and s.st_size == item["bytes"]
                and os.readlink(path) == item["link_target"])
    return (stat.S_ISREG(s.st_mode) and s.st_size == item["bytes"]
            and sha256(path) == item["sha256"])


def source_metadata(path, item):
    sig = signature(path)
    mode = stat.S_IFLNK if item["kind"] == "symlink" else stat.S_IFREG
    if sig["mode"] != mode:
        raise MigrationError("Source type differs from manifest: " + str(path))
    if sig["bytes"] != item["bytes"] or int(path.lstat().st_mtime) != item["mtime"]:
        raise MigrationError("Stale manifest (source size/mtime): " + str(path))
    if item["kind"] == "symlink" and os.readlink(path) != item["link_target"]:
        raise MigrationError("Stale manifest (symlink target): " + str(path))
    return sig


def read_manifest(path, prefix=""):
    prefix = safe_relative(prefix).rstrip("/") if prefix else ""
    items = []
    seen = set()
    with path.open(encoding="utf-8", errors="strict") as handle:
        if handle.readline().rstrip("\r\n") != "sha256\tbytes\tmtime\tpath":
            raise MigrationError("Expected G-005 header: sha256 / bytes / mtime / path")
        for number, line in enumerate(handle, 2):
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) != 4:
                raise MigrationError("Malformed manifest row " + str(number))
            digest, size, mtime, relative = fields
            safe_relative(relative)
            if relative in seen:
                raise MigrationError("Duplicate manifest path: " + relative)
            seen.add(relative)
            try:
                size, mtime = int(size), int(mtime)
            except ValueError as exc:
                raise MigrationError("Invalid manifest number at row " + str(number)) from exc
            if size < 0 or (not re.fullmatch(r"[0-9a-fA-F]{64}", digest)
                            and not digest.startswith("SYMLINK->")):
                raise MigrationError("Invalid size/hash at manifest row " + str(number))
            if prefix and not relative.startswith(prefix + "/"):
                continue
            relative = relative[len(prefix) + 1:] if prefix else relative
            safe_relative(relative)
            item = {"path": relative, "bytes": size, "mtime": mtime}
            if digest.startswith("SYMLINK->"):
                target = digest[len("SYMLINK->"):]
                if not target or any(c in target for c in ("\\t", "\\n", "\\r", "\x00")):
                    raise MigrationError("Ambiguous/empty symlink target at row " + str(number))
                item.update(kind="symlink", link_target=target)
            else:
                item.update(kind="file", sha256=digest.lower())
            items.append(item)
    if not items:
        raise MigrationError("No manifest rows selected; check --manifest-prefix")
    paths = {i["path"] for i in items}
    for relative in paths:
        if any(str(parent) in paths for parent in PurePosixPath(relative).parents):
            raise MigrationError("Manifest file is also a parent: " + relative)
    return sorted(items, key=lambda i: i["path"])


def inventory(root):
    files = set()
    pending = [root]
    while pending:
        with os.scandir(pending.pop()) as entries:
            for entry in entries:
                if entry.is_dir(follow_symlinks=False):
                    pending.append(Path(entry.path))
                elif entry.is_file(follow_symlinks=False) or entry.is_symlink():
                    files.add(Path(entry.path).relative_to(root).as_posix())
                else:
                    raise MigrationError("Special file in source: " + entry.path)
    return files


def units_for(items):
    by_path = {i["path"]: i for i in items}
    db_roots = set()
    for relative in by_path:
        if PurePosixPath(relative).name in ("reports.db", "reports.db-wal", "reports.db-shm"):
            db_roots.add(str(PurePosixPath(relative).parent / "reports.db"))
    grouped = set()
    units = []
    for db in sorted(db_roots):
        paths = [db, db + "-wal", db + "-shm"]
        if any(p not in by_path or by_path[p]["kind"] != "file" for p in paths):
            raise MigrationError("Database unit requires three regular files: " + db)
        units.append({"kind": "database", "paths": paths})
        grouped.update(paths)
    units.extend({"kind": "file", "paths": [i["path"]]}
                 for i in items if i["path"] not in grouped)
    return units


def existing_ancestor(path):
    while not path.exists():
        if path == path.parent:
            raise MigrationError("No existing ancestor for target")
        path = path.parent
    return path


def volume_info(path):
    ancestor = existing_ancestor(path)
    if sys.platform == "darwin":
        try:
            result = subprocess.run(["/usr/sbin/diskutil", "info", "-plist", str(ancestor)],
                                    check=True, capture_output=True)
            info = plistlib.loads(result.stdout)
            fs = info.get("FilesystemType") or info.get("FilesystemName") or "unknown"
        except subprocess.CalledProcessError:
            # DiskManagement can be unavailable in a sandbox. Read the system
            # mount table and select the deepest matching mount; never guess APFS.
            result = subprocess.run(["/sbin/mount"], check=True, capture_output=True, text=True)
            mounts = []
            for line in result.stdout.splitlines():
                match = re.fullmatch(r".+ on (.+) \(([^, )]+)(?:,.*)?\)", line)
                if match and inside(ancestor.resolve(), Path(match[1])):
                    mounts.append((len(Path(match[1]).parts), match[2]))
            if not mounts:
                raise MigrationError("Cannot determine target filesystem from mount table")
            fs = max(mounts)[1]
    elif sys.platform.startswith("linux"):
        result = subprocess.run(["stat", "-f", "-c", "%T", "--", str(ancestor)],
                                check=True, capture_output=True, text=True)
        fs = result.stdout.strip()
    else:
        raise MigrationError("Unsupported OS for filesystem detection")
    return {"filesystem": fs, "free_bytes": shutil.disk_usage(ancestor).free,
            "probe_path": str(ancestor)}


def check_volume(info, required):
    filesystem = re.sub(r"[^a-z0-9]", "", info["filesystem"].lower())
    if filesystem not in ("apfs", "exfat"):
        raise MigrationError("Target filesystem refused (only APFS/exFAT allowed): "
                             + info["filesystem"])
    if info["free_bytes"] < required:
        raise MigrationError("Insufficient target space: need %d bytes; free %d bytes"
                             % (required, info["free_bytes"]))


def json_write(path, value, *, exclusive=False):
    for component in (path, *path.parents):
        if component.is_symlink():
            raise MigrationError("Symlink in JSON output path: " + str(component))
    path.parent.mkdir(parents=True, exist_ok=True)
    # A partial JSON is rejected on the next run; never claim success from it.
    with path.open("x" if exclusive else "w", encoding="utf-8") as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2, allow_nan=False)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())


def json_read(path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def plan_id(plan):
    return hashlib.sha256(json.dumps(plan, sort_keys=True, ensure_ascii=False,
                                    separators=(",", ":")).encode()).hexdigest()


def load_plan(path):
    plan = json_read(Path(path))
    if plan.get("schema") != SCHEMA:
        raise MigrationError("Unsupported plan schema")
    source = canonical(plan["source"])
    target = writable_path(plan["target"], source)
    work = writable_path(plan["work"], source)
    if inside(source, target) or inside(work, target) or inside(target, work):
        raise MigrationError("Overlapping source/target/work paths")
    if work != target.with_name(target.name + ".migration-work"):
        raise MigrationError("Unexpected work directory")
    items = plan["files"]
    for item in items:
        safe_relative(item["path"])
    if len({i["path"] for i in items}) != len(items) or units_for(items) != plan["units"]:
        raise MigrationError("Invalid plan units/duplicate paths")
    if sum(i["bytes"] for i in items) != plan["total_bytes"]:
        raise MigrationError("Invalid plan total")
    if not source.is_dir():
        raise MigrationError("Source root missing")
    return plan, source, target, work


def timestamp():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def cli_error(main):
    try:
        return main()
    except KeyboardInterrupt:
        print("INTERRUPTED: rerun the same copy plan to resume", file=sys.stderr)
        return 130
    except (MigrationError, OSError, ValueError, KeyError, TypeError,
            subprocess.SubprocessError) as exc:
        print("ERROR: " + str(exc), file=sys.stderr)
        return 2
