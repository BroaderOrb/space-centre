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


def test_offline_starts_without_key(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--offline"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True
    assert payload["offline"] is True
    assert payload["tag"] == "summarize_launch@v1"
    assert payload["model"] == "grok-4.6"
    assert len(payload["prompt_hash"]) == 64


def test_live_start_does_not_echo_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    secret = "xai-live-looking-key-value"
    monkeypatch.setenv("XAI_API_KEY", secret)
    assert main([]) == 0
    captured = capsys.readouterr()
    assert secret not in captured.out
    assert secret not in captured.err
    payload = json.loads(captured.out)
    assert payload["offline"] is False
    assert payload["tag"] == "summarize_launch@v1"


def test_help_mentions_offline(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0
    assert "--offline" in capsys.readouterr().out
