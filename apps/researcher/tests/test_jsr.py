"""JSR / GCAT adapter tests use recorded TSV. No live network."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from space_centre_researcher.adapters.jsr import (
    JsrClient,
    harvard_to_cospar,
    normalize_jsr,
    parse_vague_date,
)

FIXTURES = Path(__file__).resolve().parent / "fixtures"
O_TSV = FIXTURES / "jsr_o.tsv"
F_TSV = FIXTURES / "jsr_f.tsv"
E_TSV = FIXTURES / "jsr_e.tsv"


def _raw(payload: dict[str, Any], retrieved_at: str = "2026-08-18T12:00:00Z"):
    return {"source": "jsr", "retrieved_at": retrieved_at, "payload": payload}


def _tsv_requester():
    files = {
        "O.tsv": O_TSV.read_bytes(),
        "F.tsv": F_TSV.read_bytes(),
        "E.tsv": E_TSV.read_bytes(),
    }

    def request(url: str, headers: dict[str, str], timeout: float):
        assert "planet4589.org" not in url
        for name, body in files.items():
            if url.endswith(name):
                return 200, {"content-type": "text/tab-separated-values"}, body
        return 404, {}, b"missing"

    return request


def test_normalize_harvard_sputnik() -> None:
    draft = normalize_jsr(
        _raw(
            {
                "Launch_Tag": "1957 ALP",
                "Launch_Date": "1957 Oct  4 1928:34",
                "LV_Type": "Sputnik 8K71PS",
                "Flight": "Sputnik 1",
                "Agency": "MVS",
                "LaunchCode": "OS",
                "Category": "Sat LEO O 1",
                "_file": "O.tsv",
                "_base_url": "https://gcat.example.invalid",
            }
        )
    )
    assert draft["public_id"] == "1957-001"
    assert draft["cospar_series"] == "1957-001"
    assert draft["name"] == "Sputnik 1"
    assert draft["class"] == "orbital"
    assert draft["status"] == "success"
    assert draft["featured"] is False
    assert draft["net"] == "1957-10-04T19:28:34Z"
    assert draft["net_precision"] == "second"
    assert draft["vehicle_family_id"] == "sputnik-8k71ps"
    assert draft["external_ids"] == [{"system": "jsr", "value": "1957 ALP"}]
    assert draft["payload_groups"][0]["destination"] == "leo"
    assert draft["payload_groups"][0]["operator"] == "MVS"
    assert draft["sources"][0]["kind"] == "structured_catalog"
    assert draft["sources"][0]["weight"] == 80
    assert draft["sources"][0]["url"] == "https://gcat.example.invalid/O.tsv"
    assert "pad" not in draft


def test_normalize_modern_cospar_and_partial() -> None:
    modern = normalize_jsr(
        _raw(
            {
                "Launch_Tag": "2025-179",
                "Launch_Date": "2025 Aug 18 1626:49",
                "LV_Type": "Falcon 9",
                "Variant": "Block 5",
                "Flight": "Starlink Group 17-5",
                "LaunchCode": "OS",
                "Category": "Sat LEO O",
            }
        )
    )
    assert modern["public_id"] == "2025-179"
    assert modern["cospar_series"] == "2025-179"
    assert modern["vehicle_config_slug"] == "falcon-9-block-5"
    assert modern["external_ids"] == [{"system": "jsr", "value": "2025-179"}]

    partial = normalize_jsr(
        _raw(
            {
                "Launch_Tag": "1961 PHI",
                "Launch_Date": "1961 Aug 23 1004:10",
                "Flight": "Ranger 1",
                "LaunchCode": "OF40",
                "Category": "Sat DSO O",
            }
        )
    )
    assert partial["public_id"] == "1961-021"
    assert partial["status"] == "partial_failure"
    assert partial["payload_groups"][0]["destination"] == "interplanetary"


def test_normalize_failure_and_pad_explosion() -> None:
    fail = normalize_jsr(
        _raw(
            {
                "Launch_Tag": "1957-F01",
                "Launch_Date": "1957 Dec  6 1644:35",
                "Flight": "Vanguard",
                "LaunchCode": "OF",
                "Category": "Sat LEO O",
            }
        )
    )
    assert fail["public_id"] == "sc-19571206-vanguard"
    assert fail["cospar_series"] is None
    assert fail["class"] == "orbital"
    assert fail["status"] == "failure"

    pad = normalize_jsr(
        _raw(
            {
                "Launch_Tag": "2016-E01",
                "Launch_Date": "2016 Sep  1 1307",
                "Flight": "Amos-6",
                "LaunchCode": "OE",
                "Category": "Sat GTO O",
            }
        )
    )
    assert pad["public_id"] == "sc-20160901-amos-6"
    assert pad["class"] == "orbital"
    assert pad["status"] == "prelaunch_failure"
    assert pad["net_precision"] == "minute"
    assert pad["payload_groups"][0]["destination"] == "geo"


def test_vague_date_precision_and_scheduled() -> None:
    net, prec, scheduled = parse_vague_date("1958 Jul 25")
    assert (net.isoformat(), prec, scheduled) == (
        "1958-07-25T00:00:00+00:00",
        "day",
        False,
    )
    net, prec, scheduled = parse_vague_date("1962 Q3")
    assert net.month == 7 and prec == "quarter" and scheduled is False
    net, prec, scheduled = parse_vague_date("2026 Dec 15s")
    assert prec == "day" and scheduled is True
    assert harvard_to_cospar("1961 A ALP") == "1961-025"


def test_fetch_uses_recorded_tsv_not_network() -> None:
    calls: list[str] = []

    def requester(url: str, headers: dict[str, str], timeout: float):
        assert "planet4589.org" not in url
        calls.append(url)
        return _tsv_requester()(url, headers, timeout)

    client = JsrClient(
        base_url="https://gcat.example.invalid",
        rate_limit_per_hour=0,
        requester=requester,
        sleep=lambda _seconds: None,
        now=lambda: datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc),
    )
    records = client.fetch()
    assert [url.rsplit("/", 1)[-1] for url in calls] == ["O.tsv", "F.tsv", "E.tsv"]
    assert all(record["source"] == "jsr" for record in records)
    drafts = [client.normalize(record) for record in records]
    public_ids = [draft["public_id"] for draft in drafts]
    assert public_ids[:3] == ["1957-001", "1958-001", "1961-021"]
    assert "sc-19571206-vanguard" in public_ids
    assert "sc-20160901-amos-6" in public_ids
    scheduled = next(draft for draft in drafts if draft["public_id"].startswith("sc-20261215"))
    assert scheduled["status"] == "scheduled"


def test_fetch_does_not_call_urllib_when_requester_injected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("live network is forbidden in tests")

    monkeypatch.setattr("urllib.request.urlopen", fail)
    client = JsrClient(
        base_url="https://gcat.example.invalid",
        rate_limit_per_hour=0,
        requester=_tsv_requester(),
        sleep=lambda _seconds: None,
    )
    assert len(client.fetch()) == 9


def test_since_and_limit_filter_recorded_rows() -> None:
    client = JsrClient(
        base_url="https://gcat.example.invalid",
        rate_limit_per_hour=0,
        requester=_tsv_requester(),
        sleep=lambda _seconds: None,
    )
    records = client.fetch(since="2016-01-01T00:00:00Z", limit=2)
    drafts = [client.normalize(record) for record in records]
    assert [draft["public_id"] for draft in drafts] == [
        "2025-179",
        "sc-20261215-recorded-future",
    ]


def test_cli_emits_json_from_recorded_tsv(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from space_centre_researcher import cli

    monkeypatch.setattr(
        cli,
        "JsrClient",
        lambda: JsrClient(
            base_url="https://gcat.example.invalid",
            rate_limit_per_hour=0,
            requester=_tsv_requester(),
            sleep=lambda _seconds: None,
            now=lambda: datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc),
        ),
    )
    out = tmp_path / "jsr.json"
    assert cli.main(["jsr-backfill", "--out", str(out)]) == 0
    payload = json_load(out)
    assert payload["source"] == "jsr"
    assert payload["count"] == 9
    assert payload["items"][0]["public_id"] == "1957-001"


def test_recorded_fixtures_are_on_disk() -> None:
    assert O_TSV.is_file() and F_TSV.is_file() and E_TSV.is_file()
    assert "1957 ALP" in O_TSV.read_text(encoding="utf-8")
    assert "1957-F01" in F_TSV.read_text(encoding="utf-8")
    assert "2016-E01" in E_TSV.read_text(encoding="utf-8")


def json_load(path: Path) -> dict[str, Any]:
    import json

    return json.loads(path.read_text(encoding="utf-8"))
