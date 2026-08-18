from __future__ import annotations

import json
from pathlib import Path

from space_centre_agent.draft import (
    ll2_class,
    ll2_status,
    public_id_for,
    skeleton_draft,
)
from space_centre_agent.ll2 import find_ll2_fixtures_dir


def _records() -> list[dict]:
    page = json.loads((find_ll2_fixtures_dir() / "changed-001.json").read_text(encoding="utf-8"))
    return list(page["results"])


def test_status_and_class_from_recorded_ll2() -> None:
    sputnik, amos = _records()
    assert ll2_status(sputnik) == "success"
    assert ll2_status(amos) == "failure"
    assert ll2_class(sputnik) == "orbital"
    assert ll2_class(amos) == "orbital"


def test_public_id_is_sc_date_slug_not_invented_cospar() -> None:
    sputnik, amos = _records()
    assert public_id_for(sputnik) == "sc-19571004-sputnik-1"
    assert public_id_for(amos) == "sc-20160901-amos-6"
    draft = skeleton_draft(sputnik, retrieved_at="2026-08-18T06:00:00Z")
    assert "cospar_series" not in draft
    assert draft["featured"] is False
    assert draft["external_ids"] == [
        {"system": "ll2", "value": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa57"}
    ]
    assert draft["vehicle_family_id"] == "r-7"
    assert draft["sources"][0]["kind"] == "structured_catalog"


def test_suborbital_from_orbit_abbrev() -> None:
    record = {
        "id": "sub-1",
        "slug": "new-shepard-ns-26",
        "name": "New Shepard | NS-26",
        "net": "2024-08-29T13:00:00Z",
        "status": {"id": 3, "name": "Success", "abbrev": "Success"},
        "mission": {"name": "NS-26", "orbit": {"name": "Suborbital", "abbrev": "Sub"}},
    }
    assert ll2_class(record) == "suborbital"
    assert public_id_for(record) == "sc-20240829-new-shepard-ns-26"


def test_fixtures_dir_is_committed() -> None:
    root = Path(find_ll2_fixtures_dir())
    assert (root / "changed-001.json").is_file()
    assert (root / "changed-002.json").is_file()
    assert (root / "net-001.json").is_file()
    assert "packages" in root.parts and "fixtures" in root.parts and "ll2" in root.parts
