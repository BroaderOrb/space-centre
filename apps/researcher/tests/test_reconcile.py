"""External-id reconcile tests. Snapshot + injected GET. No live network."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest

from space_centre_researcher.adapters.jsr import normalize_jsr
from space_centre_researcher.reconcile import (
    AmbiguousMatchError,
    ApiCatalog,
    SnapshotCatalog,
    catalog_from_existing,
    conflict_report,
    reconcile,
)

NOW = datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc)


def _jsr(**payload: Any) -> dict[str, Any]:
    body = {"_file": "O.tsv", "_base_url": "https://gcat.example.invalid", **payload}
    return normalize_jsr(
        {"source": "jsr", "retrieved_at": "2026-08-18T12:00:00Z", "payload": body}
    )


def _existing(**fields: Any) -> dict[str, Any]:
    draft: dict[str, Any] = {
        "public_id": "1957-001",
        "class": "orbital",
        "status": "success",
        "featured": False,
        "net": "1957-10-04T19:28:34Z",
        "net_precision": "second",
        "name": "Sputnik 1",
        "cospar_series": "1957-001",
        "external_ids": [{"system": "ll2", "value": "ll2-sputnik"}],
        "sources": [
            {
                "url": "https://ll.example.invalid/sputnik",
                "title": "LL2 Sputnik",
                "kind": "structured_catalog",
                "weight": 50,
            }
        ],
    }
    draft.update(fields)
    return draft


def test_match_by_cospar_keeps_existing_public_id() -> None:
    incoming = _jsr(
        Launch_Tag="1957 ALP",
        Launch_Date="1957 Oct  4 1928:34",
        Flight="Sputnik 1",
        LaunchCode="OS",
        Category="Sat LEO O 1",
    )
    existing = _existing(public_id="sc-19571004-sputnik-1", cospar_series="1957-001")
    merged, conflicts = reconcile([incoming], SnapshotCatalog([existing]), now=NOW)
    assert merged[0]["public_id"] == "sc-19571004-sputnik-1"
    assert merged[0]["cospar_series"] == "1957-001"
    systems = {(ext["system"], ext["value"]) for ext in merged[0]["external_ids"]}
    assert ("ll2", "ll2-sputnik") in systems
    assert ("jsr", "1957 ALP") in systems
    assert conflicts[0]["fields"] == [
        {
            "field": "public_id",
            "existing": "sc-19571004-sputnik-1",
            "incoming": "1957-001",
            "winner": "existing",
        }
    ]


def test_jsr_wins_historical_terminal_status() -> None:
    incoming = _jsr(
        Launch_Tag="1957-F01",
        Launch_Date="1957 Dec  6 1644:35",
        Flight="Vanguard",
        LaunchCode="OF",
        Category="Sat LEO O",
    )
    existing = _existing(
        public_id="sc-19571206-vanguard",
        cospar_series=None,
        status="success",
        net="1957-12-06T16:44:35Z",
        name="Vanguard",
        external_ids=[{"system": "jsr", "value": "1957-F01"}],
    )
    merged, conflicts = reconcile([incoming], SnapshotCatalog([existing]), now=NOW)
    assert merged[0]["status"] == "failure"
    assert conflicts[0]["kind"] == "field_disagreement"
    field = conflicts[0]["fields"][0]
    assert field == {
        "field": "status",
        "existing": "success",
        "incoming": "failure",
        "winner": "jsr",
    }


def test_jsr_wins_net_after_terminal_state() -> None:
    incoming = _jsr(
        Launch_Tag="2025-179",
        Launch_Date="2025 Aug 18 1626:49",
        Flight="Starlink Group 17-5",
        LaunchCode="OS",
        Category="Sat LEO O",
    )
    existing = _existing(
        public_id="2025-179",
        cospar_series="2025-179",
        status="tbd",
        net="2025-08-20T00:00:00Z",
        net_precision="day",
        name="Starlink Group 17-5",
        external_ids=[
            {"system": "ll2", "value": "ll2-starlink"},
            {"system": "jsr", "value": "2025-179"},
        ],
    )
    merged, conflicts = reconcile([incoming], SnapshotCatalog([existing]), now=NOW)
    assert merged[0]["status"] == "success"
    assert merged[0]["net"] == "2025-08-18T16:26:49Z"
    winners = {item["field"]: item["winner"] for item in conflicts[0]["fields"]}
    assert winners["status"] == "jsr"
    assert winners["net"] == "jsr"


def test_ll2_wins_future_net() -> None:
    incoming = _jsr(
        Launch_Tag="2026-U01",
        Launch_Date="2026 Dec 15s",
        Flight="Recorded Future",
        LaunchCode="OS",
        Category="Sat LEO O",
    )
    existing = _existing(
        public_id="sc-20261215-recorded-future",
        cospar_series=None,
        status="tbd",
        net="2026-12-20T00:00:00Z",
        net_precision="day",
        name="Recorded Future",
        external_ids=[
            {"system": "ll2", "value": "ll2-future"},
            {"system": "jsr", "value": "2026-U01"},
        ],
    )
    merged, conflicts = reconcile([incoming], SnapshotCatalog([existing]), now=NOW)
    assert merged[0]["net"] == "2026-12-20T00:00:00Z"
    assert merged[0]["status"] == "tbd"
    winners = {item["field"]: item["winner"] for item in conflicts[0]["fields"]}
    assert winners["net"] == "ll2"
    assert winners["status"] == "ll2"


def test_api_lookup_uses_external_ids_not_catalog_page() -> None:
    incoming = _jsr(
        Launch_Tag="1957 ALP",
        Launch_Date="1957 Oct  4 1928:34",
        Flight="Sputnik 1",
        LaunchCode="OS",
        Category="Sat LEO O 1",
    )
    calls: list[str] = []

    def requester(url: str, headers: dict[str, str], timeout: float):
        calls.append(url)
        parsed = urlparse(url)
        assert parsed.path.startswith("/v1/launches")
        query = parse_qs(parsed.query)
        if query:
            assert "externalSystem" in query and "externalValue" in query
            assert "cursor" not in query and "limit" not in query
            if query["externalSystem"] == ["jsr"] and query["externalValue"] == ["1957 ALP"]:
                body = {
                    "publicId": "1957-001",
                    "status": "success",
                    "net": "1957-10-04T19:28:34Z",
                    "class": "orbital",
                    "name": "Sputnik 1",
                    "externalIds": [
                        {"system": "jsr", "value": "1957 ALP"},
                        {"system": "ll2", "value": "ll2-sputnik"},
                    ],
                }
                return 200, {"content-type": "application/json"}, json.dumps(body).encode()
            return 404, {}, b'{"error":"not_found"}'
        if parsed.path.endswith("/1957-001"):
            return 404, {}, b'{"error":"not_found"}'
        raise AssertionError(f"catalog paging is forbidden: {url}")

    catalog = ApiCatalog("https://api.example.invalid", requester=requester)
    merged, conflicts = reconcile([incoming], catalog, now=NOW)
    assert merged[0]["public_id"] == "1957-001"
    assert {"system": "jsr", "value": "1957 ALP"} in merged[0]["external_ids"]
    assert {"system": "ll2", "value": "ll2-sputnik"} in merged[0]["external_ids"]
    assert conflicts == []
    assert any("externalSystem=jsr" in url for url in calls)


def test_api_rejects_multi_row_list_body() -> None:
    incoming = _jsr(
        Launch_Tag="1957 ALP",
        Launch_Date="1957 Oct  4 1928:34",
        Flight="Sputnik 1",
        LaunchCode="OS",
        Category="Sat LEO O 1",
    )

    def requester(url: str, headers: dict[str, str], timeout: float):
        parsed = urlparse(url)
        query = parse_qs(parsed.query)
        if query.get("externalSystem") == ["jsr"]:
            body = {
                "items": [
                    {"publicId": "1957-001", "externalIds": [{"system": "jsr", "value": "1957 ALP"}]},
                    {"publicId": "1958-001", "externalIds": [{"system": "jsr", "value": "other"}]},
                ]
            }
            return 200, {"content-type": "application/json"}, json.dumps(body).encode()
        return 404, {}, b'{"error":"not_found"}'

    with pytest.raises(RuntimeError, match="expected a single card"):
        ApiCatalog("https://api.example.invalid", requester=requester).lookup(incoming)


def test_api_list_item_must_carry_lookup_id() -> None:
    incoming = _jsr(
        Launch_Tag="1957 ALP",
        Launch_Date="1957 Oct  4 1928:34",
        Flight="Sputnik 1",
        LaunchCode="OS",
        Category="Sat LEO O 1",
    )

    def requester(url: str, headers: dict[str, str], timeout: float):
        parsed = urlparse(url)
        query = parse_qs(parsed.query)
        if query.get("externalSystem") == ["jsr"]:
            body = {
                "items": [
                    {
                        "publicId": "unrelated",
                        "externalIds": [{"system": "ll2", "value": "other"}],
                    }
                ]
            }
            return 200, {"content-type": "application/json"}, json.dumps(body).encode()
        return 404, {}, b'{"error":"not_found"}'

    assert ApiCatalog("https://api.example.invalid", requester=requester).lookup(incoming) is None


def test_api_404_is_new_launch() -> None:
    incoming = _jsr(
        Launch_Tag="1957-F01",
        Launch_Date="1957 Dec  6 1644:35",
        Flight="Vanguard",
        LaunchCode="OF",
        Category="Sat LEO O",
    )

    def requester(url: str, headers: dict[str, str], timeout: float):
        assert "limit=" not in url
        return 404, {}, b'{"error":"not_found"}'

    merged, conflicts = reconcile(
        [incoming],
        ApiCatalog("https://api.example.invalid", requester=requester),
        now=NOW,
    )
    assert merged[0]["public_id"] == "sc-19571206-vanguard"
    assert conflicts == []


def test_ambiguous_match_is_reported() -> None:
    incoming = _jsr(
        Launch_Tag="1957 ALP",
        Launch_Date="1957 Oct  4 1928:34",
        Flight="Sputnik 1",
        LaunchCode="OS",
        Category="Sat LEO O 1",
    )
    catalog = SnapshotCatalog(
        [
            _existing(public_id="1957-001", external_ids=[{"system": "jsr", "value": "1957 ALP"}]),
            _existing(
                public_id="sc-other",
                cospar_series="1957-001",
                external_ids=[{"system": "ll2", "value": "other"}],
            ),
        ]
    )
    with pytest.raises(AmbiguousMatchError):
        catalog.lookup(incoming)
    merged, conflicts = reconcile([incoming], catalog, now=NOW)
    assert merged[0]["public_id"] == "1957-001"
    assert conflicts[0]["kind"] == "ambiguous_match"


def test_cli_reconcile_snapshot(tmp_path: Path) -> None:
    from space_centre_researcher import cli

    jsr_path = tmp_path / "jsr.json"
    existing_path = tmp_path / "ll2.json"
    out = tmp_path / "merged.json"
    conflicts_path = tmp_path / "conflicts.json"
    incoming = _jsr(
        Launch_Tag="2025-179",
        Launch_Date="2025 Aug 18 1626:49",
        Flight="Starlink Group 17-5",
        LaunchCode="OS",
        Category="Sat LEO O",
    )
    existing = _existing(
        public_id="2025-179",
        cospar_series="2025-179",
        net="2025-08-18T16:26:00Z",
        name="Starlink Group 17-5",
        external_ids=[{"system": "ll2", "value": "ll2-starlink"}],
    )
    jsr_path.write_text(
        json.dumps({"source": "jsr", "count": 1, "items": [incoming]}),
        encoding="utf-8",
    )
    existing_path.write_text(
        json.dumps({"source": "ll2", "count": 1, "items": [existing]}),
        encoding="utf-8",
    )
    assert (
        cli.main(
            [
                "reconcile",
                "--jsr",
                str(jsr_path),
                "--existing",
                str(existing_path),
                "--out",
                str(out),
                "--conflicts",
                str(conflicts_path),
            ]
        )
        == 0
    )
    payload = json.loads(out.read_text(encoding="utf-8"))
    report = json.loads(conflicts_path.read_text(encoding="utf-8"))
    assert payload["source"] == "reconcile"
    assert payload["items"][0]["public_id"] == "2025-179"
    assert report["count"] == 1
    assert report["items"][0]["fields"][0]["field"] == "net"
    assert report["items"][0]["fields"][0]["winner"] == "jsr"


def test_conflict_report_envelope() -> None:
    report = conflict_report(
        [{"kind": "field_disagreement", "fields": []}],
        generated_at="2026-08-18T12:00:00Z",
    )
    assert report["count"] == 1
    assert report["generated_at"] == "2026-08-18T12:00:00Z"


def test_catalog_from_existing_requires_source() -> None:
    with pytest.raises(ValueError, match="existing"):
        catalog_from_existing()
