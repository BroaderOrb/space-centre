from __future__ import annotations

import inspect
import json
import uuid
from datetime import UTC, datetime
from typing import Any
import httpx
import pytest

from space_centre_agent.api_client import InternalApiClient
from space_centre_agent.draft import public_id_for, skeleton_draft
from space_centre_agent.ll2 import Ll2Client, Ll2Delta, find_ll2_fixtures_dir
from space_centre_agent.pipeline import DailyPipeline, run_daily, summary_input_hash
from space_centre_agent.prompts import load
from space_centre_agent.xai_client import InvokeResult

LL2_DIR = find_ll2_fixtures_dir()
TOKEN = "sc_test_ab12cd34ef56gh78ij90kl"
RUN_DATE = "2026-08-18"
NOW = datetime(2026, 8, 18, 6, 0, tzinfo=UTC)
RUN_ID = "22222222-2222-4222-8222-222222222222"
SPUTNIK_LL2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa57"
AMOS_LL2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb66"


def _uuid(key: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, key))


class FakeXai:
    model = "grok-4.6"

    def __init__(self) -> None:
        self.calls: list[str] = []

    def invoke(self, prompt: Any, payload: dict[str, Any]) -> InvokeResult:
        self.calls.append(prompt.tag)
        parsed: dict[str, Any]
        if prompt.name == "summarize_launch":
            src_id = payload["sources"][0]["id"]
            failure = payload["launch"]["status"] in {
                "failure",
                "partial_failure",
                "prelaunch_failure",
            }
            parsed = {
                "body": f"{payload['launch']['name']} flew.",
                "body_long": None,
                "cited_source_ids": [src_id],
                "needs_review": failure,
            }
        elif prompt.name == "extract_stages":
            cfg = payload["vehicle_config"]
            parsed = {
                "stages": [
                    {
                        "stage_key": item["key"],
                        "serial": None,
                        "outcome": None,
                        "sort_order": index,
                    }
                    for index, item in enumerate(cfg["stage_templates"])
                ],
                "recoveries": [],
                "visual": {
                    "family_id": cfg["family_id"],
                    "config_id": cfg["config_id"],
                    "omitted_beats": [],
                    "extra_beats": [],
                },
                "cited_source_ids": [],
                "needs_review": False,
            }
        elif prompt.name == "find_primary_sources":
            parsed = {
                "sources": [
                    {
                        "url": "https://example.test/amos-6",
                        "title": "Amos-6 notes",
                        "kind": "official_report",
                        "weight": 90,
                        "published_at": None,
                        "found_in_source_ids": [payload["sources"][0]["id"]],
                    }
                ],
                "needs_review": True,
            }
        elif prompt.name == "discover_changes":
            parsed = {"changes": []}
        else:
            parsed = {}
        return InvokeResult(
            tag=prompt.tag,
            prompt_hash=prompt.prompt_hash,
            model=self.model,
            parsed=parsed,
            tokens_in=10,
            tokens_out=5,
            ok=True,
        )


class Catalog:
    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.launches: dict[str, dict[str, Any]] = {}
        self.by_ll2: dict[str, str] = {}
        self.sources: dict[str, list[dict[str, Any]]] = {}
        self.summaries: dict[str, dict[str, Any]] = {}
        self.current_summaries: dict[str, dict[str, Any]] = {}
        self.pending_review: dict[str, bool] = {}
        self.visuals: dict[str, dict[str, Any]] = {}
        self.vehicles: dict[str, dict[str, Any]] = {}
        self.invocations: list[dict[str, Any]] = []
        self.runs: list[dict[str, Any]] = []
        self.pruned = 0
        self.previous_cursor: str | None = "2026-08-17T06:00:00Z"

    def seed_launch(self, draft: dict[str, Any], *, stages: list[dict[str, Any]] | None = None) -> str:
        launch_id = _uuid(draft["public_id"])
        existing = self.launches.get(launch_id)
        row = {
            "id": launch_id,
            "public_id": draft["public_id"],
            "class": draft["class"],
            "status": draft["status"],
            "featured": False,
            "net": draft["net"],
            "net_precision": draft["net_precision"],
            "updated_at": (existing or {}).get("updated_at") or "2026-08-16T00:00:00Z",
            "name": draft["name"],
            "vehicle_config_id": (existing or {}).get("vehicle_config_id"),
            "vehicle_family_id": draft.get("vehicle_family_id")
            or (existing or {}).get("vehicle_family_id"),
            "vehicle_config_slug": draft.get("vehicle_config_slug")
            if draft.get("vehicle_config_slug") is not None
            else (existing or {}).get("vehicle_config_slug"),
            "greyed": draft["status"] in {"scheduled", "tbd", "go", "hold"},
            "stages": list(stages) if stages is not None else list((existing or {}).get("stages") or []),
            "external_ids": list(draft.get("external_ids") or (existing or {}).get("external_ids") or []),
        }
        self.launches[launch_id] = row
        self.launches[draft["public_id"]] = row
        for ext in draft.get("external_ids") or []:
            if ext.get("system") == "ll2":
                self.by_ll2[str(ext["value"])] = launch_id
        if launch_id not in self.sources:
            self.sources[launch_id] = list(draft.get("sources") or [])
        return launch_id

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path
        method = request.method
        params = request.url.params
        body = json.loads(request.content) if request.content else {}

        if method == "POST" and path == "/v1/internal/agent/runs":
            self.runs.append({"id": RUN_ID, "status": "running"})
            return httpx.Response(200, json={"id": RUN_ID, "previousCursor": self.previous_cursor})

        if method == "GET" and path == "/v1/internal/agent/runs":
            if not self.previous_cursor:
                return httpx.Response(200, json={"items": []})
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": RUN_ID,
                            "status": "succeeded",
                            "started_at": "2026-08-17T06:00:00Z",
                            "cursor": self.previous_cursor,
                        }
                    ]
                },
            )

        if method == "GET" and path == "/v1/launches" and params.get("externalSystem") == "ll2":
            launch_id = self.by_ll2.get(params.get("externalValue", ""))
            if not launch_id:
                return httpx.Response(404, json={"error": "not_found"})
            row = self.launches[launch_id]
            return httpx.Response(
                200,
                json={
                    "id": row["id"],
                    "publicId": row["public_id"],
                    "net": row["net"],
                    "netPrecision": row["net_precision"],
                    "name": row["name"],
                    "vehicleFamily": row.get("vehicle_family_id") or "_generic",
                    "status": row["status"],
                    "greyed": row["greyed"],
                    "featured": False,
                    "hasAnimation": bool(row.get("stages")),
                    "class": row["class"],
                    "externalIds": row.get("external_ids") or [],
                },
            )

        if method == "GET" and path == "/v1/launches":
            since = params.get("updatedSince")
            items = []
            seen: set[str] = set()
            for row in self.launches.values():
                if row["id"] in seen:
                    continue
                seen.add(row["id"])
                if since and row["updated_at"] < since:
                    continue
                items.append(
                    {
                        "id": row["id"],
                        "publicId": row["public_id"],
                        "net": row["net"],
                        "netPrecision": row["net_precision"],
                        "name": row["name"],
                        "vehicleFamily": row.get("vehicle_family_id") or "_generic",
                        "status": row["status"],
                        "greyed": row["greyed"],
                        "featured": False,
                        "hasAnimation": bool(row.get("stages")),
                        "class": row["class"],
                        "externalIds": row.get("external_ids") or [],
                        "updated_at": row["updated_at"],
                    }
                )
            return httpx.Response(200, json={"items": items})

        if method == "POST" and path == "/v1/internal/launches":
            launch_id = self.seed_launch(body)
            row = self.launches[launch_id]
            row["updated_at"] = "2026-08-18T06:00:00Z"
            return httpx.Response(200, json=row)

        if path.startswith("/v1/launches/") and "/sources" in path and method == "GET":
            launch_id = self._resolve(path.split("/")[3])
            return httpx.Response(200, json={"items": self.sources.get(launch_id, [])})

        if path.startswith("/v1/launches/") and "/summary" in path and method == "GET":
            launch_id = self._resolve(path.split("/")[3])
            stored = self.summaries.get(launch_id)
            current = self.current_summaries.get(launch_id)
            if current is None and stored and stored.get("is_current"):
                current = stored
            pending = bool(self.pending_review.get(launch_id))
            if stored and stored.get("needs_review") and not stored.get("is_current"):
                pending = True
            return httpx.Response(200, json={"summary": current, "pendingReview": pending})

        if path.startswith("/v1/launches/") and "/visual" in path and method == "GET":
            launch_id = self._resolve(path.split("/")[3])
            return httpx.Response(
                200,
                json={
                    "familyId": "_generic",
                    "configId": "_generic",
                    "binding": self.visuals.get(launch_id),
                    "recoveries": [],
                    "family": {},
                },
            )

        if method == "GET" and path.startswith("/v1/launches/"):
            launch_id = self._resolve(path.rsplit("/", 1)[-1])
            if launch_id not in self.launches:
                return httpx.Response(404, json={"error": "not_found"})
            return httpx.Response(200, json=self.launches[launch_id])

        if method == "GET" and path.startswith("/v1/vehicles/"):
            family_id = path.rsplit("/", 1)[-1]
            if family_id not in self.vehicles:
                return httpx.Response(404, json={"error": "not_found"})
            return httpx.Response(200, json=self.vehicles[family_id])

        if method == "PATCH" and "/visual" in path:
            launch_id = self._resolve(path.split("/")[4])
            self.visuals[launch_id] = body
            return httpx.Response(200, json={"launch_id": launch_id, **body})

        if method == "PATCH" and path.startswith("/v1/internal/launches/"):
            launch_id = self._resolve(path.rsplit("/", 1)[-1])
            row = self.launches[launch_id]
            row.update(body)
            row["updated_at"] = "2026-08-18T06:01:00Z"
            return httpx.Response(200, json=row)

        if method == "PUT" and path.endswith("/summary"):
            launch_id = self._resolve(path.split("/")[4])
            stored = {"id": _uuid("sum-" + launch_id), "launch_id": launch_id, **body}
            self.summaries[launch_id] = stored
            if stored.get("is_current"):
                self.current_summaries[launch_id] = stored
            if stored.get("needs_review") and not stored.get("is_current"):
                self.pending_review[launch_id] = True
            return httpx.Response(200, json=stored)

        if method == "PUT" and path.endswith("/sources"):
            launch_id = self._resolve(path.split("/")[4])
            items = list(body.get("items") or [])
            self.sources[launch_id] = items
            return httpx.Response(200, json={"items": items})

        if method == "POST" and path == "/v1/internal/agent/invocations":
            self.invocations.append(body)
            return httpx.Response(200, json={"id": _uuid("inv"), **body, "created_at": "2026-08-18T06:03:00Z"})

        if method == "PATCH" and path.startswith("/v1/internal/agent/runs/"):
            return httpx.Response(
                200,
                json={
                    "id": RUN_ID,
                    "status": body.get("status"),
                    "cursor": body.get("cursor"),
                    "counts": body.get("counts"),
                    "started_at": "2026-08-18T06:00:00Z",
                    "finished_at": "2026-08-18T06:05:00Z",
                    "error": body.get("error"),
                },
            )

        if method == "POST" and path == "/v1/internal/maintenance/prune-usage":
            self.pruned += 1
            return httpx.Response(200, json={"usageEventsDeleted": 1, "idempotencyKeysDeleted": 0})

        raise AssertionError(f"unexpected {method} {path}")

    def _resolve(self, token: str) -> str:
        if token in self.launches:
            return self.launches[token]["id"]
        return token


def _launch_write_keys(requests: list[httpx.Request]) -> list[str]:
    keys = []
    for req in requests:
        key = req.headers.get("idempotency-key")
        if not key:
            continue
        if "-run-" in key or key.endswith("prune-usage"):
            continue
        keys.append(key)
    return keys


def _api(catalog: Catalog) -> InternalApiClient:
    return InternalApiClient(
        service_token=TOKEN,
        transport=httpx.MockTransport(catalog.handle),
        sleeper=lambda _s: None,
    )


def _ll2() -> Ll2Client:
    return Ll2Client(offline=True, fixtures_dir=LL2_DIR)


def _sputnik_record() -> dict[str, Any]:
    page = json.loads((LL2_DIR / "changed-001.json").read_text(encoding="utf-8"))
    return page["results"][0]


def test_daily_run_upserts_and_summarizes_from_recorded_ll2() -> None:
    catalog = Catalog()
    existing = skeleton_draft(_sputnik_record(), retrieved_at="2026-08-16T00:00:00Z")
    catalog.seed_launch(
        existing,
        stages=[{"id": _uuid("s1"), "launch_id": "x", "stage_template_id": _uuid("t"), "sort_order": 0}],
    )
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=50, now=NOW)
    assert report.ok
    assert report.previous_cursor == "2026-08-17T06:00:00Z"
    assert report.counts["launches_touched"] == 4
    assert report.counts["errors"] == 0
    assert catalog.pruned == 1
    public_ids = {
        json.loads(req.content)["public_id"]
        for req in catalog.requests
        if req.method == "POST" and req.url.path == "/v1/internal/launches"
    }
    assert "sc-19571004-sputnik-1" in public_ids
    assert "sc-20160901-amos-6" in public_ids
    assert any(tag.startswith("find_primary_sources@") for tag in xai.calls)
    assert any(tag.startswith("summarize_launch@") for tag in xai.calls)
    amos_id = catalog.by_ll2[AMOS_LL2]
    amos_summary = catalog.summaries[amos_id]
    assert amos_summary["needs_review"] is True
    assert amos_summary["is_current"] is False
    assert amos_summary["created_by"] == "agent"
    sputnik_id = catalog.by_ll2[SPUTNIK_LL2]
    assert catalog.summaries[sputnik_id]["is_current"] is True
    assert catalog.summaries[sputnik_id]["needs_review"] is False
    paths = [req.url.path for req in catalog.requests]
    assert "/v1/internal/launches:batch" not in paths
    assert not any(path.startswith("/v1/admin/") for path in paths)
    run_patch = [req for req in catalog.requests if req.method == "PATCH" and "/agent/runs/" in req.url.path]
    assert json.loads(run_patch[-1].content)["status"] == "succeeded"


def test_extract_stages_when_graph_missing() -> None:
    catalog = Catalog()
    catalog.vehicles["r-7"] = {
        "id": _uuid("veh-r7"),
        "family_id": "r-7",
        "display_name": "R-7",
        "configs": [
            {
                "id": _uuid("cfg-r7"),
                "vehicle_id": _uuid("veh-r7"),
                "slug": "sputnik-8k71ps",
                "display_name": "Sputnik 8K71PS",
                "stage_templates": [
                    {
                        "id": _uuid("st-core"),
                        "vehicle_config_id": _uuid("cfg-r7"),
                        "key": "core",
                        "role": "core",
                        "count": 1,
                        "recoverable": False,
                        "draw_order": 0,
                    }
                ],
            }
        ],
    }
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
    assert report.ok
    assert any(tag.startswith("extract_stages@") for tag in xai.calls)
    sputnik_id = catalog.by_ll2[SPUTNIK_LL2]
    assert catalog.launches[sputnik_id]["stages"]
    assert catalog.visuals[sputnik_id]["family_id"] == "r-7"


def test_next_cursor_uses_unprocessed_barrier() -> None:
    pipe = object.__new__(DailyPipeline)
    delta = Ll2Delta(complete=False)
    assert pipe._next_cursor("prev", delta, ["T0"], ["T1"]) == "T1"
    assert pipe._next_cursor("prev", delta, ["T1"], ["T1"]) == "prev"
    assert pipe._next_cursor("prev", delta, [], ["T1"]) == "prev"


def test_limit_is_incremental_and_advances_cursor() -> None:
    catalog = Catalog()
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        first = run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
        first_ids = [
            json.loads(req.content)["public_id"]
            for req in catalog.requests
            if req.method == "POST" and req.url.path == "/v1/internal/launches"
        ]
        assert first.ok
        assert first.counts["launches_touched"] == 1
        assert first_ids == ["sc-19571004-sputnik-1"]
        # Inclusive fetch: cursor is Amos's stamp so Sputnik is not pulled again.
        assert first.cursor == "2026-08-18T02:00:00Z"

        catalog.previous_cursor = first.cursor
        catalog.requests.clear()
        second = run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
        second_ids = [
            json.loads(req.content)["public_id"]
            for req in catalog.requests
            if req.method == "POST" and req.url.path == "/v1/internal/launches"
        ]
    assert second.ok
    assert second.counts["launches_touched"] == 1
    assert second_ids == ["sc-20160901-amos-6"]


def test_rerun_reuses_idempotency_keys() -> None:
    catalog = Catalog()
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
        keys_first = _launch_write_keys(catalog.requests)
        catalog.requests.clear()
        run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
        keys_second = _launch_write_keys(catalog.requests)
    assert keys_first
    assert keys_second
    assert set(keys_second) <= set(keys_first)
    assert any(key.endswith("-skel") for key in keys_second)


def test_unchanged_input_hash_skips_summarize() -> None:
    catalog = Catalog()
    record = _sputnik_record()
    draft = skeleton_draft(record, retrieved_at="2026-08-16T00:00:00Z")
    launch_id = catalog.seed_launch(
        draft,
        stages=[{"id": _uuid("s1"), "launch_id": "x", "stage_template_id": _uuid("t"), "sort_order": 0}],
    )
    prompt = load("summarize_launch@active")
    catalog.summaries[launch_id] = {
        "id": _uuid("sum"),
        "launch_id": launch_id,
        "body": "already written",
        "prompt_tag": prompt.tag,
        "prompt_hash": prompt.prompt_hash,
        "input_hash": summary_input_hash(
            status="success",
            sources=catalog.sources[launch_id],
            prompt_tag=prompt.tag,
            prompt_hash=prompt.prompt_hash,
        ),
        "created_by": "agent",
        "needs_review": False,
        "is_current": True,
    }
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
    assert report.ok
    assert not any(tag.startswith("summarize_launch@") for tag in xai.calls)


def test_ll2_429_still_succeeds() -> None:
    catalog = Catalog()
    xai = FakeXai()
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(429, json={"detail": "throttled"})

    ll2 = Ll2Client(api_key="ll2-test-secret", transport=httpx.MockTransport(handler))
    with _api(catalog) as api:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=5, now=NOW)
    assert report.ok
    assert report.stopped_on_429 is True
    assert report.counts["launches_touched"] == 0
    assert catalog.pruned == 1


def test_unhandled_error_marks_run_failed() -> None:
    catalog = Catalog()

    class Boom(Ll2Client):
        def fetch_since(self, cursor, *, now=None, lookback=None):  # type: ignore[no-untyped-def]
            raise RuntimeError("ll2 exploded")

    with _api(catalog) as api:
        report = run_daily(api, Boom(offline=True), FakeXai(), date=RUN_DATE, limit=5, now=NOW)
    assert report.ok is False
    assert "ll2 exploded" in (report.error or "")
    patches = [
        json.loads(req.content)
        for req in catalog.requests
        if req.method == "PATCH" and "/agent/runs/" in req.url.path
    ]
    assert patches[-1]["status"] == "failed"


def test_pipeline_has_no_db_or_researcher() -> None:
    import space_centre_agent.draft as draft
    import space_centre_agent.ll2 as ll2
    import space_centre_agent.pipeline as pipeline

    blob = inspect.getsource(pipeline) + inspect.getsource(ll2) + inspect.getsource(draft)
    assert "os.environ.get(\"DATABASE_URL\"" not in blob
    assert "os.environ[\"DATABASE_URL\"]" not in blob
    assert "space_centre_researcher" not in blob
    assert "psycopg" not in blob
    assert "sqlalchemy" not in blob


def test_offline_pipeline_uses_fixtures_without_api_reads() -> None:
    catalog = Catalog()
    with InternalApiClient(dry_run=True, sleeper=lambda _s: None) as api, _ll2() as ll2:
        report = run_daily(api, ll2, None, date=RUN_DATE, limit=2, offline=True, now=NOW)
    assert report.ok
    assert report.offline is True
    assert report.dry_run is True
    assert report.counts["launches_touched"] == 2
    assert report.counts["invocations"] == 0
    assert catalog.requests == []


def _updated_since_values(requests: list[httpx.Request]) -> list[str]:
    values = []
    for req in requests:
        if req.method != "GET" or req.url.path != "/v1/launches":
            continue
        since = req.url.params.get("updatedSince")
        if since:
            values.append(since)
    return values


def test_null_cursor_does_not_page_full_catalog() -> None:
    catalog = Catalog()
    catalog.previous_cursor = None
    catalog.seed_launch(
        {
            "public_id": "sc-19610131-old",
            "class": "orbital",
            "status": "success",
            "net": "1961-01-31T00:00:00Z",
            "net_precision": "day",
            "name": "Old catalog row",
        }
    )
    old_id = _uuid("sc-19610131-old")
    catalog.launches[old_id]["updated_at"] = "1961-01-31T00:00:00Z"
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=50, now=NOW)
    since_values = _updated_since_values(catalog.requests)
    assert since_values
    assert all(value == "2026-08-17T06:00:00Z" for value in since_values)
    assert report.counts["launches_touched"] == 4
    upserted = {
        json.loads(req.content)["public_id"]
        for req in catalog.requests
        if req.method == "POST" and req.url.path == "/v1/internal/launches"
    }
    assert "sc-19610131-old" not in upserted


def test_dry_run_reads_last_succeeded_cursor() -> None:
    catalog = Catalog()
    catalog.previous_cursor = "2026-08-17T06:00:00Z"
    api = InternalApiClient(
        dry_run=True,
        transport=httpx.MockTransport(catalog.handle),
        sleeper=lambda _s: None,
    )
    with api, _ll2() as ll2:
        report = run_daily(api, ll2, FakeXai(), date=RUN_DATE, limit=1, now=NOW)
    assert report.previous_cursor == "2026-08-17T06:00:00Z"
    assert "2026-08-17T06:00:00Z" in _updated_since_values(catalog.requests)
    assert any(
        req.method == "GET" and req.url.path == "/v1/internal/agent/runs" for req in catalog.requests
    )


def test_failure_pending_review_skips_resummarize() -> None:
    catalog = Catalog()
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        first = run_daily(api, ll2, xai, date=RUN_DATE, limit=50, now=NOW)
        first_summaries = [tag for tag in xai.calls if tag.startswith("summarize_launch@")]
        xai.calls.clear()
        second = run_daily(api, ll2, xai, date=RUN_DATE, limit=50, now=NOW)
    assert first.ok and second.ok
    assert first_summaries
    amos_id = catalog.by_ll2[AMOS_LL2]
    assert catalog.pending_review.get(amos_id) is True
    assert catalog.summaries[amos_id]["is_current"] is False
    assert not any(tag.startswith("summarize_launch@") for tag in xai.calls)


def test_cursor_does_not_advance_past_failed_row() -> None:
    class FailSputnik(Catalog):
        def handle(self, request: httpx.Request) -> httpx.Response:
            if request.method == "POST" and request.url.path == "/v1/internal/launches":
                body = json.loads(request.content) if request.content else {}
                if body.get("public_id") == "sc-19571004-sputnik-1":
                    return httpx.Response(500, json={"error": "boom"})
            return super().handle(request)

    catalog = FailSputnik()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, FakeXai(), date=RUN_DATE, limit=50, now=NOW)
    assert report.ok
    assert report.cursor == "2026-08-17T06:00:00Z"
    assert report.counts["errors"] >= 1


def test_extract_when_vehicle_config_slug_changes() -> None:
    catalog = Catalog()
    existing = skeleton_draft(_sputnik_record(), retrieved_at="2026-08-16T00:00:00Z")
    existing["vehicle_config_slug"] = "r-7-old"
    catalog.seed_launch(
        existing,
        stages=[
            {
                "id": _uuid("s1"),
                "launch_id": "x",
                "stage_template_id": _uuid("t"),
                "sort_order": 0,
            }
        ],
    )
    catalog.vehicles["r-7"] = {
        "id": _uuid("veh-r7"),
        "family_id": "r-7",
        "display_name": "R-7",
        "configs": [
            {
                "id": _uuid("cfg-r7"),
                "vehicle_id": _uuid("veh-r7"),
                "slug": "sputnik-8k71ps",
                "display_name": "Sputnik 8K71PS",
                "stage_templates": [
                    {
                        "id": _uuid("st-core"),
                        "vehicle_config_id": _uuid("cfg-r7"),
                        "key": "core",
                        "role": "core",
                        "count": 1,
                        "recoverable": False,
                        "draw_order": 0,
                    }
                ],
            }
        ],
    }
    xai = FakeXai()
    with _api(catalog) as api, _ll2() as ll2:
        report = run_daily(api, ll2, xai, date=RUN_DATE, limit=1, now=NOW)
    assert report.ok
    assert any(tag.startswith("extract_stages@") for tag in xai.calls)
