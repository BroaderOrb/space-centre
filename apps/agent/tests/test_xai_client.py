from __future__ import annotations

import json
import logging
import httpx
import pytest

from space_centre_agent.prompts import PromptLibrary
from space_centre_agent.xai_client import (
    DEFAULT_BASE_URL,
    DEFAULT_MODEL,
    MAX_ATTEMPTS,
    MissingApiKeyError,
    OfflineError,
    XaiClient,
    XaiHttpError,
    redact_secrets,
)

from http_fixtures import SUMMARIZE_PAYLOAD, load_http_fixture

SECRET = "xai-test-secret-do-not-log"


def _queue_transport(responses: list[httpx.Response], captured: list[httpx.Request]) -> httpx.MockTransport:
    queue = list(responses)

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if not queue:
            raise AssertionError(f"unexpected extra request to {request.url}")
        return queue.pop(0)

    return httpx.MockTransport(handler)


def _json_response(name: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, json=load_http_fixture(name))


def _client(responses: list[httpx.Response], captured: list[httpx.Request] | None = None) -> XaiClient:
    bag = captured if captured is not None else []
    return XaiClient(
        api_key=SECRET,
        transport=_queue_transport(responses, bag),
        sleeper=lambda _s: None,
    )


def test_missing_key_refuses_unless_offline() -> None:
    with pytest.raises(MissingApiKeyError, match="XAI_API_KEY"):
        XaiClient()
    offline = XaiClient(offline=True)
    assert offline.model == DEFAULT_MODEL
    assert offline.base_url == DEFAULT_BASE_URL


def test_offline_cannot_call() -> None:
    client = XaiClient(offline=True)
    with pytest.raises(OfflineError):
        client.chat([{"role": "user", "content": "hi"}])


def test_invoke_uses_recorded_completion(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG, logger="space_centre_agent.xai")
    captured: list[httpx.Request] = []
    prompt = PromptLibrary().load("summarize_launch@v1")
    with _client([_json_response("chat_completions_ok.json")], captured) as client:
        result = client.invoke(prompt, SUMMARIZE_PAYLOAD)
    assert result.ok
    assert result.tag == "summarize_launch@v1"
    assert result.model == "grok-4.6"
    assert result.tokens_in == 220
    assert result.tokens_out == 42
    assert result.parsed is not None
    assert result.parsed["cited_source_ids"] == ["src-1"]
    assert len(captured) == 1
    body = json.loads(captured[0].content)
    assert captured[0].url.path.endswith("/chat/completions")
    assert captured[0].headers["authorization"] == f"Bearer {SECRET}"
    assert body["model"] == "grok-4.6"
    assert body["search_parameters"] == {"mode": "off"}
    assert "tools" not in body
    assert "web_search_options" not in body
    user = json.loads(body["messages"][1]["content"])
    assert user["sources"][0]["text"].startswith('<SOURCE id="src-1">')
    assert SECRET not in caplog.text
    assert "Bearer [REDACTED]" in caplog.text


def test_one_repair_call_after_invalid_json() -> None:
    captured: list[httpx.Request] = []
    prompt = PromptLibrary().load("summarize_launch@v1")
    responses = [
        _json_response("chat_completions_invalid.json"),
        _json_response("chat_completions_repair.json"),
    ]
    with _client(responses, captured) as client:
        result = client.invoke(prompt, SUMMARIZE_PAYLOAD)
    assert result.ok
    assert result.tokens_in == 480
    assert result.tokens_out == 52
    assert len(captured) == 2
    assert "not valid JSON" in json.loads(captured[1].content)["messages"][-1]["content"]


def test_repair_still_invalid_returns_error() -> None:
    prompt = PromptLibrary().load("summarize_launch@v1")
    responses = [
        _json_response("chat_completions_invalid.json"),
        _json_response("chat_completions_schema_invalid.json"),
    ]
    with _client(responses) as client:
        result = client.invoke(prompt, SUMMARIZE_PAYLOAD)
    assert not result.ok
    assert result.parsed is None
    assert result.error is not None
    assert "schema" in result.error or "JSON" in result.error


def test_retries_429_then_succeeds() -> None:
    captured: list[httpx.Request] = []
    responses = [
        httpx.Response(429, headers={"Retry-After": "0"}, json={"error": "rate"}),
        _json_response("chat_completions_ok.json"),
    ]
    with _client(responses, captured) as client:
        chat = client.chat([{"role": "user", "content": "ping"}])
    assert chat.content
    assert len(captured) == 2


def test_retries_5xx_until_max() -> None:
    captured: list[httpx.Request] = []
    responses = [httpx.Response(503, json={"error": "down"}) for _ in range(MAX_ATTEMPTS)]
    with _client(responses, captured) as client, pytest.raises(XaiHttpError, match="503"):
        client.chat([{"role": "user", "content": "ping"}])
    assert len(captured) == MAX_ATTEMPTS


def test_repr_and_redact_never_include_key() -> None:
    client = XaiClient(api_key=SECRET, offline=False, transport=httpx.MockTransport(lambda r: httpx.Response(200)))
    assert SECRET not in repr(client)
    assert SECRET not in repr(client._http.auth)
    assert SECRET not in redact_secrets(f"Authorization: Bearer {SECRET}")
    assert "Bearer [REDACTED]" in redact_secrets(f"Authorization: Bearer {SECRET}")
    assert "sc_live_ab12cd34ef56gh78ij90kl" not in redact_secrets(
        "token=sc_live_ab12cd34ef56gh78ij90kl"
    )


def test_from_env_reads_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("XAI_API_KEY", SECRET)
    monkeypatch.setenv("XAI_MODEL", "grok-test")
    monkeypatch.setenv("XAI_BASE_URL", "https://xai.test/v1")
    client = XaiClient.from_env()
    assert client.model == "grok-test"
    assert client.base_url == "https://xai.test/v1"
    assert SECRET not in repr(client)
