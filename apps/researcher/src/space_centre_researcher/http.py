"""Minimal JSON HTTP client. Never logs Authorization. No database DSN."""

from __future__ import annotations

import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

USER_AGENT = "space-centre-researcher-promote/0.0.0"
CONNECT_READ_TIMEOUT_S = 60
RETRYABLE_STATUS = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 4


class ApiError(Exception):
    def __init__(self, status: int, body: Any, url: str) -> None:
        self.status = status
        self.body = body
        self.url = url
        super().__init__(_format_api_error(status, body, url))


def _format_api_error(status: int, body: Any, url: str) -> str:
    err = None
    if isinstance(body, dict):
        err = body.get("error")
    if status == 409 and err == "agent_live":
        return (
            "409 agent_live: :batch rejected because AGENT_WRITES_ENABLED=true. "
            "Pause the Agent Machine and flip the flag before re-promote."
        )
    detail = err if err is not None else body
    return f"HTTP {status} {url}: {detail}"


def _parse_body(raw: bytes) -> Any:
    if not raw:
        return {}
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {"error": raw.decode("utf-8", errors="replace")}


def _sleep_before_retry(attempt: int, retry_after: str | None) -> None:
    if retry_after:
        try:
            time.sleep(min(float(retry_after), 60.0))
            return
        except ValueError:
            pass
    # jittered backoff; 429/5xx only
    time.sleep(min((2**attempt) + random.random(), 30.0))


class ApiClient:
    def __init__(self, base_url: str, token: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token

    def request(
        self,
        method: str,
        path: str,
        *,
        query: dict[str, str] | None = None,
        json_body: Any = None,
        idempotency_key: str | None = None,
        auth: bool = False,
    ) -> tuple[int, Any]:
        url = f"{self.base_url}{path}"
        if query:
            url = f"{url}?{urllib.parse.urlencode(query)}"
        headers = {
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }
        data: bytes | None = None
        if json_body is not None:
            data = json.dumps(json_body, separators=(",", ":")).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if auth:
            if not self.token:
                raise ApiError(401, {"error": "missing_sc_admin_token"}, url)
            headers["Authorization"] = f"Bearer {self.token}"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key

        last_error: Exception | None = None
        for attempt in range(MAX_ATTEMPTS):
            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=CONNECT_READ_TIMEOUT_S) as resp:
                    return resp.status, _parse_body(resp.read())
            except urllib.error.HTTPError as exc:
                body = _parse_body(exc.read())
                if exc.code in RETRYABLE_STATUS and attempt + 1 < MAX_ATTEMPTS:
                    last_error = ApiError(exc.code, body, url)
                    _sleep_before_retry(attempt, exc.headers.get("Retry-After"))
                    continue
                raise ApiError(exc.code, body, url) from None
            except urllib.error.URLError as exc:
                last_error = ConnectionError(f"unreachable {url}: {exc.reason}")
                if attempt + 1 < MAX_ATTEMPTS:
                    _sleep_before_retry(attempt, None)
                    continue
                raise last_error from None
        assert last_error is not None
        raise last_error

    def get_json(self, path: str, query: dict[str, str] | None = None) -> Any:
        _, body = self.request("GET", path, query=query)
        return body

    def post_json(
        self,
        path: str,
        json_body: Any,
        *,
        idempotency_key: str | None = None,
    ) -> Any:
        _, body = self.request(
            "POST",
            path,
            json_body=json_body,
            idempotency_key=idempotency_key,
            auth=True,
        )
        return body
