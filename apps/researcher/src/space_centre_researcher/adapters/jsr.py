"""Jonathan McDowell GCAT / JSR structured client. TSV only — never scrape HTML."""

from __future__ import annotations

import os
import re
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping, Sequence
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

DEFAULT_BASE_URL = "https://planet4589.org/space/gcat/tsv/ldes"
DEFAULT_FILES: tuple[str, ...] = ("O.tsv", "F.tsv", "E.tsv")
DEFAULT_RATE_LIMIT_PER_HOUR = 30
MAX_RETRIES = 4
REQUEST_TIMEOUT_S = 60.0
USER_AGENT = "space-centre-researcher/0.0.0"
SOURCE_WEIGHT = 80

# COSPAR series (year-sequence). Not the A/B object designator.
_COSPAR_SERIES = re.compile(r"^(\d{4})-(\d{1,3})$")
_JSR_CLASS_TAG = re.compile(r"^(\d{4})-([A-Z])(\d+)$")
_LAUNCH_CODE = re.compile(r"^([A-Z])([SFEUA])(\d{0,2})$", re.IGNORECASE)

_GREEK_ORDER: dict[str, int] = {
    "ALP": 1,
    "BET": 2,
    "GAM": 3,
    "DEL": 4,
    "EPS": 5,
    "ZET": 6,
    "ETA": 7,
    "THE": 8,
    "IOT": 9,
    "KAP": 10,
    "LAM": 11,
    "MU": 12,
    "NU": 13,
    "XI": 14,
    "OMI": 15,
    "PI": 16,
    "RHO": 17,
    "SIG": 18,
    "TAU": 19,
    "UPS": 20,
    "PHI": 21,
    "CHI": 22,
    "PSI": 23,
    "OME": 24,
}

_MONTHS: dict[str, int] = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

_QUARTERS: dict[str, int] = {"q1": 1, "q2": 4, "q3": 7, "q4": 10}

_ORBIT_DEST: dict[str, PayloadDestination] = {
    "leo": "leo",
    "sso": "leo",
    "meo": "meo",
    "geo": "geo",
    "gto": "geo",
    "heo": "heo",
    "mol": "heo",
    "tli": "tli",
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


def _slug(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:48] or "launch"


def _cell(row: Mapping[str, Any], *names: str) -> str | None:
    for name in names:
        value = row.get(name)
        if isinstance(value, str) and value.strip() and value.strip() != "-":
            return value.strip()
    return None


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


def parse_gcat_tsv(text: str) -> list[dict[str, str]]:
    header: list[str] | None = None
    rows: list[dict[str, str]] = []
    for raw_line in text.splitlines():
        line = raw_line.rstrip("\r")
        if not line.strip():
            continue
        if line.startswith("#"):
            if header is None and "\t" in line:
                header = [part.lstrip("#").strip() for part in line.split("\t")]
            continue
        if header is None:
            continue
        parts = line.split("\t")
        row: dict[str, str] = {}
        for index, key in enumerate(header):
            if not key:
                continue
            value = parts[index].strip() if index < len(parts) else ""
            if value and value != "-":
                row[key] = value
        if row.get("Launch_Tag"):
            rows.append(row)
    return rows


def parse_vague_date(raw: object) -> tuple[datetime, NetPrecision, bool]:
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("JSR launch is missing Launch_Date")
    text = raw.strip()
    if text.endswith("?"):
        text = text[:-1].rstrip()
    tokens = text.split()
    if not tokens:
        raise ValueError(f"unreadable VagueDate: {raw!r}")
    scheduled = False
    last = tokens[-1]
    if last.endswith("s") and not re.fullmatch(r"\d{4}s", last):
        scheduled = True
        trimmed = last[:-1]
        if trimmed:
            tokens[-1] = trimmed
        else:
            tokens.pop()
    year_tok = tokens[0]
    if not re.fullmatch(r"\d{4}", year_tok):
        raise ValueError(f"unreadable VagueDate year: {raw!r}")
    year = int(year_tok)
    if len(tokens) == 1:
        return datetime(year, 1, 1, tzinfo=timezone.utc), "year", scheduled

    month_tok = tokens[1].lower()
    if month_tok in _QUARTERS:
        return (
            datetime(year, _QUARTERS[month_tok], 1, tzinfo=timezone.utc),
            "quarter",
            scheduled,
        )
    if month_tok not in _MONTHS:
        raise ValueError(f"unreadable VagueDate month: {raw!r}")
    month = _MONTHS[month_tok]
    if len(tokens) == 2:
        return datetime(year, month, 1, tzinfo=timezone.utc), "month", scheduled

    day_tok = tokens[2]
    day_match = re.fullmatch(r"(\d{1,2})(?:\.(\d+))?", day_tok)
    if day_match is None:
        raise ValueError(f"unreadable VagueDate day: {raw!r}")
    day = int(day_match.group(1))
    if day_match.group(2) is not None:
        return datetime(year, month, day, tzinfo=timezone.utc), "hour", scheduled
    if len(tokens) == 3:
        return datetime(year, month, day, tzinfo=timezone.utc), "day", scheduled

    time_tok = tokens[3]
    hour_match = re.fullmatch(r"(\d{2})h", time_tok, re.IGNORECASE)
    if hour_match:
        hour = int(hour_match.group(1))
        return datetime(year, month, day, hour, tzinfo=timezone.utc), "hour", scheduled
    hms = re.fullmatch(r"(\d{2})(\d{2})(?::(\d{2})(?:\.\d+)?)?", time_tok)
    if hms is None:
        raise ValueError(f"unreadable VagueDate time: {raw!r}")
    hour = int(hms.group(1))
    minute = int(hms.group(2))
    if hms.group(3) is None:
        return datetime(year, month, day, hour, minute, tzinfo=timezone.utc), "minute", scheduled
    second = int(hms.group(3))
    return (
        datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc),
        "second",
        scheduled,
    )


def harvard_to_cospar(tag: str) -> str | None:
    parts = tag.split()
    if len(parts) < 2 or not re.fullmatch(r"\d{4}", parts[0]):
        return None
    year = parts[0]
    greek_parts = [part.upper() for part in parts[1:]]
    if len(greek_parts) == 1 and greek_parts[0] in _GREEK_ORDER:
        order = _GREEK_ORDER[greek_parts[0]]
    elif (
        len(greek_parts) == 2
        and len(greek_parts[0]) == 1
        and greek_parts[0].isalpha()
        and greek_parts[1] in _GREEK_ORDER
    ):
        cycle = ord(greek_parts[0]) - ord("A") + 1
        order = cycle * 24 + _GREEK_ORDER[greek_parts[1]]
    else:
        return None
    return f"{year}-{order:03d}"


def public_id_and_cospar(tag: str, net: datetime, name: str) -> tuple[str, str | None]:
    compact = " ".join(tag.split())
    modern = _COSPAR_SERIES.match(compact)
    if modern:
        series = f"{modern.group(1)}-{int(modern.group(2)):03d}"
        return series, series
    converted = harvard_to_cospar(compact)
    if converted:
        return converted, converted
    return f"sc-{net.strftime('%Y%m%d')}-{_slug(name)}", None


def map_status(code: str | None, *, scheduled: bool) -> LaunchStatus:
    if scheduled:
        return "scheduled"
    if not code:
        return "tbd"
    compact = re.sub(r"\s+", "", code)
    match = _LAUNCH_CODE.match(compact)
    if match is None:
        return "tbd"
    fraction = match.group(2).upper()
    digits = match.group(3)
    pct = int(digits) if digits else None
    if fraction in {"E", "A"}:
        return "prelaunch_failure"
    if fraction == "S":
        if pct is not None and pct < 100:
            return "partial_failure"
        return "success"
    if fraction == "F":
        if pct is not None and pct > 0:
            return "partial_failure"
        return "failure"
    return "tbd"


def map_class(code: str | None, tag: str) -> LaunchClass:
    compact = re.sub(r"\s+", "", code or "")
    category = compact[:1].upper() if compact else ""
    jsr_class = _JSR_CLASS_TAG.match(" ".join(tag.split()))
    if jsr_class:
        letter = jsr_class.group(2)
        if letter in {"F", "E", "U"}:
            return "orbital"
        if letter in {"A"}:
            return "atmospheric_test"
        return "suborbital"
    if category in {"O", "D", "F", "E", "U"}:
        return "orbital"
    if category in {"A", "T"}:
        return "atmospheric_test"
    return "suborbital"


def map_destination(category: str | None) -> PayloadDestination:
    joined = (category or "").lower()
    for key, dest in _ORBIT_DEST.items():
        if key in joined:
            return dest
    if any(hint in joined for hint in ("eeo", "dso", "esc", "helio", "interplanetary")):
        return "tli" if "lunar" in joined else "interplanetary"
    if "sub" in joined:
        return "suborbital"
    return "unknown"


def _source_url(file_name: str | None, base_url: str) -> str:
    if file_name:
        return f"{base_url.rstrip('/')}/{file_name}"
    return f"{DEFAULT_BASE_URL}/"


def normalize_jsr(record: RawRecord) -> LaunchDraft:
    if record["source"] != "jsr":
        raise ValueError(f"expected jsr record, got {record['source']}")
    payload = record["payload"]
    tag = _cell(payload, "Launch_Tag")
    if not tag:
        raise ValueError("JSR launch is missing Launch_Tag")
    net, precision, scheduled = parse_vague_date(_cell(payload, "Launch_Date"))
    name = _cell(payload, "Flight", "Mission", "Flight_ID", "PLName", "Name")
    if name is None:
        name = tag
    public_id, cospar_series = public_id_and_cospar(tag, net, name)
    launch_code = _cell(payload, "LaunchCode", "Launch_Code")
    category = _cell(payload, "Category")
    destination = map_destination(category)
    family_name = _cell(payload, "LV_Type")
    variant = _cell(payload, "Variant", "LV_Variant")
    operator = _cell(payload, "Agency", "Launch_Agency")
    file_name = _cell(payload, "_file")
    base_url = _cell(payload, "_base_url") or DEFAULT_BASE_URL
    payload_group: PayloadGroupDraft = {
        "name": name,
        "count": 1,
        "destination": destination,
        "is_primary": True,
        "sort_order": 0,
    }
    if operator:
        payload_group["operator"] = operator
    source: SourceDraft = {
        "url": _source_url(file_name, base_url),
        "title": f"GCAT: {name}",
        "kind": "structured_catalog",
        "retrieved_at": record["retrieved_at"],
        "weight": SOURCE_WEIGHT,
    }
    draft: LaunchDraft = {
        "public_id": public_id,
        "class": map_class(launch_code, tag),
        "status": map_status(launch_code, scheduled=scheduled),
        "featured": False,
        "net": _iso_z(net),
        "net_precision": precision,
        "name": name,
        "cospar_series": cospar_series,
        "external_ids": [{"system": "jsr", "value": " ".join(tag.split())}],
        "payload_groups": [payload_group],
        "sources": [source],
    }
    if family_name:
        draft["vehicle_family_id"] = _slug(family_name)
        if variant:
            draft["vehicle_config_slug"] = _slug(f"{family_name} {variant}")
        else:
            draft["vehicle_config_slug"] = _slug(family_name)
    return draft


class JsrClient:
    name = "jsr"

    def __init__(
        self,
        *,
        base_url: str | None = None,
        files: Sequence[str] | None = None,
        rate_limit_per_hour: int | None = None,
        requester: Requester | None = None,
        limiter: HourlyRateLimiter | None = None,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], datetime] | None = None,
        timeout: float = REQUEST_TIMEOUT_S,
    ) -> None:
        self.base_url = (base_url or os.environ.get("JSR_BASE_URL") or DEFAULT_BASE_URL).rstrip(
            "/"
        )
        self.files = tuple(files) if files is not None else DEFAULT_FILES
        if rate_limit_per_hour is None:
            raw = os.environ.get("JSR_RATE_LIMIT_PER_HOUR")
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
        since_dt = _parse_since(since)
        records: list[RawRecord] = []
        seen: set[str] = set()
        for file_name in self.files:
            remaining = None if limit is None else limit - len(records)
            if remaining is not None and remaining <= 0:
                break
            url = f"{self.base_url}/{file_name}"
            text = self._get_text(url)
            for item in parse_gcat_tsv(text):
                tag = item.get("Launch_Tag")
                if not tag:
                    continue
                key = " ".join(tag.split())
                if key in seen:
                    continue
                if since_dt is not None:
                    date_raw = item.get("Launch_Date")
                    if not date_raw:
                        continue
                    try:
                        net, _precision, _scheduled = parse_vague_date(date_raw)
                    except ValueError:
                        continue
                    if net < since_dt:
                        continue
                seen.add(key)
                payload = dict(item)
                payload["_file"] = file_name
                payload["_base_url"] = self.base_url
                records.append(
                    {"source": "jsr", "retrieved_at": retrieved_at, "payload": payload}
                )
                if limit is not None and len(records) >= limit:
                    return records
        return records

    def normalize(self, record: RawRecord) -> LaunchDraft:
        return normalize_jsr(record)

    def _headers(self) -> dict[str, str]:
        return {
            "Accept": "text/tab-separated-values, text/plain, */*",
            "User-Agent": USER_AGENT,
        }

    def _get_text(self, url: str) -> str:
        last_error: Exception | None = None
        for attempt in range(MAX_RETRIES):
            self._limiter.wait()
            try:
                status, headers, body = self._requester(url, self._headers(), self.timeout)
            except TimeoutError as exc:
                last_error = RuntimeError(f"JSR timeout for {url}")
                last_error.__cause__ = exc
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(min(3600.0, 60.0 * (2**attempt)))
                    continue
                raise last_error from exc
            except urllib.error.URLError as exc:
                if isinstance(exc, urllib.error.HTTPError):
                    raise
                last_error = RuntimeError(f"JSR transport error for {url}: {exc.reason}")
                last_error.__cause__ = exc
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(min(3600.0, 60.0 * (2**attempt)))
                    continue
                raise last_error from exc
            if status == 429 or status >= 500:
                delay = _retry_after_seconds(headers)
                if delay is None:
                    delay = min(3600.0, 60.0 * (2**attempt))
                last_error = RuntimeError(f"JSR HTTP {status} for {url}")
                if attempt + 1 < MAX_RETRIES:
                    self._sleep(delay)
                    continue
                raise last_error
            if status >= 400:
                snippet = body[:200].decode("utf-8", errors="replace")
                raise RuntimeError(f"JSR HTTP {status} for {url}: {snippet}")
            try:
                return body.decode("utf-8")
            except UnicodeDecodeError:
                return body.decode("latin-1")
        raise last_error or RuntimeError(f"JSR request failed for {url}")


def _parse_since(since: datetime | str | None) -> datetime | None:
    if since is None:
        return None
    if isinstance(since, datetime):
        value = since
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    text = since.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)
