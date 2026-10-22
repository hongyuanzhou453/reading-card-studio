#!/usr/bin/env python3
"""E-045 synthetic tests; fixtures retained, no cleanup/deletion or real text.

cases.json supplies invented parsing cases. Minimal PDFs/databases and build
outputs are created ONLY below tmp/codex_runs/E-045/synthetic-*/.
Run: PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_build_catalog_v1_1.py
"""
import sys
sys.dont_write_bytecode = True

from contextlib import redirect_stdout, closing
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import build_catalog_v1_1 as c

CASES = json.loads((Path(__file__).parent / 'fixtures_v1_1/cases.json').read_text())


def synthetic_pdf(page_lines):
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'']
    kids = []
    font_id = 3 + len(page_lines) * 2
    for lines in page_lines:
        page_id = len(objects) + 1
        kids.append(f'{page_id} 0 R')
        objects.append((f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] '
                        f'/Resources << /Font << /F1 {font_id} 0 R >> >> '
                        f'/Contents {page_id + 1} 0 R >>').encode())
        parts = ['BT /F1 10 Tf 40 750 Td']
        for line in lines:
            escaped = line.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
            parts.append(f'({escaped}) Tj 0 -12 Td')
        parts.append('ET')
        stream = '\n'.join(parts).encode('ascii')
        objects.append(b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream')
    objects[1] = f'<< /Type /Pages /Count {len(kids)} /Kids [{" ".join(kids)}] >>'.encode()
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    output = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f'{number} 0 obj\n'.encode() + obj + b'\nendobj\n')
    xref = len(output)
    output.extend(f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode())
    for offset in offsets[1:]:
        output.extend(f'{offset:010d} 00000 n \n'.encode())
    output.extend(f'trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    return bytes(output)


def row(path='a.pdf', **overrides):
    data = dict(filepath=path, filename=Path(path).name, broker='Invented Broker', pub_date='2025-12-22',
                date_meta='2026-01-13', date_folder='2026-01-13', readable_class='text', probe_pages=2,
                is_industry_report=0, company_name='Invented Company', stock_code='FAKE.US',
                year_folder='2026年', month_folder='1月', date_status='unparsable')
    data.update(overrides)
    return data


class ParsingTests(unittest.TestCase):
    def test_readability_boundaries(self):
        cases = [([(100, 0), (100, 0), (0, 0)], 'text'),
                 ([(99, 0), (100, 0), (0, 0)], 'thin'),
                 ([(19, 19), (19, 19), (19, 19)], 'image'),
                 ([(20, 0), (0, 0), (0, 0)], 'thin'),
                 ([(0, 20), (0, 0), (0, 0)], 'zh'),
                 ([(100, 101), (100, 101), (0, 0)], 'text'),
                 ([(10, 25), (20, 60), (1, 1)], 'zh'),
                 ([(101, 0), (0, 0), (101, 0)], 'thin')]
        for counts, expected in cases:
            with self.subTest(counts=counts):
                self.assertEqual(c.readable_class(counts), expected)
        self.assertEqual(c.readable_class([(0, 0)] * 3, ['failure']), 'thin')

    def test_word_and_cjk_counts(self):
        self.assertEqual(c.page_counts("One can't alpha-beta 中文123"), (3, 2))

    def test_date_formats_and_ambiguity(self):
        for text, expected in CASES['dates']:
            with self.subTest(text=text):
                got = c.parse_pub_date(text)
                self.assertEqual(got['pub_date'], expected)
                if expected:
                    self.assertTrue(got['pub_date_source'].startswith('page1:'))

    def test_rating_price_cases(self):
        for case in CASES['prices']:
            with self.subTest(text=case['text']):
                got = c.parse_rating_pt(case['text'])
                self.assertEqual((got['rating_label'], got['pt_value'], got['pt_currency'], got['pt_prev']),
                                 (case['rating'], case['value'], case['currency'], case['prev']))

    def test_full_rating_vocabulary(self):
        labels = ['Buy', 'Sell', 'Hold', 'Neutral', 'Overweight', 'Equal-weight', 'Underweight',
                  'Outperform', 'Underperform', 'Market Perform', 'Sector Perform', 'Peer Perform',
                  'Accumulate', 'Reduce', 'Not Rated']
        for label in labels:
            self.assertEqual(c.parse_rating_pt('Rating: ' + label)['rating_label'], label)

    def test_low_confidence_and_previous_not_current(self):
        self.assertEqual(c.parse_rating_pt('Rating: Buy\nRating: Sell')['low_confidence'], 1)
        self.assertEqual(c.parse_rating_pt('Target Price see details')['pt_low_confidence'], 1)
        self.assertIsNone(c.parse_rating_pt('Previous Price Target USD 44')['pt_value'])
        self.assertIsNone(c.parse_rating_pt('Target Price from USD 44 to USD 55')['pt_value'])
        self.assertEqual(c.parse_rating_pt('Price Target: 44')['pt_low_confidence'], 1)

    def test_single_stock_gate(self):
        self.assertTrue(c.single_stock(row()))
        self.assertFalse(c.single_stock(row(is_industry_report=1)))
        self.assertFalse(c.single_stock(row(stock_code='A.US,B.US')))
        self.assertFalse(c.single_stock(row(company_name='', stock_code='')))
        self.assertIsNone(c.parse_rating_pt('Rating: Buy\nPrice Target HKD 40', False)['rating_label'])

    def test_normalized_title_suffixes(self):
        self.assertEqual(c.normalized_title('Broker- Sample Title-251222-aabbccdd【12页】 (copy).pdf'),
                         c.normalized_title('broker-SampleTitle-251222-1234abcd.pdf'))
        self.assertNotEqual(c.normalized_title('A sample.pdf'), c.normalized_title('Another sample.pdf'))

    def test_jaccard_boundary(self):
        self.assertEqual(c.jaccard(set(range(9)), set(range(10))), .9)
        self.assertLess(c.jaccard(set(range(8)), set(range(10))), .9)
        self.assertEqual(c.jaccard(set(), set()), 0)
        self.assertEqual(c.shingles('one two three four five six seven'), b'')

    def test_version_title_canonical_priority(self):
        rows = [row('a', filename='Title-251222-aabbccdd.pdf', readable_class='image', probe_pages=10),
                row('b', filename='Title-251222-11223344.pdf', probe_pages=2),
                row('c', filename='Title-251222-deadbeef.pdf', probe_pages=3, date_meta='2026-01-14'),
                row('d', filename='Title-251222-baadbeef.pdf', probe_pages=3)]
        stats = c.group_versions(rows, {})
        self.assertEqual(stats['merged_records'], 3)
        self.assertEqual([r['canonical'] for r in rows], [0, 0, 0, 1])

    def test_version_date_and_broker_gates(self):
        rows = [row('a', filename='Same.pdf'), row('b', filename='Same.pdf', broker='Other'),
                row('c', filename='Same.pdf', pub_date='2025-12-23'),
                row('d', filename='Same.pdf', pub_date=None),
                row('e', filename='Same.pdf', pub_date=None),
                row('f', filename='Same.pdf', pub_date=None, date_meta=None),
                row('g', filename='Same.pdf', pub_date=None, date_meta=None)]
        stats = c.group_versions(rows, {})
        self.assertEqual(stats['merged_records'], 1)
        self.assertEqual(rows[3]['version_group'], rows[4]['version_group'])

    def test_version_shingle_and_transitive_group(self):
        packed = lambda values: b''.join(c.struct.pack('>Q', x) for x in values)
        rows = [row('a'), row('b'), row('c')]
        signatures = {'a': packed(range(9)), 'b': packed(range(10)), 'c': packed(range(1, 10))}
        stats = c.group_versions(rows, signatures)
        self.assertEqual(stats['multi_version_groups'], 1)
        self.assertEqual(stats['shingle_edges'], 2)
        c.group_versions([row('a'), row('b')], {'a': packed(range(8)), 'b': packed(range(10))})


class IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c.RUN_ROOT.mkdir(parents=True, exist_ok=True)
        cls.base = Path(tempfile.mkdtemp(prefix='synthetic-', dir=c.RUN_ROOT))

    def setUp(self):
        self.work = Path(tempfile.mkdtemp(prefix='case-', dir=self.base))
        self.root = self.work / 'library'
        self.root.mkdir()
        self.output = self.work / 'result'
        self.source = self.work / 'v1.sqlite'
        self.relative = '2026年/1月/1.13/Synthetic-260113.pdf'
        path = self.root / self.relative
        path.parent.mkdir(parents=True)
        lines = ['22 December 2025', 'Rating: Buy', 'Price Target: HKD 33.00 (from HKD 32.00)']
        lines += ['invented alpha beta gamma delta epsilon zeta eta theta kappa'] * 11
        path.write_bytes(synthetic_pdf([lines, ['word ' * 10] * 11, ['last invented page']]))
        self.original = row(self.relative)
        for key in ['pub_date', 'readable_class', 'probe_pages']:
            self.original.pop(key)
        self.original.update(custom_v1_field='unchanged')
        with closing(sqlite3.connect(self.source)) as db, db:
            fields = [f'"{k}" ' + ('INTEGER' if isinstance(v, int) else 'TEXT') +
                      (' PRIMARY KEY' if k == 'filepath' else '') for k, v in self.original.items()]
            db.execute('CREATE TABLE catalog (' + ','.join(fields) + ')')
            db.execute('INSERT INTO catalog VALUES (' + ','.join('?' for _ in fields) + ')', tuple(self.original.values()))

    def args(self, *extra):
        return c.parser().parse_args(['--input', str(self.source), '--library-root', str(self.root),
                                     '--output', str(self.output), '--workers', '2', *extra])

    def build(self, *extra):
        with redirect_stdout(io.StringIO()):
            return c.build(self.args(*extra))

    def test_build_tools_sqlite_preservation_no_body_and_audits(self):
        before = hashlib.sha256(self.source.read_bytes()).digest()
        log = self.build()
        self.assertEqual(log['processed'], 1)
        self.assertEqual(log['counts']['error_records'], 0)
        self.assertEqual(log['counts']['text'], 1)
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).digest(), before)
        with closing(sqlite3.connect(self.output / 'catalog.sqlite')) as db:
            db.row_factory = sqlite3.Row
            saved = dict(db.execute('SELECT * FROM catalog').fetchone())
            self.assertEqual({k: saved[k] for k in self.original}, self.original)
            self.assertEqual(saved['pub_date'], '2025-12-22')
            self.assertEqual(saved['pub_date_conflict'], 1)
            self.assertEqual((saved['rating_label'], saved['pt_value'], saved['pt_prev']), ('Buy', 33, 32))
            self.assertEqual(db.execute('PRAGMA quick_check').fetchone()[0], 'ok')
        for path in self.output.iterdir():
            self.assertNotIn(b'invented alpha beta gamma', path.read_bytes())
            self.assertNotIn(b'signature', path.read_bytes())
        self.assertEqual(sum(a['incorrect'] + a['errors'] for a in log['audit'].values()), 0)

    def test_resume_and_interrupted_checkpoint(self):
        self.build('--no-audit')
        with (self.output / 'checkpoint.jsonl').open('a') as f:
            f.write('{"partial":')
        result = self.build('--no-audit')
        self.assertEqual(result['reused'], 1)
        self.assertGreaterEqual(result['ignored_checkpoint_lines'], 1)
        result = self.build('--no-audit')
        self.assertEqual(result['reused'], 1)

    def test_resume_source_change_remeasures(self):
        self.build('--no-audit')
        with (self.root / self.relative).open('ab') as f:
            f.write(b'\n% invented revision\n')
        self.assertEqual(self.build('--no-audit')['measured'], 1)

    def test_error_pdf_is_thin_and_retried(self):
        (self.root / self.relative).write_bytes(b'not a synthetic pdf')
        result = self.build('--no-audit')
        self.assertEqual(result['counts']['error_records'], 1)
        self.assertEqual(result['counts']['thin'], 1)
        self.assertEqual(self.build('--no-audit')['measured'], 1)

    def test_reads_only_three_pages(self):
        with patch.object(c, 'tool_output', return_value=('Pages: 12\n', None)), patch.object(c, 'read_page', return_value=('invented words', None)) as read:
            result = c.measure_job((self.original, str(self.root), 10, None))
        self.assertEqual([call.args[1] for call in read.call_args_list], [1, 2, 12])
        self.assertEqual(result['data']['sampled_pages'], '[1,2,12]')

    def test_one_page_never_text(self):
        with patch.object(c, 'tool_output', return_value=('Pages: 1\n', None)), patch.object(c, 'read_page', return_value=('word ' * 120, None)) as read:
            result = c.measure_job((self.original, str(self.root), 10, None))
        self.assertEqual(read.call_count, 1)
        self.assertEqual(result['data']['readable_class'], 'thin')

    def test_dates_conflict_boundary(self):
        for meta, conflict in [('2025-12-25', 0), ('2025-12-26', 1), (None, 0)]:
            changed = {**self.original, 'date_meta': meta}
            result = c.measure_job((changed, str(self.root), 10, None))
            self.assertEqual(result['data']['pub_date_conflict'], conflict)

    def test_tool_output_suppresses_stderr_and_exception_payload(self):
        with patch.object(c.subprocess, 'run', side_effect=subprocess.TimeoutExpired('tool', 1, output=b'private invented content')):
            output, error = c.tool_output(['tool'], 1)
        self.assertIsNone(output)
        self.assertEqual(error, 'timeout')

    def test_guards_and_dry_run(self):
        with self.assertRaises(ValueError):
            c.validate_args(self.args('--workers', '5'))
        with self.assertRaises(ValueError):
            c.validate_args(self.args('--output', str(self.root / 'bad')))
        with self.assertRaises(ValueError):
            c.safe_source(self.root, '../rag_data/reports.db')
        self.assertEqual(self.build('--dry-run')['records'], 1)
        self.assertFalse(self.output.exists())


if __name__ == '__main__':
    unittest.main(verbosity=1)
