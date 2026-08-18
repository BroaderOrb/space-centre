"""Launch Library 2 structured client. JSON only — never scrape HTML."""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from datetime import datetime, timezone
from typing import Any

from space_centre_contracts import (
    LaunchClass,
    LaunchDraft,
    LaunchStatus,
    NetPrecision,
    PayloadDestination,
    PayloadGroupDraft,
    SourceDraft,
)

from space_centre_researcher.adapters.base import RawRecord
from space_centre_researcher.rate_limit import HourlyRateLimiter

DEFAULT_BASE_URL = "https://ll.thespacedevs.com/2.3.0"
DEFAULT_RATE_LIMIT_PER_HOUR = 15
MAX_PAGE_SIZE = 100
MAX_RETRIES = 4
REQUEST_TIMEOUT_S = 60.0
USER_AGENT = "space-centre-researcher/0.0.0"

# COSPAR launch series, not the A/B object designator.
_COSPAR_SERIES = re.compile(r"^\d{4}-\d{3}$")

_STATUS_BY_ID: dict[int, LaunchStatus] = {
    1: "go",
    2: "tbd",
    3: "success",
    4: "failure",
    5: "hold",
    6: "in_flight",
    7: "partial_failure",
    8: "scheduled",
    9: "success",
}

_STATUS_BY_ABBREV: dict[str, LaunchStatus] = {
    "go": "go",
    "tbd": "tbd",
    "success": "success",
    "failure": "failure",
    "hold": "hold",
    "in flight": "in_flight",
    "partial failure": "partial_failure",
    "tbc": "scheduled",
    "deployed": "success",
}

_PREC_BY_TOKEN: dict[str, NetPrecision] = {
    "second": "second",
    "sec": "second",
    "minute": "minute",
    "min": "minute",
    "hour": "hour",
    "hr": "hour",
    "day": "day",
    "month": "month",
    "mon": "month",
    "quarter": "quarter",
    "qtr": "quarter",
    "year": "year",
    "yr": "year",
}

_ORBIT_DEST: dict[str, PayloadDestination] = {
    "leo": "leo",
    "sso": "leo",
    "po": "leo",
    "vleo": "leo",
    "meo": "meo",
    "geo": "geo",
    "gto": "geo",
    "heo": "heo",
    "tli": "tli",
    "sub": "suborbital",
    "suborbital": "suborbital",
}

Requester = Callable[[str, dict[str, str], float], tuple[int, Mapping[str, str], bytes]]


def default_requester(
    url: str, headers: dict[str, str], timeout: float
) -> tuple[int, Mapping[str, str], bytes]:
    request = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw_headers = {k.lower(): v for k, v in response.headers.items()}
            return int(response.status), raw_headers, response.read()
    except urllib.error.HTTPError as exc:
        raw_headers = {k.lower(): v for k, v in (exc.headers or {}).items()}
        body = exc.read() if exc.fp is not None else b""
        return int(exc.code), raw_headers, body


def _iso_z(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_net(raw: object) -> datetime:
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("LL2 launch is missing net")
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _slug(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:48] or "launch"


def _mapping(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _header_get(headers: Mapping[str, str], name: str) -> str | None:
    want = name.lower()
    for key, value in headers.items():
        if key.lower() == want:
            return value
    return None


def _retry_after_seconds(headers: Mapping[str, str]) -> float | None:
    raw = _header_get(headers, "retry-after")
    if raw is None:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        return None


def map_status(payload: Mapping[str, Any]) -> LaunchStatus:
    status = _mapping(payload.get("status"))
    status_id = status.get("id")
    if isinstance(status_id, int) and status_id in _STATUS_BY_ID:
        return _STATUS_BY_ID[status_id]
    abbrev = status.get("abbrev") or status.get("name") or ""
    return _STATUS_BY_ABBREV.get(str(abbrev).strip().lower(), "tbd")


def map_precision(payload: Mapping[str, Any], net: datetime) -> NetPrecision:
    precision = _mapping(payload.get("net_precision"))
    for token in (precision.get("name"), precision.get("abbrev")):
        if isinstance(token, str):
            mapped = _PREC_BY_TOKEN.get(token.strip().lower())
            if mapped:
                return mapped
    if net.hour == 0 and net.minute == 0 and net.second == 0:
        return "day"
    return "second"


def map_destination(orbit: Mapping[str, Any]) -> PayloadDestination:
    tokens = [orbit.get("abbrev"), orbit.get("name")]
    joined = " ".join(str(token) for token in tokens if token).lower()
    for key, dest in _ORBIT_DEST.items():
        if key in joined:
            return dest
    if any(
        hint in joined
        for hint in (
            "helio",
            "mars",
            "venus",
            "jupiter",
            "interplanetary",
            "escape",
            "solar",
            "deep space",
            "lunar",
        )
    ):
        return "tli" if "lunar" in joined else "interplanetary"
    if "geo" in joined or "geostationary" in joined or "geosynchronous" in joined:
        return "geo"
    return "unknown"


def map_class(payload: Mapping[str, Any], destination: PayloadDestination) -> LaunchClass:
    if destination == "suborbital":
        return "suborbital"
    mission = _mapping(payload.get("mission"))
    orbit = _mapping(mission.get("orbit"))
    name = f"{orbit.get('name') or ''} {orbit.get('abbrev') or ''}".lower()
    if "suborbital" in name or name.strip() == "sub":
        return "suborbital"
    return "orbital"


def public_id_and_cospar(payload: Mapping[str, Any], net: datetime) -> tuple[str, str | None]:
    designator = payload.get("launch_designator")
    if isinstance(designator, str) and _COSPAR_SERIES.match(designator.strip()):
        series = designator.strip()
        return series, series
    mission = _mapping(payload.get("mission"))
    raw = mission.get("name") or payload.get("slug") or payload.get("name") or "launch"
    if isinstance(raw, str) and " | " in raw:
        raw = raw.split(" | ", 1)[1]
    return f"sc-{net.strftime('%Y%m%d')}-{_slug(str(raw))}", None


def _vehicle_names(payload: Mapping[str, Any]) -> tuple[str | None, str | None]:
    rocket = _mapping(payload.get("rocket"))
    config = _mapping(rocket.get("configuration"))
    family_name: str | None = None
    families = config.get("families")
    if isinstance(families, list) and families:
        last = families[-1]
        if isinstance(last, dict):
            name = last.get("name")
            if isinstance(name, str) and name.strip():
                family_name = name.strip()
        elif isinstance(last, str) and last.strip():
            family_name = last.strip()
    if family_name is None:
        name = config.get("name")
        if isinstance(name, str) and name.strip():
            family_name = name.strip()
    full = config.get("full_name") or config.get("name")
    config_slug = _slug(str(full)) if isinstance(full, str) and full.strip() else None
    family_id = _slug(family_name) if family_name else None
    return family_id, config_slug


def _source_url(payload: Mapping[str, Any]) -> str:
    raw = payload.get("url")
    if not isinstance(raw, str) or not raw.strip():
        launch_id = payload.get("id")
        return f"{DEFAULT_BASE_URL}/launches/{launch_id}/"
    url = raw.strip().split("?", 1)[0]
    return url.replace("lldev.thespacedevs.com", "ll.thespacedevs.com")


def normalize_ll2(record: RawRecord) -> LaunchDraft:
    if record["source"] != "ll2":
        raise ValueError(f"expected ll2 record, got {record['source']}")
    payload = record["payload"]
    launch_id = payload.get("id")
    if not launch_id:
        raise ValueError("LL2 launch is missing id")
    net = _parse_net(payload.get("net"))
    public_id, cospar_series = public_id_and_cospar(payload, net)
    mission = _mapping(payload.get("mission"))
    destination = map_destination(_mapping(mission.get("orbit")))
    mission_name = mission.get("name")
    name = mission_name if isinstance(mission_name, str) and mission_name.strip() else None
    if name is None:
        raw_name = payload.get("name")
        if not isinstance(raw_name, str) or not raw_name.strip():
            raise ValueError("LL2 launch is missing name")
        name = raw_name.strip()
    family_id, config_slug = _vehicle_names(payload)
    operator = _mapping(payload.get("launch_service_provider")).get("name")
    kind = mission.get("type")
    payload_group: PayloadGroupDraft = {
        "name": name,
        "count": 1,
        "destination": destination,
        "is_primary": True,
        "sort_order": 0,
    }
    if isinstance(kind, str) and kind.strip():
        payload_group["kind"] = kind.strip()
    if isinstance(operator, str) and operator.strip():
        payload_group["operator"] = operator.strip()
    source: SourceDraft = {
        "url": _source_url(payload),
        "title": f"Launch Library 2: {name}",
        "kind": "structured_catalog",
        "retrieved_at": record["retrieved_at"],
        "weight": 50,
    }
    draft: LaunchDraft = {
        "public_id": public_id,
        "class": map_class(payload, destination),
        "status": map_status(payload),
        "featured": False,
        "net": _iso_z(net),
        "net_precision": map_precision(payload, net),
        "name": name,
        "cospar_series": cospar_series,
        "external_ids": [{"system": "ll2", "value": str(launch_id)}],
        "payload_groups": [payload_group],
        "sources": [source],
    }
    if family_id:
        draft["vehicle_family_id"] = family_id
    if config_slug:
        draft["vehicle_config_slug"] = config_slug
    return draft


class Ll2Client:
    name = "ll2"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        rate_limit_per_hour: int | None = None,
        requester: Requester | None = None,
        limiter: HourlyRateLimiter | None = None,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], datetime] | None = None,
        timeout: float = REQUEST_TIMEOUT_S,
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("LL2_API_KEY")
        self.base_url = (base_url or os.environ.get("LL2_BASE_URL") or DEFAULT_BASE_URL).rstrip(
            "/"
        )
        if rate_limit_per_hour is None:
            raw = os.environ.get("LL2_RATE_LIMIT_PER_HOUR")
            rate_limit_per_hour = (
                int(raw) if raw not in (None, "") else DEFAULT_RATE_LIMIT_PER_HOUR
            )
        self.rate_limit_per_hour = rate_limit_per_hour
        self._requester = requester or default_requester
        self._limiter = limiter or HourlyRateLimiter(rate_limit_per_hour, sleep=sleep)
        self._sleep = sleep
        self._now = now or (lambda: datetime.now(timezone.utc))
        self.timeout = timeout

    def fetch(
        self, since: datetime | str | None = None, *, limit: int | None = None
    ) -> list[RawRecord]:
        retrieved_at = _iso_z(self._now())
        records: list[RawRecord] = []
        url: str | None = self._first_page_url(since, limit)
        while url:
            remaining = None if limit is None else limit - len(records)
            if remaining is not None and remaining <= 0:
                break
            page = self._get_json(url)
            results = page.get("results")
            if not isinstance(results, list):
                raise ValueError("LL2 page is missing results")
            for item in results:
                if not isinstance(item, dict):
                    continue
                records.append(
                    {"source": "ll2", "retrieved_at": retrieved_at, "payload": item}
                )
                if limit is not None and len(records) >= limit:
                    return records
            next_url = page.get("next")
            url = next_url if isinstance(next_url, str) and next_url else None
        return records

    def normalize(self, record: RawRecord) -> LaunchDraft:
        return normalize_ll2(record)

    def _first_page_url(self, since: datetime | str | None, limit: int | None) -> str:
        page_size = MAX_PAGE_SIZE if limit is None else max(1, min(MAX_PAGE_SIZE, limit))
        params: dict[str, str] = {
            "mode": "normal",
            "ordering": "net",
            "limit": str(page_size),
            "format": "json",
        }
        if since is not None:
            if isinstance(since, datetime):
                params["last_updated__gte"] = _iso_z(since)
            else:
                params["last_updated__gte"] = since
        return f"{self.base_url}/launches/?{urllib.parse.urlencode(params)}"

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }
        key = (self.api_key or "").strip()
        if key:
            headers["Authorization"] = f"Token {key}"
        return headers

    def _get_json(self, url: str) -> dict[str, Any]:
        last_error: Exception | None = None
        for attempt in range(MAX_RETRIES):
            self._limiter.wait()
            try:
                status, headers, body = self._requester(url, self._headers(), self.timeout)
            except TimeoutError as exc:
                last_error = RuntimeError(f"LL2 timeout for {url}")
                last_error.__cause__ = exc
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(min(3600.0, 60.0 * (2**attempt)))
                    continue
                raise last_error from exc
            except urllib.error.URLError as exc:
                # HTTPError is a URLError; default_requester already maps it to a status.
                if isinstance(exc, urllib.error.HTTPError):
                    raise
                last_error = RuntimeError(f"LL2 transport error for {url}: {exc.reason}")
                last_error.__cause__ = exc
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(min(3600.0, 60.0 * (2**attempt)))
                    continue
                raise last_error from exc
            if status == 429 or status >= 500:
                delay = _retry_after_seconds(headers)
                if delay is None:
                    delay = min(3600.0, 60.0 * (2**attempt))
                last_error = RuntimeError(f"LL2 HTTP {status} for {url}")
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(delay)
                    continue
                raise last_error
            if status >= 400:
                snippet = body[:200].decode("utf-8", errors="replace")
                raise RuntimeError(f"LL2 HTTP {status} for {url}: {snippet}")
            try:
                parsed = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise RuntimeError(f"LL2 returned non-JSON for {url}") from exc
            if not isinstance(parsed, dict):
                raise RuntimeError(f"LL2 returned a non-object for {url}")
            return parsed
        raise last_error or RuntimeError(f"LL2 request failed for {url}")
