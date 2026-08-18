from __future__ import annotations

import inspect
import json
import logging
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

from space_centre_agent.ll2 import (
    DEFAULT_BASE_URL,
    MAX_PAGES,
    Ll2Client,
    MissingLl2KeyError,
    find_ll2_fixtures_dir,
    lookback_cursor,
)
from space_centre_agent.xai_client import redact_secrets

LL2_DIR = find_ll2_fixtures_dir()
SECRET = "ll2-test-secret-do-not-log"
NOW = datetime(2026, 8, 18, 6, 0, tzinfo=UTC)


def _queue_transport(responses: list[httpx.Response], captured: list[httpx.Request]) -> httpx.MockTransport:
    queue = list(responses)

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if not queue:
            raise AssertionError(f"unexpected extra request to {request.url}")
        return queue.pop(0)

    return httpx.MockTransport(handler)


def test_null_cursor_lookback_is_24h() -> None:
    assert lookback_cursor(NOW) == "2026-08-17T06:00:00Z"


def test_missing_key_refuses_unless_offline_or_fixtures() -> None:
    with pytest.raises(MissingLl2KeyError, match="LL2_API_KEY"):
        Ll2Client()
    offline = Ll2Client(offline=True)
    assert offline.fixtures_dir is not None
    assert (offline.fixtures_dir / "changed-001.json").is_file()
    assert SECRET not in repr(offline)


def test_fixture_replay_is_incremental_and_ordered() -> None:
    with Ll2Client(offline=True, fixtures_dir=LL2_DIR) as client:
        delta = client.fetch_since("2026-08-17T06:00:00Z", now=NOW)
    assert delta.pages == 3
    assert delta.stopped_on_429 is False
    ids = [row["id"] for row in delta.records]
    assert ids == [
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa57",
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb66",
        "dddddddd-dddd-4ddd-8ddd-dddddddddd20",
        "cccccccc-cccc-4ccc-8ccc-cccccccccc01",
    ]
    stamps = [row["last_updated"] for row in delta.records]
    assert stamps == sorted(stamps)


def test_fixture_cursor_skips_older_rows() -> None:
    with Ll2Client(offline=True, fixtures_dir=LL2_DIR) as client:
        delta = client.fetch_since("2026-08-18T03:00:00Z", now=NOW)
    ids = [row["id"] for row in delta.records]
    assert "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa57" not in ids
    assert "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb66" not in ids
    assert "dddddddd-dddd-4ddd-8ddd-dddddddddd20" in ids
    assert "cccccccc-cccc-4ccc-8ccc-cccccccccc01" in ids


def test_live_changed_then_net_and_stops_on_429() -> None:
    captured: list[httpx.Request] = []
    page1 = json.loads((LL2_DIR / "changed-001.json").read_text(encoding="utf-8"))
    page1 = {**page1, "next": None}
    responses = [
        httpx.Response(200, json=page1),
        httpx.Response(429, json={"detail": "throttled"}),
    ]
    client = Ll2Client(
        api_key=SECRET,
        transport=_queue_transport(responses, captured),
    )
    delta = client.fetch_since("2026-08-17T06:00:00Z", now=NOW)
    assert delta.stopped_on_429 is True
    assert delta.complete is False
    assert len(delta.records) == 2
    assert len(captured) == 2
    assert captured[0].url.params["last_updated__gte"] == "2026-08-17T06:00:00Z"
    assert captured[0].url.params["ordering"] == "last_updated"
    assert captured[1].url.params["net__gte"] == "2026-08-17T06:00:00Z"
    assert captured[0].headers["authorization"] == f"Token {SECRET}"
    assert captured[0].url.path.endswith("/launch/")


def test_live_follows_next_and_caps_pages() -> None:
    captured: list[httpx.Request] = []
    page = {
        "count": 100,
        "next": "https://ll.thespacedevs.com/2.2.0/launch/?last_updated__gte=x&offset=100",
        "results": [{"id": "1", "last_updated": "2026-08-18T00:00:00Z", "net": "2026-08-18T00:00:00Z"}],
    }
    responses = [httpx.Response(200, json=page) for _ in range(MAX_PAGES)]
    client = Ll2Client(api_key=SECRET, transport=_queue_transport(responses, captured))
    delta = client.fetch_since("2026-08-17T00:00:00Z", now=NOW)
    assert delta.pages == MAX_PAGES
    assert delta.complete is False
    assert len(captured) == MAX_PAGES
    assert captured[1].url.path.endswith("/launch/")


def test_never_logs_ll2_key(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG, logger="space_centre_agent.ll2")
    captured: list[httpx.Request] = []
    client = Ll2Client(
        api_key=SECRET,
        transport=_queue_transport(
            [
                httpx.Response(200, json={"count": 0, "next": None, "results": []}),
                httpx.Response(200, json={"count": 0, "next": None, "results": []}),
            ],
            captured,
        ),
    )
    client.fetch_since("2026-08-17T00:00:00Z", now=NOW)
    assert SECRET not in caplog.text
    assert SECRET not in repr(client)
    assert SECRET not in repr(client._http.auth)
    assert "Token [REDACTED]" in caplog.text
    assert "Token [REDACTED]" in redact_secrets(f"Authorization: Token {SECRET}")
    assert SECRET not in redact_secrets(f"LL2_API_KEY={SECRET}")


def test_default_base_and_no_database_url() -> None:
    client = Ll2Client(offline=True)
    assert client.base_url == DEFAULT_BASE_URL
    src = inspect.getsource(__import__("space_centre_agent.ll2", fromlist=["ll2"]))
    assert "DATABASE_URL" not in src
    assert "space_centre_researcher" not in src
    assert "psycopg" not in src


def test_find_fixtures_from_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SC_LL2_FIXTURES", str(tmp_path))
    assert find_ll2_fixtures_dir() == tmp_path
    (tmp_path / "changed-001.json").write_text(
        json.dumps({"results": [{"id": "z", "last_updated": "2026-08-18T09:00:00Z", "net": "2026-08-18T09:00:00Z"}]}),
        encoding="utf-8",
    )
    with Ll2Client.from_env(offline=True) as client:
        delta = client.fetch_since("2026-08-18T00:00:00Z", now=NOW)
    assert [row["id"] for row in delta.records] == ["z"]
