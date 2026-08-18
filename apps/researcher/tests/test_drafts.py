from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [
    str(_ROOT / "apps" / "researcher" / "src"),
    str(_ROOT / "packages" / "contracts" / "gen" / "python"),
]

from space_centre_researcher.drafts import (
    BATCH_SIZE,
    DraftError,
    after_public_id,
    chunk_drafts,
    load_drafts,
    normalize_draft,
)


def _draft(public_id: str, **overrides: object) -> dict:
    row: dict = {
        "public_id": public_id,
        "class": "orbital",
        "status": "success",
        "net": "1957-10-04T19:28:34Z",
        "net_precision": "second",
        "name": public_id,
    }
    row.update(overrides)
    return row


class NormalizeDraftTests(unittest.TestCase):
    def test_required_fields(self) -> None:
        with self.assertRaises(DraftError) as ctx:
            normalize_draft({"public_id": "1957-001"}, label="x")
        self.assertIn("missing", str(ctx.exception))

    def test_rejects_unknown_fields(self) -> None:
        with self.assertRaises(DraftError) as ctx:
            normalize_draft(_draft("1957-001", pad="Baikonur"), label="x")
        self.assertIn("unknown fields pad", str(ctx.exception))

    def test_rejects_featured_true(self) -> None:
        with self.assertRaises(DraftError):
            normalize_draft(_draft("1957-001", featured=True), label="x")

    def test_omits_featured_false(self) -> None:
        draft = normalize_draft(_draft("1957-001", featured=False), label="x")
        self.assertNotIn("featured", draft)


class LoadDraftsTests(unittest.TestCase):
    def test_single_object_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "one.json"
            path.write_text(json.dumps(_draft("1957-001")), encoding="utf-8")
            drafts = load_drafts(path)
        self.assertEqual([d["public_id"] for d in drafts], ["1957-001"])

    def test_items_envelope_and_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "a.json").write_text(
                json.dumps({"items": [_draft("1957-001"), _draft("1958-001")]}),
                encoding="utf-8",
            )
            (root / "nested").mkdir()
            (root / "nested" / "b.json").write_text(
                json.dumps([_draft("1959-001")]),
                encoding="utf-8",
            )
            drafts = load_drafts(root)
        self.assertEqual(
            [d["public_id"] for d in drafts],
            ["1957-001", "1958-001", "1959-001"],
        )

    def test_duplicate_public_id(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "dup.json"
            path.write_text(
                json.dumps([_draft("1957-001"), _draft("1957-001", name="other")]),
                encoding="utf-8",
            )
            with self.assertRaises(DraftError) as ctx:
                load_drafts(path)
        self.assertIn("duplicate public_id", str(ctx.exception))


class ResumeAndBatchTests(unittest.TestCase):
    def test_after_public_id_is_exclusive(self) -> None:
        drafts = [_draft(pid) for pid in ("1957-001", "1958-001", "1959-001")]
        pending = after_public_id(drafts, "1958-001")  # type: ignore[arg-type]
        self.assertEqual([d["public_id"] for d in pending], ["1959-001"])

    def test_chunks_are_at_most_100(self) -> None:
        drafts = [_draft(f"id-{i:04d}") for i in range(250)]
        batches = chunk_drafts(drafts)  # type: ignore[arg-type]
        self.assertEqual(len(batches), 3)
        self.assertEqual(len(batches[0]), BATCH_SIZE)
        self.assertEqual(len(batches[1]), BATCH_SIZE)
        self.assertEqual(len(batches[2]), 50)


if __name__ == "__main__":
    unittest.main()
