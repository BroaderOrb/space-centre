from __future__ import annotations

import json

import pytest

from space_centre_agent.cli import main


def test_refuses_to_start_without_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    assert main([]) == 1
    err = capsys.readouterr().err
    assert "XAI_API_KEY" in err
    assert "--offline" in err


def test_refuses_to_start_without_service_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    monkeypatch.delenv("SC_SERVICE_TOKEN", raising=False)
    assert main([]) == 1
    err = capsys.readouterr().err
    assert "SC_SERVICE_TOKEN" in err
    assert "--dry-run" in err


def test_offline_starts_without_key(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--offline"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True
    assert payload["offline"] is True
    assert payload["dry_run"] is False
    assert payload["tag"] == "summarize_launch@v1"
    assert payload["model"] == "grok-4.6"
    assert payload["api_base"] == "http://127.0.0.1:8080"
    assert len(payload["prompt_hash"]) == 64


def test_dry_run_starts_without_service_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    assert main(["--dry-run"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["dry_run"] is True
    assert payload["offline"] is False
    assert payload["api_base"] == "http://127.0.0.1:8080"


def test_live_start_does_not_echo_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    secret = "xai-live-looking-key-value"
    token = "sc_test_ab12cd34ef56gh78ij90kl"
    monkeypatch.setenv("XAI_API_KEY", secret)
    monkeypatch.setenv("SC_SERVICE_TOKEN", token)
    assert main([]) == 0
    captured = capsys.readouterr()
    assert secret not in captured.out
    assert secret not in captured.err
    assert token not in captured.out
    assert token not in captured.err
    payload = json.loads(captured.out)
    assert payload["offline"] is False
    assert payload["dry_run"] is False
    assert payload["tag"] == "summarize_launch@v1"


def test_help_mentions_offline_and_dry_run(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0
    out = capsys.readouterr().out
    assert "--offline" in out
    assert "--dry-run" in out
