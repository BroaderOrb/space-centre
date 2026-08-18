"""LL2 adapter tests use a recorded page. No live network."""

from __future__ import annotations

import json
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from space_centre_researcher.adapters.ll2 import Ll2Client, normalize_ll2
from space_centre_researcher.rate_limit import HourlyRateLimiter

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "ll2_launch_page.json"


def _raw(payload: dict[str, Any], retrieved_at: str = "2026-08-18T12:00:00Z"):
    return {"source": "ll2", "retrieved_at": retrieved_at, "payload": payload}


def _requester(page: dict[str, Any], calls: list[tuple[str, dict[str, str]]]):
    def request(url: str, headers: dict[str, str], timeout: float):
        calls.append((url, headers))
        body = json.dumps(page).encode("utf-8")
        return 200, {"content-type": "application/json"}, body

    return request


def test_normalize_recorded_ll2_page(ll2_page: dict[str, Any]) -> None:
    first, second = ll2_page["results"]
    flown = normalize_ll2(_raw(first))
    upcoming = normalize_ll2(_raw(second))

    assert flown["public_id"] == "2025-179"
    assert flown["cospar_series"] == "2025-179"
    assert flown["name"] == "Starlink Group 17-5"
    assert flown["class"] == "orbital"
    assert flown["status"] == "success"
    assert flown["featured"] is False
    assert flown["net"] == "2025-08-18T16:26:49Z"
    assert flown["net_precision"] == "second"
    assert flown["vehicle_family_id"] == "falcon-9"
    assert flown["vehicle_config_slug"] == "falcon-9-block-5"
    assert flown["external_ids"] == [
        {"system": "ll2", "value": "d66bb4a0-cb32-45d8-81ba-d86e43dd3eb2"}
    ]
    assert flown["payload_groups"][0]["destination"] == "leo"
    assert flown["payload_groups"][0]["operator"] == "SpaceX"
    assert flown["sources"][0]["kind"] == "structured_catalog"
    assert flown["sources"][0]["retrieved_at"] == "2026-08-18T12:00:00Z"
    assert "pad" not in flown

    assert upcoming["public_id"] == "sc-20261215-recorded-future"
    assert upcoming["cospar_series"] is None
    assert upcoming["status"] == "tbd"
    assert upcoming["net_precision"] == "day"
    assert upcoming["vehicle_family_id"] == "electron"


def test_fetch_uses_recorded_page_not_network(ll2_page: dict[str, Any]) -> None:
    calls: list[tuple[str, dict[str, str]]] = []

    def requester(url: str, headers: dict[str, str], timeout: float):
        assert "thespacedevs.com" not in url
        calls.append((url, headers))
        return 200, {"content-type": "application/json"}, json.dumps(ll2_page).encode()

    client = Ll2Client(
        api_key="test-token",
        base_url="https://ll.example.invalid/2.3.0",
        rate_limit_per_hour=0,
        requester=requester,
        sleep=lambda _seconds: None,
        now=lambda: datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc),
    )
    records = client.fetch(since="2025-01-01T00:00:00Z", limit=2)
    assert len(calls) == 1
    url, headers = calls[0]
    assert url.startswith("https://ll.example.invalid/2.3.0/launches/")
    assert "last_updated__gte=2025-01-01T00%3A00%3A00Z" in url
    assert headers["Authorization"] == "Token test-token"
    assert len(records) == 2
    assert all(record["source"] == "ll2" for record in records)
    drafts = [client.normalize(record) for record in records]
    assert [draft["public_id"] for draft in drafts] == [
        "2025-179",
        "sc-20261215-recorded-future",
    ]


def test_fetch_does_not_call_urllib_when_requester_injected(
    ll2_page: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("live network is forbidden in tests")

    monkeypatch.setattr("urllib.request.urlopen", fail)
    client = Ll2Client(
        api_key=None,
        base_url="https://ll.example.invalid/2.3.0",
        rate_limit_per_hour=0,
        requester=_requester(ll2_page, []),
        sleep=lambda _seconds: None,
    )
    assert len(client.fetch()) == 2


def test_hourly_limiter_paces_free_tier() -> None:
    sleeps: list[float] = []
    now = [1_000.0]

    def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        now[0] += seconds

    limiter = HourlyRateLimiter(max_per_hour=15, sleep=sleep, monotonic=lambda: now[0])
    limiter.wait()
    limiter.wait()
    assert sleeps == [pytest.approx(240.0)]


def test_429_backoff_then_success(ll2_page: dict[str, Any]) -> None:
    sleeps: list[float] = []
    attempts = {"n": 0}

    def requester(url: str, headers: dict[str, str], timeout: float):
        attempts["n"] += 1
        if attempts["n"] == 1:
            return 429, {"retry-after": "12"}, b'{"detail":"throttled"}'
        return 200, {"content-type": "application/json"}, json.dumps(ll2_page).encode()

    client = Ll2Client(
        api_key=None,
        base_url="https://ll.example.invalid/2.3.0",
        rate_limit_per_hour=0,
        requester=requester,
        sleep=sleeps.append,
    )
    records = client.fetch(limit=1)
    assert attempts["n"] == 2
    assert sleeps == [12.0]
    assert records[0]["payload"]["id"] == "d66bb4a0-cb32-45d8-81ba-d86e43dd3eb2"


def test_suborbital_and_failure_mapping() -> None:
    payload = {
        "id": "fail-1",
        "url": "https://ll.thespacedevs.com/2.3.0/launches/fail-1/",
        "name": "New Shepard | NS-24",
        "launch_designator": None,
        "status": {"id": 4, "abbrev": "Failure"},
        "net": "2022-09-12T14:00:00Z",
        "net_precision": {"name": "Minute", "abbrev": "MIN"},
        "rocket": {"configuration": {"name": "New Shepard", "full_name": "New Shepard"}},
        "mission": {
            "name": "NS-24",
            "orbit": {"name": "Suborbital", "abbrev": "Sub"},
        },
    }
    draft = normalize_ll2(_raw(payload))
    assert draft["class"] == "suborbital"
    assert draft["status"] == "failure"
    assert draft["payload_groups"][0]["destination"] == "suborbital"
    assert draft["public_id"] == "sc-20220912-ns-24"


def test_recorded_fixture_is_on_disk() -> None:
    assert FIXTURE.is_file()
    page = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert page["results"][0]["launch_designator"] == "2025-179"


def test_cli_emits_json_from_recorded_page(
    ll2_page: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from space_centre_researcher import cli

    def requester(url: str, headers: dict[str, str], timeout: float):
        assert "thespacedevs.com" not in url
        return 200, {"content-type": "application/json"}, json.dumps(ll2_page).encode()

    monkeypatch.setenv("LL2_API_KEY", "test-token")
    monkeypatch.setenv("LL2_BASE_URL", "https://ll.example.invalid/2.3.0")
    monkeypatch.setenv("LL2_RATE_LIMIT_PER_HOUR", "0")
    monkeypatch.setattr(cli, "Ll2Client", lambda: Ll2Client(
        api_key="test-token",
        base_url="https://ll.example.invalid/2.3.0",
        rate_limit_per_hour=0,
        requester=requester,
        sleep=lambda _seconds: None,
        now=lambda: datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc),
    ))
    out = tmp_path / "ll2.json"
    assert cli.main(["ll2-backfill", "--limit", "2", "--out", str(out)]) == 0
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert payload["source"] == "ll2"
    assert payload["count"] == 2
    assert payload["items"][0]["public_id"] == "2025-179"


def test_cli_skips_unreadable_row(
    ll2_page: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from space_centre_researcher import cli

    broken = dict(ll2_page)
    broken["results"] = [ll2_page["results"][0], {"id": None, "name": "nope"}]

    def requester(url: str, headers: dict[str, str], timeout: float):
        return 200, {"content-type": "application/json"}, json.dumps(broken).encode()

    monkeypatch.setattr(
        cli,
        "Ll2Client",
        lambda: Ll2Client(
            api_key=None,
            base_url="https://ll.example.invalid/2.3.0",
            rate_limit_per_hour=0,
            requester=requester,
            sleep=lambda _seconds: None,
        ),
    )
    out = tmp_path / "ll2.json"
    assert cli.main(["ll2-backfill", "--out", str(out)]) == 0
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert payload["count"] == 1
    assert payload["items"][0]["public_id"] == "2025-179"


def test_timeout_and_urlerror_retry_then_success(ll2_page: dict[str, Any]) -> None:
    sleeps: list[float] = []
    attempts = {"n": 0}

    def requester(url: str, headers: dict[str, str], timeout: float):
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise TimeoutError("timed out")
        if attempts["n"] == 2:
            raise urllib.error.URLError("connection reset")
        return 200, {"content-type": "application/json"}, json.dumps(ll2_page).encode()

    client = Ll2Client(
        api_key=None,
        base_url="https://ll.example.invalid/2.3.0",
        rate_limit_per_hour=0,
        requester=requester,
        sleep=sleeps.append,
    )
    records = client.fetch(limit=1)
    assert attempts["n"] == 3
    assert sleeps == [60.0, 120.0]
    assert records[0]["payload"]["id"] == "d66bb4a0-cb32-45d8-81ba-d86e43dd3eb2"
