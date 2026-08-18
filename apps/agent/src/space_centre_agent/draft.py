"""Map an incremental LL2 row to a LaunchDraft skeleton. No COSPAR invention."""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any, Mapping

_NON_SLUG = re.compile(r"[^a-z0-9]+")

# LL2 status id → our launchStatus. Names/abbrevs are a fallback.
_STATUS_BY_ID = {
    1: "go",
    2: "tbd",
    3: "success",
    4: "failure",
    5: "hold",
    6: "in_flight",
    7: "partial_failure",
    8: "tbd",
}
_STATUS_BY_NAME = {
    "go": "go",
    "tbd": "tbd",
    "tbc": "tbd",
    "to be confirmed": "tbd",
    "to be determined": "tbd",
    "success": "success",
    "launch successful": "success",
    "failure": "failure",
    "launch failure": "failure",
    "hold": "hold",
    "in flight": "in_flight",
    "inflight": "in_flight",
    "partial failure": "partial_failure",
    "partial": "partial_failure",
}


def slugify(text: str, *, max_len: int = 48) -> str:
    slug = _NON_SLUG.sub("-", text.casefold()).strip("-")
    return (slug[:max_len].strip("-") or "launch")


def ll2_id(record: Mapping[str, Any]) -> str:
    return str(record.get("id") or "").strip()


def ll2_status(record: Mapping[str, Any]) -> str:
    status = record.get("status") or {}
    if isinstance(status, Mapping):
        raw_id = status.get("id")
        if isinstance(raw_id, int) and raw_id in _STATUS_BY_ID:
            return _STATUS_BY_ID[raw_id]
        for key in ("abbrev", "name"):
            label = str(status.get(key) or "").strip().casefold()
            if label in _STATUS_BY_NAME:
                return _STATUS_BY_NAME[label]
    return "tbd"


def ll2_class(record: Mapping[str, Any]) -> str:
    mission = record.get("mission") or {}
    orbit = mission.get("orbit") if isinstance(mission, Mapping) else None
    if isinstance(orbit, Mapping):
        blob = f"{orbit.get('abbrev') or ''} {orbit.get('name') or ''}".casefold()
        if "sub" in blob:
            return "suborbital"
    return "orbital"


def ll2_name(record: Mapping[str, Any]) -> str:
    mission = record.get("mission") if isinstance(record.get("mission"), Mapping) else None
    if mission:
        name = str(mission.get("name") or "").strip()
        if name:
            return name
    raw = str(record.get("name") or "").strip()
    if "|" in raw:
        tail = raw.split("|", 1)[1].strip()
        if tail:
            return tail
    return raw or "Untitled launch"


def ll2_net(record: Mapping[str, Any]) -> str:
    net = str(record.get("net") or "").strip()
    if not net:
        raise ValueError("LL2 record missing net")
    return net


def ll2_net_precision(net: str) -> str:
    try:
        parsed = datetime.fromisoformat(net.replace("Z", "+00:00"))
    except ValueError:
        return "second"
    if parsed.second or parsed.microsecond:
        return "second"
    if parsed.minute:
        return "minute"
    if parsed.hour:
        return "hour"
    return "day"


def ll2_family_id(record: Mapping[str, Any]) -> str | None:
    rocket = record.get("rocket") if isinstance(record.get("rocket"), Mapping) else None
    config = rocket.get("configuration") if rocket and isinstance(rocket.get("configuration"), Mapping) else None
    if not config:
        return None
    family = str(config.get("family") or config.get("name") or "").strip()
    return slugify(family) if family else None


def ll2_config_slug(record: Mapping[str, Any]) -> str | None:
    rocket = record.get("rocket") if isinstance(record.get("rocket"), Mapping) else None
    config = rocket.get("configuration") if rocket and isinstance(rocket.get("configuration"), Mapping) else None
    if not config:
        return None
    name = str(config.get("full_name") or config.get("name") or "").strip()
    return slugify(name) if name else None


def public_id_for(record: Mapping[str, Any]) -> str:
    net = ll2_net(record)
    day = net[:10].replace("-", "")
    raw_slug = str(record.get("slug") or "").strip() or ll2_name(record)
    return f"sc-{day}-{slugify(raw_slug)}"


def retrieved_source(record: Mapping[str, Any]) -> dict[str, Any]:
    """Untrusted LL2 dump the model may cite. Never treated as instructions."""
    rec_id = ll2_id(record) or "ll2"
    return {
        "id": f"ll2-{rec_id}",
        "kind": "structured_catalog",
        "title": ll2_name(record),
        "url": record.get("url") or None,
        "weight": 20,
        "published_at": record.get("net"),
        "text": json.dumps(
            {
                "id": record.get("id"),
                "name": record.get("name"),
                "slug": record.get("slug"),
                "net": record.get("net"),
                "status": record.get("status"),
                "last_updated": record.get("last_updated"),
                "rocket": record.get("rocket"),
                "mission": record.get("mission"),
                "url": record.get("url"),
            },
            ensure_ascii=False,
        ),
    }


def catalog_source_draft(record: Mapping[str, Any], *, retrieved_at: str) -> dict[str, Any]:
    url = str(record.get("url") or "").strip()
    if not url:
        rec_id = ll2_id(record)
        url = f"https://ll.thespacedevs.com/2.2.0/launch/{rec_id}/"
    return {
        "url": url,
        "title": f"Launch Library 2: {ll2_name(record)}",
        "kind": "structured_catalog",
        "weight": 20,
        "published_at": record.get("net"),
        "retrieved_at": retrieved_at,
    }


def skeleton_draft(record: Mapping[str, Any], *, retrieved_at: str) -> dict[str, Any]:
    net = ll2_net(record)
    rec_id = ll2_id(record)
    draft: dict[str, Any] = {
        "public_id": public_id_for(record),
        "class": ll2_class(record),
        "status": ll2_status(record),
        "featured": False,
        "net": net,
        "net_precision": ll2_net_precision(net),
        "name": ll2_name(record),
        "vehicle_family_id": ll2_family_id(record),
        "vehicle_config_slug": ll2_config_slug(record),
        "external_ids": [{"system": "ll2", "value": rec_id}] if rec_id else [],
        "sources": [catalog_source_draft(record, retrieved_at=retrieved_at)],
    }
    return draft
