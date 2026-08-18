"""Incremental Launch Library 2 client. One quota. No researcher adapters."""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlparse

import httpx

from space_centre_agent.xai_client import redact_secrets

DEFAULT_BASE_URL = "https://ll.thespacedevs.com/2.2.0"
CONNECT_TIMEOUT_S = 10.0
READ_TIMEOUT_S = 30.0
MAX_PAGES = 3
PAGE_LIMIT = 100
DEFAULT_LOOKBACK = timedelta(hours=24)
_FIXTURES_ENV = "SC_LL2_FIXTURES"

logger = logging.getLogger("space_centre_agent.ll2")


class MissingLl2KeyError(RuntimeError):
    """Process is not --offline / fixtures and LL2_API_KEY is unset."""


class Ll2Error(RuntimeError):
    """Fixture or configuration problem (not an HTTP 429)."""


class _RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact_secrets(record.getMessage())
        record.args = ()
        return True


logger.addFilter(_RedactingFilter())


class _TokenAuth(httpx.Auth):
    def __init__(self, token: str) -> None:
        self._token = token

    def auth_flow(self, request: httpx.Request):
        request.headers["Authorization"] = f"Token {self._token}"
        yield request

    def __repr__(self) -> str:
        return "TokenAuth([REDACTED])"


def utc_stamp(value: datetime) -> str:
    return value.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def lookback_cursor(now: datetime | None = None, lookback: timedelta = DEFAULT_LOOKBACK) -> str:
    """Null-cursor window. Incremental only — never an unbounded catalog read."""
    return utc_stamp((now or datetime.now(UTC)) - lookback)


def find_ll2_fixtures_dir(start: Path | None = None) -> Path:
    env = os.environ.get(_FIXTURES_ENV)
    if env:
        path = Path(env)
        if not path.is_dir():
            raise Ll2Error(f"{_FIXTURES_ENV} is not a directory: {path}")
        return path

    here = start or Path(__file__).resolve()
    for parent in [here, *here.parents]:
        candidate = parent / "packages" / "fixtures" / "ll2"
        if candidate.is_dir() and any(candidate.glob("*.json")):
            return candidate
    raise Ll2Error("packages/fixtures/ll2 not found; set SC_LL2_FIXTURES")


def _timeout() -> httpx.Timeout:
    return httpx.Timeout(READ_TIMEOUT_S, connect=CONNECT_TIMEOUT_S)


def _record_id(record: Mapping[str, Any]) -> str:
    return str(record.get("id") or "").strip()


def _at_or_after(value: str | None, cursor: str | None) -> bool:
    if not cursor:
        return True
    if not value:
        return False
    return value >= cursor


@dataclass
class Ll2Delta:
    """Incremental changed/net pages. Never a historical backfill."""

    records: list[dict[str, Any]] = field(default_factory=list)
    pages: int = 0
    stopped_on_429: bool = False
    complete: bool = True
    cursor_from: str | None = None


class Ll2Client:
    """changed/net since cursor. 1–3 pages. 429 ends the fetch, not the run."""

    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str | None = None,
        offline: bool = False,
        fixtures_dir: str | Path | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        path = Path(fixtures_dir) if fixtures_dir is not None else None
        key = api_key if api_key is not None else os.environ.get("LL2_API_KEY", "")
        key = (key or "").strip()
        if path is None and not offline and not key:
            raise MissingLl2KeyError("LL2_API_KEY is required unless --offline")
        if path is None and offline:
            path = find_ll2_fixtures_dir()
        self._api_key = key
        self._offline = offline
        self.fixtures_dir = path
        self.base_url = (base_url or os.environ.get("LL2_BASE_URL") or DEFAULT_BASE_URL).rstrip(
            "/"
        )
        auth = _TokenAuth(self._api_key) if self._api_key and path is None else None
        self._http = httpx.Client(
            base_url=self.base_url,
            timeout=_timeout(),
            auth=auth,
            headers={"Accept": "application/json"},
            transport=transport,
            follow_redirects=False,
        )

    @classmethod
    def from_env(cls, *, offline: bool = False, **kwargs: Any) -> Ll2Client:
        env_dir = os.environ.get(_FIXTURES_ENV)
        if env_dir and "fixtures_dir" not in kwargs:
            kwargs["fixtures_dir"] = env_dir
        return cls(offline=offline, **kwargs)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> Ll2Client:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __repr__(self) -> str:
        return (
            f"Ll2Client(base_url={self.base_url!r}, offline={self._offline}, "
            f"fixtures={str(self.fixtures_dir) if self.fixtures_dir else None!r})"
        )

    def fetch_since(
        self,
        cursor: str | None,
        *,
        now: datetime | None = None,
        lookback: timedelta = DEFAULT_LOOKBACK,
    ) -> Ll2Delta:
        """Pull incremental changed + net pages since cursor. Max 3. Stop on 429."""
        since = cursor or lookback_cursor(now, lookback)
        if self.fixtures_dir is not None:
            return self._fetch_fixtures(since)
        return self._fetch_live(since)

    def _fetch_fixtures(self, since: str) -> Ll2Delta:
        pages = [
            *sorted(self.fixtures_dir.glob("changed-*.json")),
            *sorted(self.fixtures_dir.glob("net-*.json")),
        ]
        if not pages:
            pages = sorted(self.fixtures_dir.glob("*.json"))
        delta = Ll2Delta(cursor_from=since)
        seen: set[str] = set()
        for path in pages[:MAX_PAGES]:
            payload = json.loads(path.read_text(encoding="utf-8"))
            if payload.get("error") == "throttled" or payload.get("status") == 429:
                delta.stopped_on_429 = True
                delta.complete = False
                break
            delta.pages += 1
            kind = "net" if path.name.startswith("net-") else "changed"
            for record in payload.get("results") or []:
                if not isinstance(record, dict):
                    continue
                stamp = record.get("net") if kind == "net" else record.get("last_updated")
                if not _at_or_after(stamp if isinstance(stamp, str) else None, since):
                    continue
                rec_id = _record_id(record)
                if rec_id and rec_id in seen:
                    continue
                if rec_id:
                    seen.add(rec_id)
                delta.records.append(record)
            if payload.get("next") and path == pages[min(len(pages), MAX_PAGES) - 1]:
                delta.complete = False
        delta.records.sort(key=lambda row: str(row.get("last_updated") or row.get("net") or ""))
        return delta

    def _fetch_live(self, since: str) -> Ll2Delta:
        delta = Ll2Delta(cursor_from=since)
        seen: set[str] = set()
        queries = [
            {
                "last_updated__gte": since,
                "ordering": "last_updated",
                "limit": PAGE_LIMIT,
                "mode": "list",
            },
            {
                "net__gte": since,
                "ordering": "net",
                "limit": PAGE_LIMIT,
                "mode": "list",
            },
        ]
        for params in queries:
            if delta.pages >= MAX_PAGES or delta.stopped_on_429:
                break
            path: str | None = "/launch/"
            query: Mapping[str, Any] | None = params
            while path and delta.pages < MAX_PAGES:
                status, body = self._get(path, query)
                query = None
                if status == 429:
                    delta.stopped_on_429 = True
                    delta.complete = False
                    logger.info("ll2 429 after %s page(s); finishing with fetched rows", delta.pages)
                    return delta
                if status >= 400:
                    raise Ll2Error(f"LL2 HTTP {status}")
                delta.pages += 1
                for record in body.get("results") or []:
                    if not isinstance(record, dict):
                        continue
                    rec_id = _record_id(record)
                    if rec_id and rec_id in seen:
                        continue
                    if rec_id:
                        seen.add(rec_id)
                    delta.records.append(record)
                nxt = body.get("next")
                path = None
                if isinstance(nxt, str) and nxt:
                    parsed = urlparse(nxt)
                    path = parsed.path or "/launch/"
                    if parsed.query:
                        path = f"{path}?{parsed.query}"
                    if delta.pages >= MAX_PAGES:
                        delta.complete = False
                        break
        delta.records.sort(key=lambda row: str(row.get("last_updated") or row.get("net") or ""))
        return delta

    def _get(self, path: str, params: Mapping[str, Any] | None) -> tuple[int, dict[str, Any]]:
        request = self._http.build_request("GET", path, params=dict(params) if params else None)
        response = self._http.send(request)
        logger.debug(
            "ll2 GET %s authorization=%s",
            request.url.copy_with(params=request.url.params),
            redact_secrets(request.headers.get("authorization", "")) or "-",
        )
        if not response.content:
            return response.status_code, {}
        try:
            data = response.json()
        except json.JSONDecodeError as exc:
            raise Ll2Error(f"LL2 returned non-JSON: {exc}") from exc
        return response.status_code, data if isinstance(data, dict) else {"value": data}
