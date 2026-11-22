#!/usr/bin/env python3
"""Unit tests for Z-003 pair_views.py using synthetic fixtures (stdlib unittest only).

Run: python3 -B scripts/views/test_pair_views.py
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
FIXTURES = HERE / "fixtures"
sys.path.insert(0, str(HERE))

import pair_views as pv  # noqa: E402


class PairViewsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.entities = pv.load_entities(FIXTURES / "entities.json")
        cls.factor_map, cls.unmapped = pv.load_factor_map(FIXTURES / "factor_dictionary_v1.json")
        cls.view_docs = pv.load_view_docs(FIXTURES / "rows")

    def pair_alpha(self, top: int = 10):
        return pv.pair_entity(
            "ALPHA",
            self.entities,
            self.factor_map,
            self.view_docs,
            top=top,
            base_dir=REPO,
        )

    def test_four_schemas_normalized_and_missing_fields_are_none(self):
        rows = pv.load_bank_rows_for_entities(self.entities, {"ALPHA"}, base_dir=REPO)
        schemas = {r["_schema"] for r in rows}
        self.assertEqual(
            schemas,
            {"human-read-factors/v1", "e054-factors/v1", "factor-screen/v1", "flip-screen/v1"},
        )
        by_id = {r["id"]: r for r in rows}
        # flip-screen fixture intentionally omits `page`? Wait: check omitted `horizon` on e054-1 / fs-1 / fl-1
        self.assertIsNone(by_id["e054-1"]["horizon"])
        self.assertIsNone(by_id["fs-1"]["horizon"])
        self.assertIsNone(by_id["fl-1"]["horizon"])
        self.assertIsNone(by_id["fl-1"]["page"])
        self.assertEqual(by_id["hr-1"]["horizon"], "2H26")

    def test_alias_mapping_and_unmapped_counts(self):
        meta, md = self.pair_alpha(top=10)
        self.assertEqual(meta["schema"], "zhirun-pairs/v1")
        # 1 unmapped bank row (e054-unmapped) and 1 unmapped view row (SYN-V04)
        self.assertEqual(meta["unmapped_factor_rows"], 1)
        self.assertEqual(meta["unmapped_view_rows"], 1)
        view_ids = {p["view_id"] for p in meta["pairs"]}
        bank_ids = {p["bank_row"] for p in meta["pairs"]}
        self.assertNotIn("SYN-V04", view_ids)
        self.assertNotIn("e054-unmapped", bank_ids)
        self.assertIn("unmapped", md)

    def test_date_window_exact_boundaries(self):
        meta, _ = self.pair_alpha(top=10)
        v1_pairs = [p for p in meta["pairs"] if p["view_id"] == "SYN-V01"]
        ids = {p["bank_row"] for p in v1_pairs}
        # view date is 2026-08-01: -120d = 2026-04-03 (in), -121d = 2026-04-02 (out),
        # +45d = 2026-09-15 (in), +46d = 2026-09-16 (out)
        self.assertIn("hr-in-old", ids)
        self.assertIn("hr-in-new", ids)
        self.assertNotIn("hr-out-old", ids)
        self.assertNotIn("hr-out-new", ids)
        gaps = {p["bank_row"]: p["date_gap_days"] for p in v1_pairs}
        self.assertEqual(gaps["hr-in-old"], -120)
        self.assertEqual(gaps["hr-in-new"], 45)

    def test_source_priority_and_max_two_per_broker(self):
        meta, _ = self.pair_alpha(top=10)
        v1_pairs = [p for p in meta["pairs"] if p["view_id"] == "SYN-V01"]
        # hr-1 matches source_broker=BankA + source_date=2026-08-01 -> must be ranked #1
        self.assertEqual(v1_pairs[0]["bank_row"], "hr-1")
        # BankA has 3 rows in window (hr-1, hr-2, hr-3), cap must keep at most 2
        bank_a_rows = [p["bank_row"] for p in v1_pairs if p["bank"]["broker"] == "BankA"]
        self.assertEqual(len(bank_a_rows), 2)

    def test_relations_agree_disagree_partial_and_peers(self):
        meta, _ = self.pair_alpha(top=10)
        by_view = {}
        for p in meta["pairs"]:
            by_view.setdefault(p["view_id"], []).append(p)
        # SYN-V01 (headwind) vs hr-1 (headwind)=agree, hr-2 (tailwind)=disagree, hr-in-new (neutral)=partial
        v1_rels = {p["bank_row"]: p["relation"] for p in by_view["SYN-V01"]}
        self.assertEqual(v1_rels["hr-1"], "agree")
        self.assertEqual(v1_rels["hr-in-new"], "partial")
        self.assertIn("disagree", set(v1_rels.values()))
        # SYN-V02 (ALPHA, headwind) pairs with ALPHA fs-1 (tailwind -> disagree, peer=False) BEFORE BETA peer-1 (headwind -> agree, peer=True)
        v2 = by_view["SYN-V02"]
        self.assertEqual([p["bank_row"] for p in v2], ["fs-1", "peer-1"])
        self.assertEqual(v2[0]["peer"], False)
        self.assertEqual(v2[0]["relation"], "disagree")
        self.assertEqual(v2[1]["peer"], True)
        self.assertEqual(v2[1]["relation"], "agree")
        # SYN-V03 (two_edges) vs fl-1 (tailwind) -> partial
        self.assertEqual(by_view["SYN-V03"][0]["bank_row"], "fl-1")
        self.assertEqual(by_view["SYN-V03"][0]["relation"], "partial")

    def test_scope_overlap_bonus_breaks_recency_within_bonus_window(self):
        # Construct two otherwise equal candidates: BankX is 10 days away WITH scope overlap,
        # BankY is 3 days away WITHOUT scope overlap. 10 - 15 = -5 < 3 -> BankX wins!
        entities = {
            "E1": {"id": "E1", "peers": [], "factor_files": []},
        }
        fmap = {"价格": "MEM_PRICE"}
        view_docs = [{
            "recorded_at": {"not_before": "2026-08-10"},
            "rows": [{
                "id": "V1", "entity": "E1", "factor": "价格",
                "scope": "数据中心合约价格", "polarity": "headwind",
                "status": "verified", "t_start_ms": 0, "claim_zh": "测试",
            }],
        }]
        with tempfile.TemporaryDirectory() as td:
            fp = Path(td) / "f.json"
            fp.write_text(json.dumps({
                "schema": "human-read-factors/v1",
                "factors": [
                    {"id": "B-near-no-scope", "date": "2026-08-07", "broker": "BankY", "factor": "价格",
                     "scope": "手机库存", "polarity": "headwind", "attribution": "base_case"},
                    {"id": "B-far-with-scope", "date": "2026-07-31", "broker": "BankX", "factor": "价格",
                     "scope": "数据中心报价", "polarity": "headwind", "attribution": "base_case"},
                ],
            }), encoding="utf-8")
            entities["E1"]["factor_files"] = [str(fp)]
            meta, _ = pv.pair_entity("E1", entities, fmap, view_docs, top=6)
        self.assertEqual([p["bank_row"] for p in meta["pairs"]], ["B-far-with-scope", "B-near-no-scope"])
        self.assertTrue(meta["pairs"][0]["scope_overlap"])
        self.assertFalse(meta["pairs"][1]["scope_overlap"])

    def test_cli_all_mode_and_drafts_flag(self):
        with tempfile.TemporaryDirectory() as td:
            vdir = Path(td)
            (vdir / "rows").mkdir()
            (vdir / "entities.json").write_text((FIXTURES / "entities.json").read_text(encoding="utf-8"), encoding="utf-8")
            (vdir / "factor_dictionary_v1.json").write_text((FIXTURES / "factor_dictionary_v1.json").read_text(encoding="utf-8"), encoding="utf-8")
            (vdir / "rows" / "ZR-SYN-01.json").write_text((FIXTURES / "rows" / "ZR-SYN-01.json").read_text(encoding="utf-8"), encoding="utf-8")
            # Default: only verified entities (ALPHA)
            self.assertEqual(pv.main(["--all", "--views-dir", str(vdir)]), 0)
            self.assertTrue((vdir / "pairs" / "ALPHA.json").exists())
            self.assertFalse((vdir / "pairs" / "BETA.json").exists())
            # With --drafts: BETA also runs
            self.assertEqual(pv.main(["--all", "--drafts", "--views-dir", str(vdir)]), 0)
            self.assertTrue((vdir / "pairs" / "BETA.json").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
