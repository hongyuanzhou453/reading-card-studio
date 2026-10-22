#!/usr/bin/env python3
"""E-045 / R023 / L-08. Standard library + local pdfinfo/pdftotext only.

Directory contract: input catalog_v1/catalog.sqlite is opened mode=ro; output
catalog_v1_1/{catalog.sqlite,checkpoint.jsonl,build_log.json,coverage.md} contains
only original metadata, counts, labels, dates, prices and group identifiers.
Synthetic cases live in fixtures_v1_1/cases.json; test runs stay in
tmp/codex_runs/E-045/. No source text, stderr, shingles or text fingerprints
are persisted. Eight-word shingles are hashed and compared ONLY in memory.
Resume reuses measurements but rereads page 1 to rebuild ephemeral shingles.

Readability precedence: text (both actual pages 1/2 >=100 English words),
image (each sampled page <20 English words AND <20 CJK characters), zh
(aggregate CJK >=20 and >aggregate English), thin otherwise. Tool errors
are thin, never evidence of an image. CJK includes Japanese kanji. Missing
page 2 is zero; a one-page document cannot qualify as text.

Version grouping uses broker + identical nonempty pub_date, or identical
valid date_meta when BOTH pub_dates are absent. Missing broker/date does
not justify merging. Filename titles lose extension, trailing date/hash,
page-count and copy/watermark suffixes, whitespace and case. Connected
components implement transitive grouping; singleton groups are retained.
Canonical priority: text first, more pages, earlier date_meta/date_folder,
then lexical filepath. All rows survive; only canonical flags are added.

No dependencies, OCR, network, rag_data, Git writes or source writes.
Use python3 -B to prevent bytecode artifacts. stdout is aggregate counts only.
"""
from __future__ import annotations

import sys
sys.dont_write_bytecode = True

import argparse
from collections import Counter, defaultdict
from contextlib import closing
from concurrent.futures import ProcessPoolExecutor, FIRST_COMPLETED, wait
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
import multiprocessing
import os
from pathlib import Path
import random
import re
import shutil
import sqlite3
import struct
import subprocess
import time
import unicodedata

os.environ['PYTHONDONTWRITEBYTECODE'] = '1'
REPO = Path(__file__).resolve().parents[2]
DEFAULT_ROOT = Path('/Volumes/NAMEZY/外资研报')
DEFAULT_INPUT = REPO / 'content/private/library/catalog_v1/catalog.sqlite'
DEFAULT_OUTPUT = REPO / 'content/private/library/catalog_v1_1'
RUN_ROOT = REPO / 'tmp/codex_runs/E-045'
RULE_VERSION = 'E045-1.1.1'
EN_WORD = re.compile(r"[A-Za-z]+(?:['’\-][A-Za-z]+)*")
CJK = re.compile(r'[\u3400-\u9fff]')
MONTHS = {name.lower(): i for i, names in enumerate([
    ('January', 'Jan'), ('February', 'Feb'), ('March', 'Mar'),
    ('April', 'Apr'), ('May',), ('June', 'Jun'), ('July', 'Jul'),
    ('August', 'Aug'), ('September', 'Sep', 'Sept'), ('October', 'Oct'),
    ('November', 'Nov'), ('December', 'Dec')], 1) for name in names}
MON = r'(?:' + '|'.join(sorted(MONTHS, key=len, reverse=True)) + r')\.?'
DATE_PATTERNS = [
    ('dmy', re.compile(r'(?<!\w)(\d{1,2})(?:st|nd|rd|th)?\s+(' + MON + r')\s*,?\s*(20\d{2})(?!\d)', re.I)),
    ('mdy', re.compile(r'(?<!\w)(' + MON + r')\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(20\d{2})(?!\d)', re.I)),
    ('iso', re.compile(r'(?<!\d)(20\d{2})-(\d{1,2})-(\d{1,2})(?!\d)')),
    ('zh', re.compile(r'(?<!\d)(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日')),
]
RATING_WORDS = (r'Not[ -]Rated|Market[ -]Perform|Sector[ -]Perform|Peer[ -]Perform|'
                r'Equal[ -]weight|Overweight|Underweight|Outperform|Underperform|'
                r'Accumulate|Neutral|Reduce|Hold|Sell|Buy')
RATING_RE = re.compile(r'(?<![\w-])(?:' + RATING_WORDS + r')(?![\w-])', re.I)
TARGET_RE = re.compile(r'\b(?:(?:12[ -]?(?:m|month)|new|current)\s+)?'
                       r'(?:price\s*target|target\s*price|price\s*objective|fair\s*value)\b', re.I)
CURRENCY_RE = r'(?:HK\$|US\$|NT\$|A\$|C\$|S\$|R\$|HKD|USD|EUR|GBP|JPY|CNY|RMB|Rmb|AUD|CAD|SGD|TWD|KRW|INR|CHF|ZAR|BRL|MXN|IDR|MYR|THB|PHP|VND|AED|SAR|NOK|SEK|DKK|PLN|ILS|TRY|GBp|RUB|\$|€|£|¥|₹)'
AMOUNT_RE = re.compile(r'(?<![\w.])(?P<currency>' + CURRENCY_RE + r')?\s*'
                        r'(?P<number>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)'
                        r'\s*(?P<after>' + CURRENCY_RE + r')?(?![\w.%])')
NEW_COLUMNS = {
    'page1_en_words': 'INTEGER', 'page1_zh_chars': 'INTEGER',
    'page2_en_words': 'INTEGER', 'page2_zh_chars': 'INTEGER',
    'last_page_en_words': 'INTEGER', 'last_page_zh_chars': 'INTEGER',
    'sampled_pages': 'TEXT', 'probe_pages': 'INTEGER', 'probe_errors': 'TEXT',
    'readable_class': 'TEXT', 'pub_date': 'TEXT', 'pub_date_source': 'TEXT',
    'pub_date_conflict': 'INTEGER', 'pub_date_repaired': 'INTEGER',
    'pub_date_changed_meta': 'INTEGER', 'pub_date_low_confidence': 'INTEGER',
    'single_stock_report': 'INTEGER', 'rating_label': 'TEXT',
    'pt_value': 'REAL', 'pt_currency': 'TEXT', 'pt_prev': 'REAL',
    'rating_low_confidence': 'INTEGER', 'pt_low_confidence': 'INTEGER',
    'low_confidence': 'INTEGER', 'version_group': 'TEXT',
    'version_group_size': 'INTEGER', 'canonical': 'INTEGER',
    'canonical_filepath': 'TEXT',
}


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def iso(value):
    try:
        return date.fromisoformat(str(value)).isoformat()
    except (ValueError, TypeError):
        return None


def normalize(text):
    return unicodedata.normalize('NFKC', text).replace('\u2212', '-').replace('\u2011', '-')


def page_counts(text):
    return len(EN_WORD.findall(text)), len(CJK.findall(text))


def readable_class(counts, errors=()):
    if errors:
        return 'thin'
    if counts[0][0] >= 100 and counts[1][0] >= 100:
        return 'text'
    if all(en < 20 and zh < 20 for en, zh in counts):
        return 'image'
    if sum(c[1] for c in counts) >= 20 and sum(c[1] for c in counts) > sum(c[0] for c in counts):
        return 'zh'
    return 'thin'


def date_candidates(text):
    """Return only offsets/formats/dates; candidate text is never retained."""
    text = normalize(text)
    result = []
    for kind, pattern in DATE_PATTERNS:
        for match in pattern.finditer(text):
            a, b, c = match.groups()
            try:
                if kind == 'dmy':
                    value = date(int(c), MONTHS[b.lower().rstrip('.')], int(a))
                elif kind == 'mdy':
                    value = date(int(c), MONTHS[a.lower().rstrip('.')], int(b))
                else:
                    value = date(int(a), int(b), int(c))
            except (ValueError, KeyError):
                continue
            result.append((match.start(), match.end(), kind, value.isoformat()))
    return sorted(result)


def parse_pub_date(text):
    text = normalize(text)
    candidates = []
    for start, end, kind, value in date_candidates(text):
        left = text.rfind('\n', 0, start) + 1
        right = text.find('\n', end)
        right = len(text) if right < 0 else right
        line = text[left:right]
        prefix = text[max(left, start - 65):start].lower()
        score = 40 if start < 1600 else 20 if start < 4000 else 0
        if re.fullmatch(r'[\s|:–—-]*', text[left:start]) and re.fullmatch(r'[\s|:–—-]*', text[end:right]):
            score += 35
        if re.search(r'(?:publication|published|report\s*date|date|research)\s*[:|]?\s*$', prefix):
            score += 35
        if re.search(r'as\s*(?:of|at)|(?:share|stock|closing)\s*price|priced?\s*(?:at|on)|'
                     r'data\s*(?:as|to|at)|previous|prior|copyright|download|accessed|retrieved|expires|'
                     r'截至|收盘|股价|下载|转载|有效期', prefix):
            score -= 120
        if re.search(r'©|copyright|all rights reserved', line, re.I):
            score -= 120
        candidates.append((score, start, value, kind))
    if not candidates:
        return {'pub_date': None, 'pub_date_source': None, 'pub_date_low_confidence': 0}
    candidates.sort(key=lambda x: (-x[0], x[1]))
    top = candidates[0]
    ambiguous = any(c[2] != top[2] and c[0] >= top[0] - 10 for c in candidates[1:])
    if top[0] < 35 or ambiguous:
        return {'pub_date': None, 'pub_date_source': None, 'pub_date_low_confidence': 1}
    return {'pub_date': top[2], 'pub_date_source': 'page1:' + top[3], 'pub_date_low_confidence': 0}


def single_stock(row):
    if row.get('is_industry_report') not in (0, False):
        return False
    company, code = str(row.get('company_name') or '').strip(), str(row.get('stock_code') or '').strip()
    if re.search(r'[,;；，/|\n]', code):
        return False
    return bool(company or code)


def as_number(token):
    try:
        value = Decimal(token.replace(',', ''))
        return float(value) if value > 0 else None
    except InvalidOperation:
        return None


def parse_rating_pt(text, eligible=True):
    result = dict(rating_label=None, pt_value=None, pt_currency=None, pt_prev=None,
                  rating_low_confidence=0, pt_low_confidence=0, low_confidence=0)
    if not eligible:
        return result
    text = normalize(text)
    lines = text[:10000].splitlines()
    ratings = []
    saw_rating = False
    for line in lines:
        matches = list(RATING_RE.finditer(line))
        label = re.search(r'\b(?:investment\s+|stock\s+|equity\s+|current\s+)?'
                          r'(?:rating|recommendation)\s*[:|]?', line, re.I)
        if label:
            saw_rating = True
            following = [m for m in matches if m.start() >= label.end()]
            # Distribution tables and previous ratings are not current labels.
            if re.search(r'distribution|definition|history|previous|prior', line, re.I):
                continue
            if following:
                ratings.append(following[0].group())
        elif matches:
            first = matches[0]
            before, after = line[:first.start()].strip(), line[first.end():].strip()
            if not before and (not after or re.fullmatch(
                    r'(?:\(?\s*(?:unchanged|maintained|reiterated|new|initiation|suspended)\s*\)?|'
                    r'\(\s*from\s+(?:' + RATING_WORDS + r')\s*\))', after, re.I)):
                ratings.append(first.group())
    keys = {re.sub(r'[\s-]+', '', r.lower()) for r in ratings}
    if len(keys) == 1:
        result['rating_label'] = re.sub(r'\s+', ' ', ratings[0])
    elif len(keys) > 1 or saw_rating:
        result['rating_low_confidence'] = 1

    targets = []
    saw_target = False
    for match in TARGET_RE.finditer(text[:10000]):
        prefix = text[max(0, match.start() - 30):match.start()]
        if re.search(r'\b(?:previous|prior|old|historical|average|consensus)\b', prefix, re.I):
            continue
        saw_target = True
        tail = text[match.end():match.end() + 160]
        # At most two following lines, with no prose or unrelated financial field.
        tail = '\n'.join(tail.split('\n')[:3])
        next_target = TARGET_RE.search(tail)
        if next_target:
            tail = tail[:next_target.start()]
        boundary = re.search(r'\b(?:EPS|EBITDA|market\s*cap|dividend|yield|share\s*price|'
                             r'current\s*price|upside|downside|rating|52[ -]week)\b', tail, re.I)
        if boundary:
            tail = tail[:boundary.start()]
        amounts = list(AMOUNT_RE.finditer(tail))
        if not amounts:
            continue
        first = amounts[0]
        lead = tail[:first.start()]
        if re.search(r'\b(?:from|prior|previous|old)\b', lead, re.I):
            continue
        # Only labels, currency, table separators and simple status allowed.
        lead_clean = re.sub(CURRENCY_RE, '', lead)
        lead_clean = re.sub(r'\b(?:unchanged|new|current|to|is|at|revised|maintained)\b', '', lead_clean, flags=re.I)
        if re.search(r'[A-Za-z\u3400-\u9fff]', lead_clean):
            continue
        value = as_number(first['number'])
        if value is None:
            continue
        currency = first['currency'] or first['after']
        if not currency:
            currencies = re.findall(CURRENCY_RE, lead)
            currency = currencies[-1] if currencies else None
        prev = None
        rest = tail[first.end():]
        prior = re.search(r'\b(?:from|prior|previous|prev\.?|old)\b\s*[:=(]?\s*', rest, re.I)
        if prior:
            old_match = AMOUNT_RE.match(rest, prior.end())
            if old_match:
                old_currency = old_match['currency'] or old_match['after']
                if old_currency and currency and old_currency != currency:
                    continue
                prev = as_number(old_match['number'])
            else:
                continue
        # A second unlabelled price or a date would make table alignment unclear.
        rest_without_prior = rest[:prior.start()] if prior else rest
        if AMOUNT_RE.search(rest_without_prior):
            continue
        targets.append((value, currency, prev))
    distinct = set(targets)
    if len(distinct) == 1:
        result['pt_value'], result['pt_currency'], result['pt_prev'] = targets[0]
        if not result['pt_currency']:
            result['pt_low_confidence'] = 1
    elif len(distinct) > 1 or saw_target:
        result['pt_low_confidence'] = 1
    result['low_confidence'] = int(bool(result['rating_low_confidence'] or result['pt_low_confidence']))
    return result


def normalized_title(filename):
    stem = normalize(Path(str(filename or '')).stem).strip()
    patterns = [
        r'(?:[-_\s]*(?:\(\d+\)|（\d+）|\(?(?:copy|forwarded|watermarked|watermark)\)?|副本|转发版|水印版|转发|水印))$',
        r'[-_\s]*[【\[(（]\s*\d+\s*(?:页|pages?)\s*[】\])）]$',
        r'[-_\s]+[0-9a-fA-F]{8,64}$',
        r'(?:^|[-_\s])(?:20\d{2}-\d{2}-\d{2}|20\d{6}|\d{6})$',
    ]
    old = None
    while old != stem:
        old = stem
        for pattern in patterns:
            stem = re.sub(pattern, '', stem, flags=re.I).strip()
    return re.sub(r'\s+', '', stem).casefold()


def shingles(text):
    words = [w.casefold() for w in EN_WORD.findall(text)]
    numbers = {int.from_bytes(hashlib.blake2b(' '.join(words[i:i + 8]).encode(), digest_size=8).digest(), 'big')
               for i in range(len(words) - 7)}
    return b''.join(struct.pack('>Q', n) for n in sorted(numbers))


def shingle_set(packed):
    return {v[0] for v in struct.iter_unpack('>Q', packed)}


def jaccard(a, b):
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def group_versions(rows, signatures):
    buckets = defaultdict(list)
    parent = list(range(len(rows)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(a, b):
        a, b = find(a), find(b)
        if a != b:
            parent[b] = a

    for i, row in enumerate(rows):
        broker = (row.get('broker') or '').strip()
        pub, meta = iso(row.get('pub_date')), iso(row.get('date_meta'))
        if broker and (pub or meta):
            buckets[(broker, 'pub' if pub else 'meta', pub or meta)].append(i)
    title_edges = shingle_edges = comparisons = 0
    for indices in buckets.values():
        seen = {}
        for i in indices:
            title = normalized_title(rows[i].get('filename'))
            if title and title in seen:
                union(seen[title], i)
                title_edges += 1
            elif title:
                seen[title] = i
        sets = {i: shingle_set(signatures.get(rows[i]['filepath'], b'')) for i in indices}
        # Exact Jaccard; length bound avoids needless intersections.
        for pos, i in enumerate(indices):
            a = sets[i]
            if not a:
                continue
            for j in indices[pos + 1:]:
                b = sets[j]
                if find(i) == find(j) or not b or min(len(a), len(b)) < .9 * max(len(a), len(b)):
                    continue
                comparisons += 1
                if jaccard(a, b) >= .9:
                    union(i, j)
                    shingle_edges += 1
    groups = defaultdict(list)
    for i in range(len(rows)):
        groups[find(i)].append(i)
    multiple = 0
    absorbed = 0
    for indices in groups.values():
        paths = sorted(rows[i]['filepath'] for i in indices)
        group_id = 'vg-' + hashlib.sha256('\0'.join(paths).encode()).hexdigest()[:24]
        canonical = min(indices, key=lambda i: (
            rows[i]['readable_class'] != 'text', -(rows[i].get('probe_pages') or 0),
            iso(rows[i].get('date_meta')) or iso(rows[i].get('date_folder')) or '9999-12-31',
            rows[i]['filepath']))
        if len(indices) > 1:
            multiple += 1
            absorbed += len(indices) - 1
        for i in indices:
            rows[i].update(version_group=group_id, version_group_size=len(indices),
                           canonical=int(i == canonical), canonical_filepath=rows[canonical]['filepath'])
    return dict(version_groups=len(groups), multi_version_groups=multiple,
                merged_records=absorbed, title_edges=title_edges,
                shingle_edges=shingle_edges, shingle_comparisons=comparisons)


def safe_source(root, filepath):
    relative = Path(filepath)
    if (relative.is_absolute() or '..' in relative.parts or relative.parts[0] not in ('2025年', '2026年')
            or relative.suffix.lower() != '.pdf' or relative.name.startswith('._')):
        raise ValueError('invalid_source_scope')
    path = (root / relative).resolve()
    if not path.is_relative_to(root.resolve()) or 'rag_data' in path.parts:
        raise ValueError('invalid_source_scope')
    return path


def tool_output(command, timeout):
    """Never allow subprocess stderr or exception payloads to escape."""
    try:
        completed = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                   timeout=timeout, check=False)
        if completed.returncode:
            return None, 'exit'
        return completed.stdout.decode('utf-8', errors='replace'), None
    except subprocess.TimeoutExpired:
        return None, 'timeout'
    except OSError:
        return None, 'oserror'


def read_page(path, number, timeout):
    return tool_output(['pdftotext', '-f', str(number), '-l', str(number),
                        '-layout', '-enc', 'UTF-8', str(path), '-'], timeout)


def measure_job(job):
    row, root_string, timeout, cached = job
    errors = []
    fingerprint = None
    try:
        path = safe_source(Path(root_string), row['filepath'])
        before = path.stat()
        fingerprint = [before.st_size, before.st_mtime_ns]
        reusable = bool(cached and cached.get('fingerprint') == fingerprint and not cached['data']['probe_errors'])
        if reusable:
            first, err = read_page(path, 1, timeout)
            if err:
                return dict(data=cached['data'], fingerprint=fingerprint, signature=b'', reused=1,
                            grouping_error='page1_' + err)
            signature = shingles(first)
            after = path.stat()
            if fingerprint != [after.st_size, after.st_mtime_ns]:
                raise ValueError('source_changed')
            return dict(data=cached['data'], fingerprint=fingerprint, signature=signature, reused=1)
        info, err = tool_output(['pdfinfo', str(path)], timeout)
        page_match = re.search(r'^Pages:\s*(\d+)\s*$', info or '', re.M)
        pages = int(page_match[1]) if page_match else None
        if err or not pages:
            errors.append('pdfinfo_' + (err or 'pages'))
        texts = {}
        for number in sorted({1, *([2] if pages and pages >= 2 else []), *([pages] if pages else [])}):
            value, err = read_page(path, number, timeout)
            texts[number] = value or ''
            if err:
                errors.append('page' + str(number) + '_' + err)
        counts = [page_counts(texts.get(n, '')) for n in (1, 2, pages)]
        first = texts.get(1, '')
        result = dict(probe_pages=pages, sampled_pages=dumps(sorted(texts)), probe_errors=errors,
                      readable_class=readable_class(counts, errors), single_stock_report=int(single_stock(row)))
        for prefix, (en, zh) in zip(('page1', 'page2', 'last_page'), counts):
            result[prefix + '_en_words'] = en
            result[prefix + '_zh_chars'] = zh
        result.update(parse_pub_date(first))
        pub, meta = result['pub_date'], iso(row.get('date_meta'))
        result['pub_date_conflict'] = int(bool(pub and meta and abs((date.fromisoformat(pub) - date.fromisoformat(meta)).days) > 3))
        result['pub_date_changed_meta'] = int(bool(pub and pub != meta))
        result['pub_date_repaired'] = int(bool(pub and (row.get('date_status') == 'unparsable' or pub != meta)))
        result.update(parse_rating_pt(first, bool(result['single_stock_report'])))
        after = path.stat()
        if fingerprint != [after.st_size, after.st_mtime_ns]:
            result['probe_errors'].append('source_changed')
            result['readable_class'] = 'thin'
        return dict(data=result, fingerprint=fingerprint, signature=shingles(first), reused=0)
    except Exception as exc:
        # Only an exception type is safe; paths and output can contain source text.
        empty = {k: None for k in NEW_COLUMNS if k not in ('version_group', 'version_group_size', 'canonical', 'canonical_filepath')}
        empty.update(probe_errors=['probe_' + type(exc).__name__], readable_class='thin',
                     sampled_pages='[]', single_stock_report=int(single_stock(row)), low_confidence=1)
        return dict(data=empty, fingerprint=fingerprint, signature=b'', reused=0)


def metadata_key(row):
    return hashlib.sha256(dumps(row).encode()).hexdigest()


def read_input(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        db.row_factory = sqlite3.Row
        schema = [dict(r) for r in db.execute('PRAGMA table_info(catalog)')]
        rows = [dict(r) for r in db.execute('SELECT * FROM catalog ORDER BY filepath')]
    return schema, rows


def load_checkpoint(path, rows):
    wanted = {r['filepath']: metadata_key(r) for r in rows}
    cache = {}
    ignored = 0
    if path.exists():
        with path.open(encoding='utf-8') as stream:
            for line in stream:
                try:
                    if not line.strip():
                        continue
                    item = json.loads(line)
                    if (item['rule_version'] == RULE_VERSION and item['metadata_key'] == wanted.get(item['filepath'])
                            and isinstance(item['data']['probe_errors'], list)):
                        cache[item['filepath']] = item
                    else:
                        ignored += 1
                except (ValueError, KeyError, TypeError):
                    ignored += 1
    return cache, ignored


def quote_identifier(value):
    return '"' + value.replace('"', '""') + '"'


def write_catalog(path, schema, rows):
    original = [r['name'] for r in schema]
    columns = original + list(NEW_COLUMNS)
    if set(original) & set(NEW_COLUMNS):
        raise ValueError('input_not_v1')
    definitions = [quote_identifier(r['name']) + ' ' + (r['type'] or 'TEXT') +
                   (' PRIMARY KEY' if r['pk'] else '') for r in schema]
    definitions += [quote_identifier(k) + ' ' + t for k, t in NEW_COLUMNS.items()]
    # Upsert supports an interrupted/limited build; no file deletion or DROP.
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('PRAGMA journal_mode=MEMORY')
        db.execute('PRAGMA temp_store=MEMORY')
        db.execute('CREATE TABLE IF NOT EXISTS catalog (' + ','.join(definitions) + ')')
        if [r[1] for r in db.execute('PRAGMA table_info(catalog)')] != columns:
            raise ValueError('output_schema_mismatch')
        db.executemany('INSERT INTO catalog VALUES (' + ','.join('?' for _ in columns) + ') '
                       'ON CONFLICT(filepath) DO UPDATE SET ' + ','.join(
                           quote_identifier(c) + '=excluded.' + quote_identifier(c) for c in columns if c != 'filepath'),
                       [tuple(dumps(r[c]) if isinstance(r.get(c), (dict, list)) else r.get(c)
                              for c in columns) for r in rows])
        for key in ('broker', 'pub_date', 'date_meta', 'readable_class', 'version_group', 'canonical', 'stock_code'):
            db.execute('CREATE INDEX IF NOT EXISTS ' + quote_identifier('idx_catalog_' + key) + ' ON catalog(' + quote_identifier(key) + ')')
        if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
            raise ValueError('output_integrity')


def month_key(row):
    """Coverage measures ingestion inventory, NOT inferred publication month."""
    year = re.search(r'20\d{2}', str(row.get('year_folder') or ''))
    month = re.search(r'(\d{1,2})月', str(row.get('month_folder') or ''))
    if year and month:
        return year[0] + '-' + month[1].zfill(2)
    fallback = iso(row.get('date_folder'))
    return fallback[:7] if fallback else 'unknown'


def aggregate(rows):
    classes = Counter(r['readable_class'] for r in rows)
    eligible = [r for r in rows if r['single_stock_report']]
    return dict(total=len(rows), **{c: classes[c] for c in ('text', 'image', 'zh', 'thin')},
                pub_dates=sum(bool(r['pub_date']) for r in rows),
                date_repairs=sum(bool(r['pub_date_repaired']) for r in rows),
                date_changed_meta=sum(bool(r['pub_date_changed_meta']) for r in rows),
                date_conflicts=sum(bool(r['pub_date_conflict']) for r in rows),
                single_stock=len(eligible), ratings=sum(bool(r['rating_label']) for r in rows),
                price_targets=sum(r['pt_value'] is not None for r in rows),
                price_currencies=sum(bool(r['pt_currency']) for r in rows),
                previous_targets=sum(r['pt_prev'] is not None for r in rows),
                low_confidence=sum(bool(r['low_confidence']) for r in rows),
                error_records=sum(bool(r['probe_errors']) for r in rows),
                error_events=sum(len(r['probe_errors']) for r in rows))


def coverage(rows, summary):
    monthly = defaultdict(list)
    by_broker = defaultdict(list)
    for row in rows:
        monthly[month_key(row)].append(row)
        by_broker[(month_key(row), row.get('broker') or 'unknown')].append(row)
    lines = ['# E-045 · catalog v1.1 覆盖报告', '',
             '仅为只读源库的派生目录；保留 v1 全部行与列。正文与词片段不落盘。', '',
             '月份按 v1 年/月文件夹统计（收录月份），不是发布日期；不把收录断层解释为发布断层。',
             'text：第 1、2 页英文均 ≥100 词；image：三页各自英文 <20 且 CJK <20；',
             'zh：其余样本累计 CJK ≥20 且多于英文；thin：其他，包含提取失败（另计错误）。',
             '同一实际页只提取一次；一页报告不能标 text。image 只是稀少文字的启发式标记，未做 OCR 或图像判定。', '',
             '日期修复 = 首页解析成功且原 date_status=unparsable 或首页日期不同于有效 date_meta；',
             '另计 changed_meta（含原日期缺失）与 >3 天 conflict。首页日期存在多个同等候选时留空。',
             '评级/目标价仅对元数据明确的单股报告解析。low_confidence 需人工复核，未自动推断币种。',
             '版本组包括单例；多版本组 = size>1；归并数 = Σ(size−1)，不删除任何行。',
             '组内按指定关系取连通分量（可传递）；8 词 Jaccard≥0.9，不落盘；无机构/有效日期不归并。',
             '标题采用文件名，去日期/哈希/页数/转发/水印/副本后缀、空白与大小写；canonical 依次优先 text、页多、日期早。', '',
             '## 全库', '', '```json', json.dumps(summary, ensure_ascii=False, indent=2), '```', '',
             '## 2026 年 1–3 月', '']

    def table(items, broker=False):
        header = '| 月份 |' + (' 机构 |' if broker else '') + ' 总数 | text | image | zh | thin | 日期修复 | 版本组 | 多版本组 |'
        out = [header, '|' + '---|' * (10 if broker else 9)]
        for key, batch in items:
            stats = aggregate(batch)
            group_ids = {r['version_group'] for r in batch}
            multi = {r['version_group'] for r in batch if r['version_group_size'] > 1}
            prefix = (' | '.join(str(v).replace('|', '/') for v in key) if broker else key)
            out.append('| ' + prefix + ' | ' + ' | '.join(str(stats[k]) for k in
                       ('total', 'text', 'image', 'zh', 'thin', 'date_repairs')) +
                       ' | ' + str(len(group_ids)) + ' | ' + str(len(multi)) + ' |')
        return out

    lines += table([(m, monthly[m]) for m in ('2026-01', '2026-02', '2026-03')])
    lines += ['', '版本组可跨收录月出现，因此各月/机构“版本组”不可直接相加。', '', '## 全库分月', '']
    lines += table(sorted(monthly.items()))
    lines += ['', '## 按月 × 机构', '']
    lines += table(sorted(by_broker.items()), broker=True)
    lines += ['', '## 复核范围与局限', '',
              '抽样只做本机程序化对页：词数阈值独立重算；日期核对首页日期格式；评级与目标价核对标签/数字。',
              '这不是人工目视确认，不证明日期语义或评级归属绝无误判。缺失不代表报告没有该字段。',
              '只读指定三页；稀薄页、混合语言、图片覆盖文字、拆列格式与历史/情景目标价可能影响结果。',
              'pub_date 与英文评级/数字不来自文件名或元数据回填。价格不带币种时币种留空并标低把握。',
              '断点恢复重用无错测量，仍需重读首页重建内存片段；异常记录在下次恢复重试。', '']
    return '\n'.join(lines)


def audit_samples(rows, root, timeout, seed):
    """Independent evidence checks; only counts are returned or printed."""
    rng = random.Random(seed)
    available = [r for r in rows if not r['probe_errors']]
    checks = {}
    samples = {'readable_class': rng.sample(available, min(30, len(available)))}
    for label, positive, pool in (
        ('pub_date', lambda r: bool(r['pub_date']), available),
        ('rating_pt', lambda r: bool(r['rating_label'] or r['pt_value'] is not None),
         [r for r in available if r['single_stock_report']])):
        yes = [r for r in pool if positive(r)]
        no = [r for r in pool if not positive(r)]
        chosen = rng.sample(yes, min(15, len(yes))) + rng.sample(no, min(5, len(no)))
        remaining = [r for r in pool if r not in chosen]
        chosen += rng.sample(remaining, min(20 - len(chosen), len(remaining)))
        samples[label] = chosen
    for label, batch in samples.items():
        counts = Counter()
        for row in batch:
            path = safe_source(root, row['filepath'])
            first, err = read_page(path, 1, timeout)
            if err:
                counts['errors'] += 1
                continue
            good = True
            if label == 'readable_class':
                pages = row['probe_pages']
                texts = {1: first}
                for number in sorted({2, pages} - {1}):
                    if number and number <= pages:
                        texts[number], error = read_page(path, number, timeout)
                        if error:
                            good = False
                pairs = [(sum(1 for _ in re.finditer(r"[A-Za-z]+(?:['’\-][A-Za-z]+)*", texts.get(n) or '')),
                          sum(1 for ch in (texts.get(n) or '') if '\u3400' <= ch <= '\u9fff'))
                         for n in (1, 2, pages)]
                expected = ('text' if pairs[0][0] >= 100 and pairs[1][0] >= 100 else
                            'image' if max(v[0] for v in pairs) < 20 and max(v[1] for v in pairs) < 20 else
                            'zh' if sum(v[1] for v in pairs) >= 20 and sum(v[1] for v in pairs) > sum(v[0] for v in pairs) else 'thin')
                good &= expected == row['readable_class']
                good &= pairs == [(row[p + '_en_words'], row[p + '_zh_chars']) for p in ('page1', 'page2', 'last_page')]
            elif label == 'pub_date':
                if row['pub_date']:
                    d = date.fromisoformat(row['pub_date'])
                    mon = '(?:' + '|'.join(re.escape(k) + r'\.?' for k, v in MONTHS.items() if v == d.month) + ')'
                    patterns = [fr'\b0?{d.day}(?:st|nd|rd|th)?\s+{mon}\s*,?\s*{d.year}\b',
                                fr'\b{mon}\s+0?{d.day}(?:st|nd|rd|th)?\s*,?\s*{d.year}\b',
                                fr'(?<!\d){d.year}-0?{d.month}-0?{d.day}(?!\d)',
                                fr'{d.year}\s*年\s*0?{d.month}\s*月\s*0?{d.day}\s*日']
                    good = any(re.search(p, normalize(first), re.I) for p in patterns)
                else:
                    good = not date_candidates(first) or bool(row['pub_date_low_confidence'])
            else:
                normalized = normalize(first)
                if row['rating_label']:
                    good &= re.fullmatch(RATING_RE, row['rating_label']) is not None
                    good &= bool(re.search(re.escape(row['rating_label']).replace(r'\ ', r'\s+'), normalized, re.I))
                if row['pt_value'] is not None:
                    # Independent target anchor and Decimal equality, not re-running parser.
                    windows = [normalized[m.end():m.end() + 160] for m in TARGET_RE.finditer(normalized)]
                    good &= any(any(as_number(t) == row['pt_value'] for t in re.findall(r'\d[\d,]*(?:\.\d+)?', w)) for w in windows)
                    if row['pt_currency']:
                        good &= any(row['pt_currency'] in w for w in windows)
                    if row['pt_prev'] is not None:
                        good &= any(re.search(r'\b(?:from|prior|previous|prev|old)\b', w, re.I) and
                                    any(as_number(t) == row['pt_prev'] for t in re.findall(r'\d[\d,]*(?:\.\d+)?', w)) for w in windows)
                if not row['rating_label'] and row['pt_value'] is None:
                    good &= (not TARGET_RE.search(normalized[:10000]) or bool(row['pt_low_confidence']))
            counts['correct' if good else 'incorrect'] += 1
        checks[label] = dict(sampled=len(batch), correct=counts['correct'], incorrect=counts['incorrect'], errors=counts['errors'])
    return checks


def validate_args(args):
    root, output, source = args.library_root.resolve(), args.output.resolve(), args.input.resolve()
    if not (1 <= args.workers <= 4) or args.timeout <= 0 or args.limit is not None and args.limit <= 0:
        raise ValueError('invalid_arguments')
    if not (output == DEFAULT_OUTPUT or output.is_relative_to(RUN_ROOT)):
        raise ValueError('output_outside_task_scope')
    if output.is_relative_to(root) or source == output / 'catalog.sqlite' or 'rag_data' in source.parts:
        raise ValueError('protected_path')
    if not source.is_file() or not root.is_dir():
        raise ValueError('missing_input')
    if not all(shutil.which(x) for x in ('pdfinfo', 'pdftotext')):
        raise ValueError('missing_local_tools')


def build(args):
    validate_args(args)
    started = time.monotonic()
    source_hash = hashlib.sha256(args.input.read_bytes()).hexdigest()
    schema, all_rows = read_input(args.input)
    rows = all_rows[:args.limit] if args.limit else all_rows
    if args.dry_run:
        summary = dict(records=len(rows), total_input=len(all_rows), workers=args.workers,
                       missing_files=sum(not safe_source(args.library_root, r['filepath']).is_file() for r in rows),
                       output_exists=int((args.output / 'catalog.sqlite').exists()))
        print(dumps(summary), flush=True)
        return summary
    args.output.mkdir(parents=True, exist_ok=True)
    checkpoint = args.output / 'checkpoint.jsonl'
    cached, ignored = load_checkpoint(checkpoint, rows)
    signatures = {}
    measured = reused = finished = 0
    grouping_errors = 0
    last_progress = time.monotonic()
    input_iterator = iter(rows)
    with checkpoint.open('a', encoding='utf-8') as stream, ProcessPoolExecutor(
            max_workers=args.workers, mp_context=multiprocessing.get_context('spawn')) as pool:
        # Separate any interrupted partial JSON record from the next complete row.
        stream.write('\n')
        pending = {}

        def submit():
            row = next(input_iterator, None)
            if row is None:
                return False
            future = pool.submit(measure_job, (row, str(args.library_root), args.timeout, cached.get(row['filepath'])))
            pending[future] = row
            return True

        for _ in range(args.workers * 2):
            submit()
        while pending:
            ready, _ = wait(pending, timeout=1, return_when=FIRST_COMPLETED)
            for future in ready:
                row = pending.pop(future)
                item = future.result()
                key = metadata_key(row)
                row.update(item['data'])
                signatures[row['filepath']] = item['signature']
                grouping_errors += int(bool(item.get('grouping_error')))
                reused += item['reused']
                measured += 1 - item['reused']
                if not item['reused']:
                    stream.write(dumps(dict(rule_version=RULE_VERSION, filepath=row['filepath'], metadata_key=key,
                                            fingerprint=item['fingerprint'], data=item['data'])) + '\n')
                finished += 1
                submit()
            if time.monotonic() - last_progress >= 20:
                stream.flush()
                print(dumps(dict(processed=finished, total=len(rows), measured=measured, reused=reused,
                                 elapsed_seconds=round(time.monotonic() - started, 1))), flush=True)
                last_progress = time.monotonic()
        stream.flush()
    version_stats = group_versions(rows, signatures)
    signatures.clear()
    counts = aggregate(rows)
    samples = audit_samples(rows, args.library_root, args.timeout, args.seed) if not args.no_audit else {}
    if hashlib.sha256(args.input.read_bytes()).hexdigest() != source_hash:
        raise ValueError('source_catalog_changed')
    db_path = args.output / 'catalog.sqlite'
    write_catalog(db_path, schema, rows)
    monthly = {m: aggregate([r for r in rows if month_key(r) == m]) for m in sorted({month_key(r) for r in rows})}
    summary = dict(rule_version=RULE_VERSION, started_at=datetime.now(timezone.utc).timestamp() - (time.monotonic() - started),
                   finished_at=datetime.now(timezone.utc).isoformat(), elapsed_seconds=round(time.monotonic() - started, 3),
                   workers=args.workers, processed=len(rows), input_records=len(all_rows), measured=measured,
                   reused=reused, ignored_checkpoint_lines=ignored, grouping_errors=grouping_errors,
                   input_sha256=source_hash, input_unchanged=True, counts=counts, monthly=monthly,
                   **version_stats, audit_seed=args.seed, audit=samples)
    (args.output / 'build_log.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (args.output / 'coverage.md').write_text(coverage(rows, {**counts, **version_stats, 'audit': samples}), encoding='utf-8')
    print(dumps(dict(processed=len(rows), elapsed_seconds=summary['elapsed_seconds'], error_records=counts['error_records'],
                     grouping_errors=grouping_errors, **version_stats, **{k: counts[k] for k in ('text', 'image', 'zh', 'thin')})), flush=True)
    for values in samples.values():
        print(dumps(values), flush=True)
    return summary


def parser():
    p = argparse.ArgumentParser(description='E-045 metadata-only catalog v1.1')
    p.add_argument('--input', type=Path, default=DEFAULT_INPUT)
    p.add_argument('--library-root', type=Path, default=DEFAULT_ROOT)
    p.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--timeout', type=int, default=40)
    p.add_argument('--limit', type=int)
    p.add_argument('--seed', type=int, default=45023)
    p.add_argument('--dry-run', action='store_true')
    p.add_argument('--no-audit', action='store_true')
    return p


def main():
    try:
        summary = build(parser().parse_args())
        return int(bool(summary.get('counts', {}).get('error_records') or summary.get('grouping_errors') or
                        any(a['incorrect'] or a['errors'] for a in summary.get('audit', {}).values())))
    except Exception as exc:
        print(dumps({'error_count': 1, 'error_type': type(exc).__name__}), file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
