from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

_ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [
    str(_ROOT / "apps" / "researcher" / "src"),
    str(_ROOT / "packages" / "contracts" / "gen" / "python"),
]

from space_centre_researcher.drafts import after_public_id, chunk_drafts
from space_centre_researcher.http import ApiError
from space_centre_researcher.promote import (
    PromoteError,
    diff_drafts,
    run_promote,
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


class FakeClient:
    def __init__(
        self,
        *,
        pages: list[dict[str, Any]] | None = None,
        batch_responses: list[Any] | None = None,
        get_error: Exception | None = None,
        post_error: Exception | None = None,
    ) -> None:
        self.pages = list(pages or [])
        self.batch_responses = list(batch_responses or [])
        self.get_error = get_error
        self.post_error = post_error
        self.posts: list[dict[str, Any]] = []

    def get_json(self, path: str, query: dict[str, str] | None = None) -> Any:
        if self.get_error:
            raise self.get_error
        if not self.pages:
            return {"items": []}
        return self.pages.pop(0)

    def post_json(
        self,
        path: str,
        json_body: Any,
        *,
        idempotency_key: str | None = None,
    ) -> Any:
        self.posts.append(
            {"path": path, "body": json_body, "idempotency_key": idempotency_key}
        )
        if self.post_error:
            raise self.post_error
        if self.batch_responses:
            return self.batch_responses.pop(0)
        items = json_body["items"]
        return {
            "results": [{"public_id": row["public_id"], "ok": True} for row in items],
            "nextPromoteCursor": items[-1]["public_id"],
        }


class DiffTests(unittest.TestCase):
    def test_create_update_same(self) -> None:
        drafts = [
            _draft("1957-001", name="Sputnik 1"),
            _draft("1958-001", name="Explorer", status="failure"),
            _draft("1959-001", name="New"),
        ]
        remote = {
            "1957-001": {
                "publicId": "1957-001",
                "name": "Sputnik 1",
                "net": "1957-10-04T19:28:34Z",
                "netPrecision": "second",
                "class": "orbital",
                "status": "success",
            },
            "1958-001": {
                "publicId": "1958-001",
                "name": "Explorer",
                "net": "1957-10-04T19:28:34Z",
                "netPrecision": "second",
                "class": "orbital",
                "status": "success",
            },
            "1960-001": {"publicId": "1960-001", "name": "Only remote"},
        }
        diff = diff_drafts(drafts, remote)  # type: ignore[arg-type]
        self.assertEqual([r.public_id for r in diff.sames], ["1957-001"])
        self.assertEqual([r.public_id for r in diff.updates], ["1958-001"])
        self.assertEqual(diff.updates[0].changes[0].field, "status")
        self.assertEqual([r.public_id for r in diff.creates], ["1959-001"])
        self.assertEqual(diff.remote_only, ("1960-001",))


class RunPromoteTests(unittest.TestCase):
    def _write(self, rows: list[dict]) -> Path:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "drafts.json"
        path.write_text(json.dumps({"items": rows}), encoding="utf-8")
        return path

    def test_dry_run_does_not_post(self) -> None:
        path = self._write([_draft("1957-001", name="Sputnik 1")])
        client = FakeClient(
            pages=[
                {
                    "items": [
                        {
                            "publicId": "1957-001",
                            "name": "Old name",
                            "net": "1957-10-04T19:28:34Z",
                            "netPrecision": "second",
                            "class": "orbital",
                            "status": "success",
                        }
                    ]
                }
            ]
        )
        out = io.StringIO()
        err = io.StringIO()
        code = run_promote(
            path=path,
            dry_run=True,
            after_public_id=None,
            base_url="http://127.0.0.1:8080",
            token=None,
            client=client,  # type: ignore[arg-type]
            out=out,
            err=err,
        )
        self.assertEqual(code, 0)
        self.assertEqual(client.posts, [])
        self.assertIn("update=1", out.getvalue())
        self.assertIn("name 'Old name'->'Sputnik 1'", out.getvalue())

    def test_posts_batches_with_after_public_id_resume(self) -> None:
        rows = [_draft(f"id-{i:03d}") for i in range(5)]
        path = self._write(rows)
        client = FakeClient()
        out = io.StringIO()
        code = run_promote(
            path=path,
            dry_run=False,
            after_public_id="id-001",
            base_url="http://127.0.0.1:8081",
            token="sc_test_admin",
            client=client,  # type: ignore[arg-type]
            out=out,
            err=io.StringIO(),
        )
        self.assertEqual(code, 0)
        self.assertEqual(len(client.posts), 1)
        posted = client.posts[0]
        self.assertEqual(posted["path"], "/v1/internal/launches:batch")
        ids = [row["public_id"] for row in posted["body"]["items"]]
        self.assertEqual(ids, ["id-002", "id-003", "id-004"])
        self.assertEqual(posted["body"]["afterPublicId"], "id-001")
        self.assertTrue(posted["idempotency_key"].startswith("promote-id-001-"))

    def test_live_requires_admin_token(self) -> None:
        path = self._write([_draft("1957-001")])
        with self.assertRaises(PromoteError) as ctx:
            run_promote(
                path=path,
                dry_run=False,
                after_public_id=None,
                base_url="http://127.0.0.1:8080",
                token=None,
                client=FakeClient(),  # type: ignore[arg-type]
                out=io.StringIO(),
                err=io.StringIO(),
            )
        self.assertIn("SC_ADMIN_TOKEN", str(ctx.exception))

    def test_agent_live_includes_resume_cursor(self) -> None:
        path = self._write([_draft("1957-001"), _draft("1958-001")])
        client = FakeClient(
            post_error=ApiError(
                409,
                {"error": "agent_live"},
                "http://127.0.0.1:8081/v1/internal/launches:batch",
            )
        )
        with self.assertRaises(PromoteError) as ctx:
            run_promote(
                path=path,
                dry_run=False,
                after_public_id="1957-001",
                base_url="http://127.0.0.1:8081",
                token="sc_live_x",
                client=client,  # type: ignore[arg-type]
                out=io.StringIO(),
                err=io.StringIO(),
            )
        message = str(ctx.exception)
        self.assertIn("agent_live", message)
        self.assertIn("--after-public-id 1957-001", message)

    def test_first_window_failure_does_not_hint_first_public_id(self) -> None:
        path = self._write([_draft("1957-001"), _draft("1958-001")])
        client = FakeClient(
            post_error=ApiError(
                409,
                {"error": "agent_live"},
                "http://127.0.0.1:8080/v1/internal/launches:batch",
            )
        )
        with self.assertRaises(PromoteError) as ctx:
            run_promote(
                path=path,
                dry_run=False,
                after_public_id=None,
                base_url="http://127.0.0.1:8080",
                token="sc_live_x",
                client=client,  # type: ignore[arg-type]
                out=io.StringIO(),
                err=io.StringIO(),
            )
        message = str(ctx.exception)
        self.assertIn("do not pass --after-public-id", message)
        self.assertNotIn("--after-public-id 1957-001", message)

    def test_row_failure_does_not_advance_past_window(self) -> None:
        rows = [_draft(f"id-{i:03d}") for i in range(5)]
        path = self._write(rows)
        client = FakeClient(
            batch_responses=[
                {
                    "results": [
                        {"public_id": "id-000", "ok": True},
                        {"public_id": "id-001", "ok": False, "error": "bad"},
                        {"public_id": "id-002", "ok": True},
                    ],
                    "nextPromoteCursor": "id-002",
                },
                {
                    "results": [
                        {"public_id": "id-003", "ok": True},
                        {"public_id": "id-004", "ok": True},
                    ],
                    "nextPromoteCursor": "id-004",
                },
            ]
        )
        out = io.StringIO()
        code = run_promote(
            path=path,
            dry_run=False,
            after_public_id=None,
            base_url="http://127.0.0.1:8080",
            token="sc_test_admin",
            client=client,  # type: ignore[arg-type]
            out=out,
            err=io.StringIO(),
        )
        self.assertEqual(code, 1)
        self.assertEqual(len(client.posts), 1)
        self.assertNotIn("afterPublicId", client.posts[0]["body"])
        text = out.getvalue()
        self.assertIn("do not pass --after-public-id", text)
        self.assertNotIn("--after-public-id id-002", text)

    def test_null_next_cursor_stops_without_skipping(self) -> None:
        rows = [_draft(f"id-{i:03d}") for i in range(3)]
        path = self._write(rows)
        client = FakeClient(
            batch_responses=[
                {
                    "results": [
                        {"public_id": "id-000", "ok": True},
                        {"public_id": "id-001", "ok": True},
                    ],
                    "nextPromoteCursor": None,
                }
            ]
        )
        out = io.StringIO()
        with patch(
            "space_centre_researcher.promote.chunk_drafts",
            side_effect=lambda drafts, size=100: [drafts[:2], drafts[2:]],
        ):
            code = run_promote(
                path=path,
                dry_run=False,
                after_public_id=None,
                base_url="http://127.0.0.1:8080",
                token="sc_test_admin",
                client=client,  # type: ignore[arg-type]
                out=out,
                err=io.StringIO(),
            )
        self.assertEqual(code, 1)
        self.assertEqual(len(client.posts), 1)
        text = out.getvalue()
        self.assertIn("do not skip this window", text)
        self.assertIn("do not pass --after-public-id", text)

    def test_chunk_helper_matches_openapi_cap(self) -> None:
        drafts = [_draft(f"{i:04d}") for i in range(101)]
        batches = chunk_drafts(after_public_id(drafts, None))  # type: ignore[arg-type]
        self.assertEqual(len(batches[0]), 100)
        self.assertEqual(len(batches[1]), 1)


if __name__ == "__main__":
    unittest.main()
