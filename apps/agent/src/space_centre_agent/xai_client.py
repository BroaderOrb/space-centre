"""OpenAI-compatible xAI chat client. Never logs the API key."""

from __future__ import annotations

import json
import logging
import os
import random
import re
import time
from dataclasses import dataclass
from typing import Any, Mapping

import httpx
from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from space_centre_agent.prompts import Prompt
from space_centre_agent.sources import prepare_payload

DEFAULT_BASE_URL = "https://api.x.ai/v1"
DEFAULT_MODEL = "grok-4.6"
CONNECT_TIMEOUT_S = 60.0
READ_TIMEOUT_S = 180.0
MAX_ATTEMPTS = 4
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)
_BEARER_RE = re.compile(r"(Bearer)\s+\S+", re.IGNORECASE)

logger = logging.getLogger("space_centre_agent.xai")


class MissingApiKeyError(RuntimeError):
    """Process is not --offline and XAI_API_KEY is unset."""


class OfflineError(RuntimeError):
    """An xAI call was attempted while offline."""


class XaiHttpError(RuntimeError):
    """Exhausted retries against the xAI HTTP API."""


class _RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact_secrets(record.getMessage())
        record.args = ()
        return True


logger.addFilter(_RedactingFilter())


def redact_secrets(text: str) -> str:
    text = _BEARER_RE.sub(r"\1 [REDACTED]", text)
    text = re.sub(r"(Token)\s+\S+", r"\1 [REDACTED]", text)
    text = re.sub(r"(XAI_API_KEY[=:\s]+)\S+", r"\1[REDACTED]", text, flags=re.IGNORECASE)
    text = re.sub(r"(SC_SERVICE_TOKEN[=:\s]+)\S+", r"\1[REDACTED]", text, flags=re.IGNORECASE)
    text = re.sub(r"(LL2_API_KEY[=:\s]+)\S+", r"\1[REDACTED]", text, flags=re.IGNORECASE)
    return re.sub(r"sc_(?:live|test)_[A-Za-z0-9_-]+", "[REDACTED]", text)


class _BearerAuth(httpx.Auth):
    def __init__(self, token: str) -> None:
        self._token = token

    def auth_flow(self, request: httpx.Request):
        request.headers["Authorization"] = f"Bearer {self._token}"
        yield request

    def __repr__(self) -> str:
        return "BearerAuth([REDACTED])"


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


def _extract_json_text(content: str) -> Any:
    text = content.strip()
    if text.startswith("```"):
        text = _FENCE_RE.sub("", text).strip()
    return json.loads(text)


def _usage(body: Mapping[str, Any]) -> tuple[int, int]:
    usage = body.get("usage") or {}
    return int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)


def _message_content(body: Mapping[str, Any]) -> str:
    choices = body.get("choices") or []
    if not choices:
        return ""
    message = choices[0].get("message") or {}
    return message.get("content") or ""


@dataclass(frozen=True)
class ChatResult:
    model: str
    content: str
    tokens_in: int
    tokens_out: int
    raw: dict[str, Any]


@dataclass(frozen=True)
class InvokeResult:
    tag: str
    prompt_hash: str
    model: str
    parsed: dict[str, Any] | None
    tokens_in: int
    tokens_out: int
    ok: bool
    error: str | None = None
    raw_content: str = ""


class XaiClient:
    def __init__(
        self,
        api_key: str | None = None,
        *,
        model: str | None = None,
        base_url: str | None = None,
        offline: bool = False,
        transport: httpx.BaseTransport | None = None,
        sleeper: Any = time.sleep,
    ) -> None:
        key = api_key if api_key is not None else os.environ.get("XAI_API_KEY", "")
        key = (key or "").strip()
        if not offline and not key:
            raise MissingApiKeyError("XAI_API_KEY is required unless --offline")
        self._api_key = key
        self._offline = offline
        self.model = model or os.environ.get("XAI_MODEL") or DEFAULT_MODEL
        self.base_url = (base_url or os.environ.get("XAI_BASE_URL") or DEFAULT_BASE_URL).rstrip(
            "/"
        )
        self._sleep = sleeper
        auth = _BearerAuth(self._api_key) if self._api_key else None
        self._http = httpx.Client(
            base_url=self.base_url,
            timeout=_timeout(),
            auth=auth,
            headers={"Content-Type": "application/json"},
            transport=transport,
            follow_redirects=False,
        )

    @classmethod
    def from_env(cls, *, offline: bool = False, **kwargs: Any) -> XaiClient:
        return cls(offline=offline, **kwargs)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> XaiClient:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __repr__(self) -> str:
        return f"XaiClient(model={self.model!r}, base_url={self.base_url!r}, offline={self._offline})"

    def _log_request(self, request: httpx.Request) -> None:
        # Headers are redacted if a handler ever includes them.
        authorization = request.headers.get("authorization", "")
        safe_auth = redact_secrets(authorization) if authorization else ""
        logger.debug(
            "xai %s %s authorization=%s",
            request.method,
            request.url.copy_with(params=request.url.params),
            safe_auth or "-",
        )

    def _post_chat(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self._offline:
            raise OfflineError("xAI calls are disabled in --offline mode")
        last_error: Exception | None = None
        for attempt in range(MAX_ATTEMPTS):
            try:
                request = self._http.build_request("POST", "/chat/completions", json=payload)
                response = self._http.send(request)
                self._log_request(request)
            except httpx.TransportError as exc:
                last_error = exc
                if attempt == MAX_ATTEMPTS - 1:
                    break
                self._sleep(_backoff_s(attempt))
                continue
            if response.status_code in {429, 500, 502, 503, 504}:
                last_error = XaiHttpError(
                    f"xAI HTTP {response.status_code} after {attempt + 1} attempt(s)"
                )
                if attempt == MAX_ATTEMPTS - 1:
                    break
                self._sleep(_retry_after_s(response, attempt))
                continue
            if response.status_code >= 400:
                raise XaiHttpError(f"xAI HTTP {response.status_code}: {response.reason_phrase}")
            return response.json()
        raise XaiHttpError(str(last_error) if last_error else "xAI request failed")

    def chat(self, messages: list[dict[str, str]], *, json_object: bool = False) -> ChatResult:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            # Docs default search to on; v1 must not enable live knowledge.
            "search_parameters": {"mode": "off"},
        }
        if json_object:
            payload["response_format"] = {"type": "json_object"}
        body = self._post_chat(payload)
        model = str(body.get("model") or self.model)
        tokens_in, tokens_out = _usage(body)
        return ChatResult(
            model=model,
            content=_message_content(body),
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            raw=body if isinstance(body, dict) else {},
        )

    def invoke(self, prompt: Prompt, payload: Mapping[str, Any]) -> InvokeResult:
        prepared = prepare_payload(dict(payload))
        user_content = json.dumps(prepared, ensure_ascii=False, separators=(",", ":"))
        messages = [
            {"role": "system", "content": prompt.system},
            {"role": "user", "content": user_content},
        ]
        first = self.chat(messages, json_object=True)
        tokens_in = first.tokens_in
        tokens_out = first.tokens_out
        model = first.model
        parsed, error = self._parse_and_validate(first.content, prompt.output_schema)
        if parsed is not None:
            return InvokeResult(
                tag=prompt.tag,
                prompt_hash=prompt.prompt_hash,
                model=model,
                parsed=parsed,
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                ok=True,
                raw_content=first.content,
            )

        repair_messages = [
            *messages,
            {"role": "assistant", "content": first.content or ""},
            {
                "role": "user",
                "content": (
                    "Your previous reply was not valid JSON matching the output schema. "
                    f"Error: {error}. Return only a JSON object. No markdown."
                ),
            },
        ]
        second = self.chat(repair_messages, json_object=True)
        tokens_in += second.tokens_in
        tokens_out += second.tokens_out
        model = second.model or model
        parsed, error = self._parse_and_validate(second.content, prompt.output_schema)
        return InvokeResult(
            tag=prompt.tag,
            prompt_hash=prompt.prompt_hash,
            model=model,
            parsed=parsed,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            ok=parsed is not None,
            error=None if parsed is not None else error,
            raw_content=second.content,
        )

    @staticmethod
    def _parse_and_validate(
        content: str, schema: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, str | None]:
        try:
            data = _extract_json_text(content)
        except json.JSONDecodeError as exc:
            return None, f"invalid JSON: {exc}"
        if not isinstance(data, dict):
            return None, "model output is not a JSON object"
        try:
            Draft202012Validator(schema).validate(data)
        except ValidationError as exc:
            return None, f"schema validation failed: {exc.message}"
        return data, None
