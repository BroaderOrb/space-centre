"""Thin client for committed OpenAPI write routes. No DATABASE_URL."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Mapping
from urllib.parse import urlparse

import httpx

from space_centre_agent.upsert import idempotency_key
from space_centre_agent.xai_client import redact_secrets

DEFAULT_BASE_URL = "http://127.0.0.1:8080"
CONNECT_TIMEOUT_S = 10.0
READ_TIMEOUT_S = 30.0
MAX_ATTEMPTS = 4

logger = logging.getLogger("space_centre_agent.api")


class MissingServiceTokenError(RuntimeError):
    """Process is not --dry-run and SC_SERVICE_TOKEN is unset."""


class InternalApiHttpError(RuntimeError):
    """Non-success response from the internal API after retries."""

    def __init__(self, message: str, *, status_code: int, body: Any = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.body = body


class FlycastTlsError(ValueError):
    """Flycast / 6PN do not terminate TLS; the client must use http://."""


class _RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact_secrets(record.getMessage())
        record.args = ()
        return True


logger.addFilter(_RedactingFilter())


class _BearerAuth(httpx.Auth):
    def __init__(self, token: str) -> None:
        self._token = token

    def auth_flow(self, request: httpx.Request):
        request.headers["Authorization"] = f"Bearer {self._token}"
        yield request

    def __repr__(self) -> str:
        return "BearerAuth([REDACTED])"


@dataclass(frozen=True)
class ApiResult:
    method: str
    path: str
    status: int | None
    body: dict[str, Any]
    dry_run: bool
    idempotency_key: str | None = None
    headers: Mapping[str, str] = field(default_factory=dict)


def _timeout() -> httpx.Timeout:
    return httpx.Timeout(READ_TIMEOUT_S, connect=CONNECT_TIMEOUT_S)


def _backoff_s(attempt: int) -> float:
    return (0.5 * (2**attempt)) + random.uniform(0.0, 0.5)


def _retry_after_s(response: httpx.Response, attempt: int) -> float:
    raw = response.headers.get("retry-after")
    if raw:
        try:
            return max(0.0, float(raw))
        except ValueError:
            pass
    return _backoff_s(attempt)


def _private_mesh_host(base_url: str) -> bool:
    host = (urlparse(base_url).hostname or "").lower()
    return host.endswith(".flycast") or host.endswith(".internal")


def flycast_local_address(base_url: str) -> str | None:
    """IPv6 bind for Flycast / .internal; None on loopback and public hosts."""
    return "::" if _private_mesh_host(base_url) else None


def resolve_base_url(base_url: str) -> str:
    """Strip a trailing slash. Flycast has no TLS terminator, so reject https://."""
    trimmed = base_url.rstrip("/")
    if _private_mesh_host(trimmed) and urlparse(trimmed).scheme == "https":
        raise FlycastTlsError(
            f"Flycast does not terminate TLS; use http:// not https:// ({trimmed})"
        )
    return trimmed


def _default_transport(base_url: str) -> httpx.BaseTransport:
    # Flycast / 6PN are IPv6-only; bind local v6 so we never attempt A records.
    local = flycast_local_address(base_url)
    return httpx.HTTPTransport(local_address=local) if local else httpx.HTTPTransport()


def _run_patch_slot(body: Mapping[str, Any]) -> str:
    # Status + body digest: failed then succeeded are distinct; a retry of the
    # same PATCH (including a cursor heartbeat) still replays.
    status = str(body.get("status") or "patch")
    encoded = json.dumps(dict(body), sort_keys=True, separators=(",", ":"), default=str)
    digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:12]
    return f"{status}-{digest}"


def _json_body(response: httpx.Response) -> dict[str, Any]:
    if not response.content:
        return {}
    data = response.json()
    return data if isinstance(data, dict) else {"value": data}


class InternalApiClient:
    """Writes only through /v1/internal/* with SC_SERVICE_TOKEN. Never opens Postgres."""

    def __init__(
        self,
        service_token: str | None = None,
        *,
        base_url: str | None = None,
        dry_run: bool = False,
        transport: httpx.BaseTransport | None = None,
        sleeper: Any = time.sleep,
    ) -> None:
        token = service_token if service_token is not None else os.environ.get("SC_SERVICE_TOKEN", "")
        token = (token or "").strip()
        if not dry_run and not token:
            raise MissingServiceTokenError("SC_SERVICE_TOKEN is required unless --dry-run")
        resolved = resolve_base_url(base_url or os.environ.get("SC_API_BASE") or DEFAULT_BASE_URL)
        self._token = token
        self._dry_run = dry_run
        self.base_url = resolved
        self._sleep = sleeper
        auth = _BearerAuth(self._token) if self._token else None
        self._http = httpx.Client(
            base_url=self.base_url,
            timeout=_timeout(),
            auth=auth,
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            transport=transport if transport is not None else _default_transport(self.base_url),
            follow_redirects=False,
        )

    @classmethod
    def from_env(cls, *, dry_run: bool = False, **kwargs: Any) -> InternalApiClient:
        return cls(dry_run=dry_run, **kwargs)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> InternalApiClient:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __repr__(self) -> str:
        return f"InternalApiClient(base_url={self.base_url!r}, dry_run={self._dry_run})"

    def _log_request(self, request: httpx.Request) -> None:
        authorization = request.headers.get("authorization", "")
        safe_auth = redact_secrets(authorization) if authorization else ""
        logger.debug(
            "api %s %s authorization=%s",
            request.method,
            request.url.copy_with(params=request.url.params),
            safe_auth or "-",
        )

    def _send(
        self,
        method: str,
        path: str,
        *,
        json: Mapping[str, Any] | None = None,
        params: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
        write: bool = False,
        idem_key: str | None = None,
    ) -> ApiResult:
        extra = dict(headers or {})
        if write and idem_key:
            extra["Idempotency-Key"] = idem_key
        if write and self._dry_run:
            logger.info(
                "dry-run skip %s %s idempotency_key=%s",
                method,
                path,
                idem_key or "-",
            )
            return ApiResult(
                method=method,
                path=path,
                status=None,
                body={},
                dry_run=True,
                idempotency_key=idem_key,
            )

        last_error: Exception | None = None
        for attempt in range(MAX_ATTEMPTS):
            try:
                request = self._http.build_request(
                    method,
                    path,
                    json=dict(json) if json is not None else None,
                    params=dict(params) if params is not None else None,
                    headers=extra or None,
                )
                response = self._http.send(request)
                self._log_request(request)
            except httpx.TransportError as exc:
                last_error = exc
                if attempt == MAX_ATTEMPTS - 1:
                    break
                self._sleep(_backoff_s(attempt))
                continue
            if response.status_code in {429, 500, 502, 503, 504}:
                last_error = InternalApiHttpError(
                    f"internal API HTTP {response.status_code} after {attempt + 1} attempt(s)",
                    status_code=response.status_code,
                    body=_json_body(response),
                )
                if attempt == MAX_ATTEMPTS - 1:
                    break
                self._sleep(_retry_after_s(response, attempt))
                continue
            if response.status_code >= 400:
                raise InternalApiHttpError(
                    f"internal API HTTP {response.status_code}: {response.reason_phrase}",
                    status_code=response.status_code,
                    body=_json_body(response),
                )
            return ApiResult(
                method=method,
                path=path,
                status=response.status_code,
                body=_json_body(response),
                dry_run=False,
                idempotency_key=idem_key,
                headers=response.headers,
            )
        raise InternalApiHttpError(
            str(last_error) if last_error else "internal API request failed",
            status_code=getattr(last_error, "status_code", 0) if last_error else 0,
            body=getattr(last_error, "body", None) if last_error else None,
        )

    def _write_key(self, *, date: Any, launch_public_id: str, prompt_tag: str) -> str:
        return idempotency_key(date, launch_public_id, prompt_tag)

    def get_launches(
        self,
        *,
        updated_since: str | None = None,
        external_system: str | None = None,
        external_value: str | None = None,
        cursor: str | None = None,
        limit: int | None = None,
        status: str | None = None,
    ) -> ApiResult:
        params: dict[str, Any] = {}
        if updated_since is not None:
            params["updatedSince"] = updated_since
        if external_system is not None:
            params["externalSystem"] = external_system
        if external_value is not None:
            params["externalValue"] = external_value
        if cursor is not None:
            params["cursor"] = cursor
        if limit is not None:
            params["limit"] = limit
        if status is not None:
            params["status"] = status
        return self._send("GET", "/v1/launches", params=params or None)

    def get_launch(self, launch_id: str) -> ApiResult:
        return self._send("GET", f"/v1/launches/{launch_id}")

    def get_sources(self, launch_id: str) -> ApiResult:
        return self._send("GET", f"/v1/launches/{launch_id}/sources")

    def get_summary(self, launch_id: str) -> ApiResult:
        return self._send("GET", f"/v1/launches/{launch_id}/summary")

    def get_visual(self, launch_id: str) -> ApiResult:
        return self._send("GET", f"/v1/launches/{launch_id}/visual")

    def get_vehicle(self, family_id: str) -> ApiResult:
        return self._send("GET", f"/v1/vehicles/{family_id}")

    def upsert_launch(
        self,
        draft: Mapping[str, Any],
        *,
        date: Any,
        prompt_tag: str,
        launch_public_id: str | None = None,
    ) -> ApiResult:
        public_id = launch_public_id or str(draft["public_id"])
        key = self._write_key(date=date, launch_public_id=public_id, prompt_tag=prompt_tag)
        return self._send(
            "POST",
            "/v1/internal/launches",
            json=draft,
            write=True,
            idem_key=key,
        )

    def patch_launch(
        self,
        launch_id: str,
        body: Mapping[str, Any],
        *,
        if_match: str,
        date: Any,
        prompt_tag: str,
        launch_public_id: str | None = None,
    ) -> ApiResult:
        public_id = launch_public_id or launch_id
        key = self._write_key(date=date, launch_public_id=public_id, prompt_tag=prompt_tag)
        return self._send(
            "PATCH",
            f"/v1/internal/launches/{launch_id}",
            json=body,
            headers={"If-Match": if_match},
            write=True,
            idem_key=key,
        )

    def patch_visual(
        self,
        launch_id: str,
        body: Mapping[str, Any],
        *,
        if_match: str,
        date: Any,
        prompt_tag: str,
        launch_public_id: str | None = None,
    ) -> ApiResult:
        public_id = launch_public_id or launch_id
        key = self._write_key(date=date, launch_public_id=public_id, prompt_tag=prompt_tag)
        return self._send(
            "PATCH",
            f"/v1/internal/launches/{launch_id}/visual",
            json=body,
            headers={"If-Match": if_match},
            write=True,
            idem_key=key,
        )

    def put_summary(
        self,
        launch_id: str,
        body: Mapping[str, Any],
        *,
        date: Any,
        prompt_tag: str,
        launch_public_id: str | None = None,
    ) -> ApiResult:
        public_id = launch_public_id or launch_id
        key = self._write_key(date=date, launch_public_id=public_id, prompt_tag=prompt_tag)
        return self._send(
            "PUT",
            f"/v1/internal/launches/{launch_id}/summary",
            json=body,
            write=True,
            idem_key=key,
        )

    def put_sources(
        self,
        launch_id: str,
        items: list[Mapping[str, Any]],
        *,
        date: Any,
        prompt_tag: str,
        launch_public_id: str | None = None,
    ) -> ApiResult:
        public_id = launch_public_id or launch_id
        key = self._write_key(date=date, launch_public_id=public_id, prompt_tag=prompt_tag)
        return self._send(
            "PUT",
            f"/v1/internal/launches/{launch_id}/sources",
            json={"items": list(items)},
            write=True,
            idem_key=key,
        )

    def start_run(self, *, date: Any, attempt: str | None = None) -> ApiResult:
        # Per-call attempt so a same-day catch-up is a new run; _send retries
        # reuse this key so a transport blip does not mint two rows.
        token = (attempt or uuid.uuid4().hex).strip()
        if not token:
            raise ValueError("start_run attempt must be non-empty")
        key = self._write_key(date=date, launch_public_id="run", prompt_tag=f"start-{token}")
        return self._send("POST", "/v1/internal/agent/runs", json={}, write=True, idem_key=key)

    def list_runs(self, *, status: str | None = None, limit: int | None = None) -> ApiResult:
        params: dict[str, Any] = {}
        if status is not None:
            params["status"] = status
        if limit is not None:
            params["limit"] = limit
        return self._send("GET", "/v1/internal/agent/runs", params=params or None)

    def patch_run(
        self,
        run_id: str,
        body: Mapping[str, Any],
        *,
        date: Any,
        attempt: str | None = None,
    ) -> ApiResult:
        slot = (attempt or _run_patch_slot(body)).strip()
        if not slot:
            raise ValueError("patch_run attempt must be non-empty")
        key = self._write_key(date=date, launch_public_id="run", prompt_tag=f"{run_id}-{slot}")
        return self._send(
            "PATCH",
            f"/v1/internal/agent/runs/{run_id}",
            json=body,
            write=True,
            idem_key=key,
        )

    def create_invocation(
        self,
        body: Mapping[str, Any],
        *,
        date: Any,
        prompt_tag: str,
        launch_public_id: str,
    ) -> ApiResult:
        key = self._write_key(date=date, launch_public_id=launch_public_id, prompt_tag=prompt_tag)
        return self._send(
            "POST",
            "/v1/internal/agent/invocations",
            json=body,
            write=True,
            idem_key=key,
        )

    def prune_usage(self, *, date: Any) -> ApiResult:
        key = self._write_key(date=date, launch_public_id="maintenance", prompt_tag="prune-usage")
        return self._send(
            "POST",
            "/v1/internal/maintenance/prune-usage",
            write=True,
            idem_key=key,
        )