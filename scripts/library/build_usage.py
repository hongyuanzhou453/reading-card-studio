#!/usr/bin/env python3
"""L-07 course usage ledger (R019, Claude). Reads course data and report source cards; writes
content/private/library/usage_v1/usage.jsonl. Maps every used or extracted report to its catalog report_id
(by PDF sha256). Stores ids, paths and statuses only, never report text. Standard library only."""
import json, glob, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
P = lambda *a: os.path.join(ROOT, *a)
cat = {}
for line in open(P('content/private/library/catalog_v1/catalog.jsonl'), encoding='utf-8'):
    r = json.loads(line); cat.setdefault(r['sha256'], r)
rows = []
def add(sha, use, lesson, detail, approval, source):
    r = cat.get(sha)
    rows.append({'report_id': r['report_id'] if r else None, 'sha256': sha, 'broker': r and r['broker'], 'date': r and r['date_meta'],
                 'filepath': r and r['filepath'], 'use': use, 'lesson': lesson, 'detail': detail, 'approval': approval, 'recorded_from': source,
                 'catalog_match': bool(r)})
# guides (R0d paraphrase)
for f in sorted(glob.glob(P('content/shelf/*.json')) + glob.glob(P('content/private/shelf/*.json'))):
    d = json.load(open(f, encoding='utf-8'))
    for l in d['lessons']:
        if l.get('kind') == 'guide' and l['source'].get('report_pdf_sha256'):
            ap = l['source'].get('approval') or d.get('approval') or {}
            add(l['source']['report_pdf_sha256'], 'guide', l['id'], 'paraphrase; report_text ' + str(l['source'].get('report_text')),
                ap.get('status'), os.path.relpath(f, ROOT))
# close readings (R0 passages)
for f in sorted(glob.glob(P('content/private/close_reading/*.json'))):
    d = json.load(open(f, encoding='utf-8'))
    add(d['report']['pdf_sha256'], 'close_reading', d['id'], 'passages ' + ', '.join('%s p%s' % (p['id'], p['page']) for p in d['passages']),
        'learners may read originals (D-017); learner area not built', os.path.relpath(f, ROOT))
# extracted full texts (source cards)
for f in sorted(glob.glob(P('content/private/reports/*.json'))):
    d = json.load(open(f, encoding='utf-8'))
    sha = d.get('pdf_sha256') or d.get('sha256')
    if sha: add(sha, 'extracted_text', None, 'source card', None, os.path.relpath(f, ROOT))
out = P('content/private/library/usage_v1/usage.jsonl')
with open(out, 'w', encoding='utf-8') as fh:
    for r in rows: fh.write(json.dumps(r, ensure_ascii=False) + '\n')
miss = [r for r in rows if not r['catalog_match']]
print('rows', len(rows), 'by use', {u: sum(r['use'] == u for r in rows) for u in sorted({r['use'] for r in rows})}, 'unmatched', len(miss))
for r in miss: print('  unmatched', r['use'], r['lesson'], r['recorded_from'])
