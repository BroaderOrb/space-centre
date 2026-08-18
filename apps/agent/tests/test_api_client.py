from __future__ import annotations

import json
import logging
from datetime import date

import httpx
import pytest

from space_centre_agent.api_client import (
    DEFAULT_BASE_URL,
    MAX_ATTEMPTS,
    FlycastTlsError,
    InternalApiClient,
    InternalApiHttpError,
    MissingServiceTokenError,
    _default_transport,
    _run_patch_slot,
    flycast_local_address,
    resolve_base_url,
)
from space_centre_agent.upsert import idempotency_key, upsert_loop
from space_centre_agent.xai_client import redact_secrets

from http_fixtures import AMOS_DRAFT, SPUTNIK_DRAFT, load_http_fixture

TOKEN = "sc_test_ab12cd34ef56gh78ij90kl"
RUN_DATE = date(2026, 8, 18)


FORBIDDEN_WRITE_PATHS = (
    "/v1/internal/launches:batch",
    "/v1/internal/launches/merge",
    "/v1/admin/keys",
    "/v1/admin/agent/runs",
)


def _queue_transport(responses: list[httpx.Response], captured: list[httpx.Request]) -> httpx.MockTransport:
    queue = list(responses)

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if not queue:
            raise AssertionError(f"unexpected extra request to {request.url}")
        return queue.pop(0)

    return httpx.MockTransport(handler)


def _json_response(name: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, json=load_http_fixture(name))


def _client(responses: list[httpx.Response], captured: list[httpx.Request] | None = None) -> InternalApiClient:
    bag = captured if captured is not None else []
    return InternalApiClient(
        service_token=TOKEN,
        transport=_queue_transport(responses, bag),
        sleeper=lambda _s: None,
    )


def test_missing_token_refuses_unless_dry_run() -> None:
    with pytest.raises(MissingServiceTokenError, match="SC_SERVICE_TOKEN"):
        InternalApiClient()
    dry = InternalApiClient(dry_run=True)
    assert dry.base_url == DEFAULT_BASE_URL
    assert TOKEN not in repr(dry)


def test_dry_run_logs_and_does_not_post(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger="space_centre_agent.api")
    captured: list[httpx.Request] = []
    client = InternalApiClient(
        service_token=TOKEN,
        dry_run=True,
        transport=_queue_transport([], captured),
        sleeper=lambda _s: None,
    )
    result = client.upsert_launch(SPUTNIK_DRAFT, date=RUN_DATE, prompt_tag="skel")
    assert result.dry_run is True
    assert result.status is None
    assert captured == []
    assert result.idempotency_key == "agent-2026-08-18-1957-001-skel"
    assert "dry-run skip POST /v1/internal/launches" in caplog.text
    assert TOKEN not in caplog.text


def test_upsert_loop_posts_each_draft_with_constructed_key() -> None:
    captured: list[httpx.Request] = []
    responses = [
        _json_response("internal_upsert_launch.json"),
        _json_response("internal_upsert_launch_amos.json"),
    ]
    with _client(responses, captured) as client:
        results = upsert_loop(
            client,
            [SPUTNIK_DRAFT, AMOS_DRAFT],
            date=RUN_DATE,
            prompt_tag="skel",
        )
    assert [item.body["public_id"] for item in results] == ["1957-001", "sc-20160901-amos-6"]
    assert len(captured) == 2
    assert [req.url.path for req in captured] == ["/v1/internal/launches", "/v1/internal/launches"]
    assert captured[0].method == "POST"
    assert captured[0].headers["idempotency-key"] == "agent-2026-08-18-1957-001-skel"
    assert captured[1].headers["idempotency-key"] == "agent-2026-08-18-sc-20160901-amos-6-skel"
    assert json.loads(captured[0].content)["public_id"] == "1957-001"
    assert captured[0].headers["authorization"] == f"Bearer {TOKEN}"
    for req in captured:
        assert req.url.path not in FORBIDDEN_WRITE_PATHS


def test_dry_run_upsert_loop_writes_nothing() -> None:
    captured: list[httpx.Request] = []
    client = InternalApiClient(
        dry_run=True,
        transport=_queue_transport([], captured),
    )
    results = upsert_loop(client, [SPUTNIK_DRAFT, AMOS_DRAFT], date="2026-08-18", prompt_tag="skel")
    assert captured == []
    assert all(item.dry_run for item in results)
    assert [item.idempotency_key for item in results] == [
        "agent-2026-08-18-1957-001-skel",
        "agent-2026-08-18-sc-20160901-amos-6-skel",
    ]


def test_same_key_on_retry_replay(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG, logger="space_centre_agent.api")
    captured: list[httpx.Request] = []
    responses = [
        _json_response("internal_upsert_launch.json"),
        _json_response("internal_upsert_launch.json"),
    ]
    with _client(responses, captured) as client:
        first = client.upsert_launch(SPUTNIK_DRAFT, date=RUN_DATE, prompt_tag="summarize_launch@v1")
        second = client.upsert_launch(SPUTNIK_DRAFT, date=RUN_DATE, prompt_tag="summarize_launch@v1")
    assert first.body["public_id"] == second.body["public_id"]
    expected = idempotency_key(RUN_DATE, "1957-001", "summarize_launch@v1")
    assert expected == "agent-2026-08-18-1957-001-summarize_launch@v1"
    assert captured[0].headers["idempotency-key"] == expected
    assert captured[1].headers["idempotency-key"] == expected
    assert TOKEN not in caplog.text
    assert "Bearer [REDACTED]" in caplog.text


def test_write_routes_send_expected_headers_and_bodies() -> None:
    captured: list[httpx.Request] = []
    responses = [
        _json_response("internal_start_run.json"),
        _json_response("internal_list_runs.json"),
        _json_response("internal_patch_launch.json"),
        _json_response("internal_patch_visual.json"),
        _json_response("internal_put_summary.json"),
        _json_response("internal_put_sources.json"),
        _json_response("internal_invocation.json"),
        _json_response("internal_patch_run.json"),
        _json_response("internal_prune.json"),
    ]
    with _client(responses, captured) as client:
        started = client.start_run(date=RUN_DATE, attempt="proc1")
        listed = client.list_runs(status="succeeded", limit=1)
        patched = client.patch_launch(
            "1957-001",
            {"status": "success"},
            if_match="2026-08-18T06:00:00Z",
            date=RUN_DATE,
            prompt_tag="extract_stages@v1",
        )
        visual = client.patch_visual(
            "1957-001",
            {"family_id": "r-7", "config_id": "r-7-sputnik"},
            if_match="2026-08-18T06:01:00Z",
            date=RUN_DATE,
            prompt_tag="extract_stages@v1",
        )
        summary = client.put_summary(
            "1957-001",
            {
                "body": "Sputnik 1 reached Earth orbit.",
                "created_by": "agent",
                "prompt_tag": "summarize_launch@v1",
            },
            date=RUN_DATE,
            prompt_tag="summarize_launch@v1",
        )
        sources = client.put_sources(
            "1957-001",
            [
                {
                    "url": "https://example.test/sputnik",
                    "title": "Sputnik 1",
                    "kind": "encyclopedia",
                    "weight": 30,
                }
            ],
            date=RUN_DATE,
            prompt_tag="find_primary_sources@v1",
        )
        invocation = client.create_invocation(
            {
                "run_id": "22222222-2222-4222-8222-222222222222",
                "launch_id": "11111111-1111-4111-8111-111111111111",
                "tag": "summarize_launch@v1",
                "prompt_hash": "abc",
                "model": "grok-4.6",
                "tokens_in": 220,
                "tokens_out": 42,
                "ok": True,
            },
            date=RUN_DATE,
            prompt_tag="summarize_launch@v1",
            launch_public_id="1957-001",
        )
        finished = client.patch_run(
            "22222222-2222-4222-8222-222222222222",
            {"status": "succeeded", "cursor": "2026-08-18T06:00:00Z"},
            date=RUN_DATE,
        )
        pruned = client.prune_usage(date=RUN_DATE)

    assert started.body["previousCursor"] == "2026-08-17T06:00:00Z"
    assert listed.body["items"][0]["status"] == "succeeded"
    assert patched.body["updated_at"] == "2026-08-18T06:01:00Z"
    assert visual.body["family_id"] == "r-7"
    assert summary.body["created_by"] == "agent"
    assert sources.body["items"][0]["url"] == "https://example.test/sputnik"
    assert invocation.body["ok"] is True
    assert finished.body["status"] == "succeeded"
    assert pruned.body["usageEventsDeleted"] == 12

    by_path = {(req.method, req.url.path): req for req in captured}
    assert ("POST", "/v1/internal/launches:batch") not in by_path
    assert ("POST", "/v1/internal/launches/merge") not in by_path
    assert not any(req.url.path.startswith("/v1/admin/") for req in captured)

    patch = by_path[("PATCH", "/v1/internal/launches/1957-001")]
    assert patch.headers["if-match"] == "2026-08-18T06:00:00Z"
    assert patch.headers["idempotency-key"] == "agent-2026-08-18-1957-001-extract_stages@v1"

    runs = by_path[("GET", "/v1/internal/agent/runs")]
    assert runs.url.params["status"] == "succeeded"
    assert runs.url.params["limit"] == "1"

    start = by_path[("POST", "/v1/internal/agent/runs")]
    assert start.headers["idempotency-key"] == "agent-2026-08-18-run-start-proc1"

    run_patch = by_path[("PATCH", "/v1/internal/agent/runs/22222222-2222-4222-8222-222222222222")]
    assert run_patch.headers["idempotency-key"] == (
        "agent-2026-08-18-run-22222222-2222-4222-8222-222222222222-"
        + _run_patch_slot({"status": "succeeded", "cursor": "2026-08-18T06:00:00Z"})
    )


def test_get_launches_updated_since_and_external_lookup() -> None:
    captured: list[httpx.Request] = []
    responses = [
        _json_response("public_list_launches.json"),
        _json_response("public_lookup_launch.json"),
        httpx.Response(404, json={"error": "not_found"}),
    ]
    with _client(responses, captured) as client:
        listing = client.get_launches(updated_since="2026-08-17T00:00:00Z")
        found = client.get_launches(external_system="ll2", external_value="ll2-sputnik")
        with pytest.raises(InternalApiHttpError, match="404") as missing:
            client.get_launch("sc-missing")
    assert listing.body["items"][0]["publicId"] == "1957-001"
    assert found.body["id"] == "11111111-1111-4111-8111-111111111111"
    assert missing.value.status_code == 404
    assert captured[0].url.params["updatedSince"] == "2026-08-17T00:00:00Z"
    assert captured[1].url.params["externalSystem"] == "ll2"
    assert captured[1].url.params["externalValue"] == "ll2-sputnik"


def test_public_read_helpers_hit_expected_paths() -> None:
    captured: list[httpx.Request] = []
    responses = [
        httpx.Response(200, json={"items": []}),
        httpx.Response(200, json={"summary": None, "pendingReview": False}),
        httpx.Response(200, json={"familyId": "_generic", "recoveries": [], "family": {}}),
        httpx.Response(200, json={"id": "veh", "family_id": "r-7", "display_name": "R-7", "configs": []}),
    ]
    with _client(responses, captured) as client:
        client.get_sources("1957-001")
        client.get_summary("1957-001")
        client.get_visual("1957-001")
        client.get_vehicle("r-7")
    assert [req.url.path for req in captured] == [
        "/v1/launches/1957-001/sources",
        "/v1/launches/1957-001/summary",
        "/v1/launches/1957-001/visual",
        "/v1/vehicles/r-7",
    ]
    assert all(req.method == "GET" for req in captured)


def test_retries_429_then_succeeds() -> None:
    captured: list[httpx.Request] = []
    responses = [
        httpx.Response(429, headers={"Retry-After": "0"}, json={"error": "rate"}),
        _json_response("internal_upsert_launch.json"),
    ]
    with _client(responses, captured) as client:
        result = client.upsert_launch(SPUTNIK_DRAFT, date=RUN_DATE, prompt_tag="skel")
    assert result.body["public_id"] == "1957-001"
    assert len(captured) == 2
    assert captured[0].headers["idempotency-key"] == captured[1].headers["idempotency-key"]


def test_retries_5xx_until_max() -> None:
    captured: list[httpx.Request] = []
    responses = [httpx.Response(503, json={"error": "down"}) for _ in range(MAX_ATTEMPTS)]
    with _client(responses, captured) as client, pytest.raises(InternalApiHttpError, match="503"):
        client.upsert_launch(SPUTNIK_DRAFT, date=RUN_DATE, prompt_tag="skel")
    assert len(captured) == MAX_ATTEMPTS


def test_precondition_failed_is_not_retried() -> None:
    captured: list[httpx.Request] = []
    responses = [httpx.Response(409, json={"error": "precondition_failed"})]
    with _client(responses, captured) as client, pytest.raises(InternalApiHttpError, match="409") as exc:
        client.patch_launch(
            "1957-001",
            {"name": "Sputnik 1"},
            if_match="stale",
            date=RUN_DATE,
            prompt_tag="skel",
        )
    assert exc.value.status_code == 409
    assert exc.value.body == {"error": "precondition_failed"}
    assert len(captured) == 1


def test_repr_and_redact_never_include_token() -> None:
    client = InternalApiClient(
        service_token=TOKEN,
        transport=httpx.MockTransport(lambda r: httpx.Response(200)),
    )
    assert TOKEN not in repr(client)
    assert TOKEN not in repr(client._http.auth)
    assert TOKEN not in redact_secrets(f"Authorization: Bearer {TOKEN}")
    assert "Bearer [REDACTED]" in redact_secrets(f"Authorization: Bearer {TOKEN}")
    assert "[REDACTED]" in redact_secrets(TOKEN)
    assert TOKEN not in redact_secrets(f"SC_SERVICE_TOKEN={TOKEN}")


def test_start_run_attempt_is_per_call_and_stable_across_retries() -> None:
    captured: list[httpx.Request] = []
    responses = [
        _json_response("internal_start_run.json"),
        _json_response("internal_start_run.json"),
        httpx.Response(429, headers={"Retry-After": "0"}, json={"error": "rate"}),
        _json_response("internal_start_run.json"),
    ]
    with _client(responses, captured) as client:
        first = client.start_run(date=RUN_DATE)
        second = client.start_run(date=RUN_DATE)
        retried = client.start_run(date=RUN_DATE, attempt="same-process")
    assert first.idempotency_key != second.idempotency_key
    assert first.idempotency_key is not None
    assert first.idempotency_key.startswith("agent-2026-08-18-run-start-")
    assert second.idempotency_key is not None
    assert second.idempotency_key.startswith("agent-2026-08-18-run-start-")
    assert retried.idempotency_key == "agent-2026-08-18-run-start-same-process"
    assert captured[2].headers["idempotency-key"] == captured[3].headers["idempotency-key"]
    assert captured[2].headers["idempotency-key"] == retried.idempotency_key


def test_patch_run_failed_then_succeeded_are_distinct_keys() -> None:
    captured: list[httpx.Request] = []
    responses = [
        _json_response("internal_patch_run.json"),
        _json_response("internal_patch_run.json"),
        _json_response("internal_patch_run.json"),
        _json_response("internal_patch_run.json"),
    ]
    run_id = "22222222-2222-4222-8222-222222222222"
    failed_body = {"status": "failed", "error": "xAI 503"}
    succeeded_body = {"status": "succeeded", "cursor": "2026-08-18T06:00:00Z"}
    heartbeat = {"status": "succeeded", "cursor": "2026-08-18T06:10:00Z"}
    with _client(responses, captured) as client:
        failed = client.patch_run(run_id, failed_body, date=RUN_DATE)
        again = client.patch_run(run_id, failed_body, date=RUN_DATE)
        succeeded = client.patch_run(run_id, succeeded_body, date=RUN_DATE)
        later = client.patch_run(run_id, heartbeat, date=RUN_DATE)
    assert failed.idempotency_key == again.idempotency_key
    assert failed.idempotency_key != succeeded.idempotency_key
    assert succeeded.idempotency_key != later.idempotency_key
    assert failed.idempotency_key is not None
    assert "-failed-" in failed.idempotency_key
    assert succeeded.idempotency_key is not None
    assert "-succeeded-" in succeeded.idempotency_key


def test_flycast_binds_ipv6_and_rejects_https() -> None:
    assert flycast_local_address("http://space-centre-api.flycast") == "::"
    assert flycast_local_address("http://space-centre-api.internal:8081") == "::"
    assert flycast_local_address("http://127.0.0.1:8080") is None
    transport = _default_transport("http://space-centre-api.flycast")
    pool = getattr(transport, "_pool", None)
    local = getattr(pool, "_local_address", None) or getattr(pool, "local_address", None)
    assert local == "::"
    assert resolve_base_url("http://space-centre-api.flycast/") == "http://space-centre-api.flycast"
    with pytest.raises(FlycastTlsError, match="http://"):
        resolve_base_url("https://space-centre-api.flycast")
    with pytest.raises(FlycastTlsError):
        InternalApiClient(dry_run=True, base_url="https://space-centre-api.internal:8081")


def test_flycast_request_scheme_stays_http() -> None:
    captured: list[httpx.Request] = []
    client = InternalApiClient(
        service_token=TOKEN,
        base_url="http://space-centre-api.flycast",
        transport=_queue_transport([_json_response("public_list_launches.json")], captured),
        sleeper=lambda _s: None,
    )
    client.get_launches()
    assert captured[0].url.scheme == "http"
    assert captured[0].url.host == "space-centre-api.flycast"


def test_from_env_reads_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SC_SERVICE_TOKEN", TOKEN)
    monkeypatch.setenv("SC_API_BASE", "http://space-centre-api.flycast")
    monkeypatch.setenv("DATABASE_URL", "postgres://should-not-be-used")
    client = InternalApiClient.from_env()
    assert client.base_url == "http://space-centre-api.flycast"
    assert client.base_url.startswith("http://")
    assert "DATABASE_URL" not in repr(client)
    assert TOKEN not in repr(client)


def test_module_does_not_read_database_url() -> None:
    import inspect

    from space_centre_agent import api_client, upsert

    api_src = inspect.getsource(api_client)
    upsert_src = inspect.getsource(upsert)
    assert 'os.environ.get("DATABASE_URL"' not in api_src
    assert 'os.environ["DATABASE_URL"]' not in api_src
    assert "DATABASE_URL" not in upsert_src
    assert "psycopg" not in api_src
    assert "sqlalchemy" not in api_src
