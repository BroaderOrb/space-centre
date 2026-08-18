from __future__ import annotations

import json
from pathlib import Path

FIXTURES = Path(__file__).parent / "fixtures" / "http"

SPUTNIK_DRAFT = {
    "public_id": "1957-001",
    "cospar_series": "1957-001",
    "class": "orbital",
    "status": "success",
    "net": "1957-10-04T19:28:34Z",
    "net_precision": "second",
    "name": "Sputnik 1",
    "vehicle_family_id": "r-7",
    "external_ids": [{"system": "ll2", "value": "ll2-sputnik"}],
}

AMOS_DRAFT = {
    "public_id": "sc-20160901-amos-6",
    "class": "orbital",
    "status": "prelaunch_failure",
    "net": "2016-09-01T13:07:00Z",
    "net_precision": "minute",
    "name": "Amos-6",
    "vehicle_family_id": "falcon-9",
}

SUMMARIZE_PAYLOAD = {
    "launch": {
        "public_id": "1957-001",
        "name": "Sputnik 1",
        "status": "success",
        "class": "orbital",
        "net": "1957-10-04T19:28:34Z",
        "net_precision": "second",
        "cospar_series": "1957-001",
        "vehicle_family_id": "r-7",
        "vehicle_config_slug": None,
    },
    "sources": [
        {
            "id": "src-1",
            "kind": "encyclopedia",
            "title": "Sputnik 1",
            "url": "https://example.test/sputnik",
            "weight": 30,
            "published_at": "1957-10-05T00:00:00Z",
            "text": "Sputnik 1 reached Earth orbit from Baikonur on 4 October 1957.",
        }
    ],
}


def load_http_fixture(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))
