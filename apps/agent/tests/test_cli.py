from __future__ import annotations

import json
import logging

import pytest

from space_centre_agent.cli import configure_logging, main, writes_enabled
from space_centre_agent.pipeline import RunReport


def _report_json(stdout: str) -> dict:
    for line in reversed(stdout.splitlines()):
        line = line.strip()
        if not line:
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(payload, dict) and "dry_run" in payload:
            return payload
    raise AssertionError(f"no agent report JSON in stdout:\n{stdout}")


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
    monkeypatch.setenv("AGENT_WRITES_ENABLED", "true")
    monkeypatch.delenv("SC_SERVICE_TOKEN", raising=False)
    assert main([]) == 1
    err = capsys.readouterr().err
    assert "SC_SERVICE_TOKEN" in err
    assert "--dry-run" in err


def test_refuses_to_start_without_ll2_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    monkeypatch.setenv("SC_SERVICE_TOKEN", "sc_test_ab12cd34ef56gh78ij90kl")
    monkeypatch.delenv("LL2_API_KEY", raising=False)
    assert main([]) == 1
    err = capsys.readouterr().err
    assert "LL2_API_KEY" in err
    assert "--offline" in err


def test_offline_runs_fixture_pipeline(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--offline", "--limit", "2", "--date", "2026-08-18"]) == 0
    out = capsys.readouterr().out
    assert "dry-run skip" in out
    payload = _report_json(out)
    assert payload["ok"] is True
    assert payload["offline"] is True
    assert payload["dry_run"] is True
    assert payload["limit"] == 2
    assert payload["counts"]["launches_touched"] == 2
    assert payload["counts"]["invocations"] == 0
    assert payload["model"] == "grok-4.6"
    assert payload["api_base"] == "http://127.0.0.1:8080"


def test_dry_run_starts_without_service_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    assert main(["--dry-run", "--offline", "--limit", "1", "--date", "2026-08-18"]) == 0
    payload = _report_json(capsys.readouterr().out)
    assert payload["dry_run"] is True
    assert payload["offline"] is True
    assert payload["api_base"] == "http://127.0.0.1:8080"


def test_live_start_does_not_echo_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    secret = "xai-live-looking-key-value"
    token = "sc_test_ab12cd34ef56gh78ij90kl"
    ll2 = "ll2-live-looking-key-value"
    monkeypatch.setenv("XAI_API_KEY", secret)
    monkeypatch.setenv("SC_SERVICE_TOKEN", token)
    monkeypatch.setenv("LL2_API_KEY", ll2)

    def _fake_run(*_args, **_kwargs):
        return RunReport(
            ok=True,
            run_id="22222222-2222-4222-8222-222222222222",
            previous_cursor="2026-08-17T06:00:00Z",
            cursor="2026-08-18T06:00:00Z",
            limit=50,
        )

    monkeypatch.setattr("space_centre_agent.cli.run_daily", _fake_run)
    assert main(["--date", "2026-08-18"]) == 0
    captured = capsys.readouterr()
    assert secret not in captured.out
    assert secret not in captured.err
    assert token not in captured.out
    assert token not in captured.err
    assert ll2 not in captured.out
    assert ll2 not in captured.err
    payload = _report_json(captured.out)
    assert payload["offline"] is False
    assert payload["ok"] is True


def test_help_mentions_offline_dry_run_and_limit(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0
    out = capsys.readouterr().out
    assert "--offline" in out
    assert "--dry-run" in out
    assert "--limit" in out


def test_backfill_is_refused(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--offline", "--backfill"]) == 2
    assert "backfill" in capsys.readouterr().err


def test_limit_must_be_positive(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["--offline", "--limit", "0"]) == 2
    assert "--limit" in capsys.readouterr().err


@pytest.mark.parametrize("raw", ["false", "0", "off", "no", ""])
def test_writes_enabled_falsey(raw: str) -> None:
    assert writes_enabled(raw) is False


@pytest.mark.parametrize("raw", ["true", "1", "on", "yes"])
def test_writes_enabled_truthy(raw: str) -> None:
    assert writes_enabled(raw) is True


def test_writes_enabled_unset_is_live() -> None:
    assert writes_enabled(None) is True


def test_falsey_writes_flag_is_dry_run_even_with_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    monkeypatch.setenv("SC_SERVICE_TOKEN", "sc_test_ab12cd34ef56gh78ij90kl")
    monkeypatch.setenv("LL2_API_KEY", "ll2-live-looking-key-value")
    monkeypatch.setenv("AGENT_WRITES_ENABLED", "false")
    seen: dict[str, bool] = {}

    def _fake_run(api, *_args, **_kwargs):
        seen["dry_run"] = bool(api._dry_run)
        return RunReport(
            ok=True,
            run_id="33333333-3333-4333-8333-333333333333",
            previous_cursor=None,
            cursor=None,
            limit=50,
            dry_run=True,
        )

    monkeypatch.setattr("space_centre_agent.cli.run_daily", _fake_run)
    assert main(["--date", "2026-08-18"]) == 0
    assert seen["dry_run"] is True
    payload = _report_json(capsys.readouterr().out)
    assert payload["dry_run"] is True


def test_falsey_writes_flag_starts_without_service_token(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("XAI_API_KEY", "xai-live-looking-key-value")
    monkeypatch.setenv("LL2_API_KEY", "ll2-live-looking-key-value")
    monkeypatch.setenv("AGENT_WRITES_ENABLED", "false")
    monkeypatch.delenv("SC_SERVICE_TOKEN", raising=False)

    def _fake_run(api, *_args, **_kwargs):
        assert api._dry_run is True
        return RunReport(
            ok=True,
            run_id="44444444-4444-4444-8444-444444444444",
            previous_cursor=None,
            cursor=None,
            limit=50,
            dry_run=True,
        )

    monkeypatch.setattr("space_centre_agent.cli.run_daily", _fake_run)
    assert main(["--date", "2026-08-18"]) == 0
    payload = _report_json(capsys.readouterr().out)
    assert payload["dry_run"] is True


def test_configure_logging_emits_info_on_stdout(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure_logging()
    logging.getLogger("space_centre_agent.api").info(
        "dry-run skip POST /v1/internal/agent/runs idempotency_key=agent-test"
    )
    out = capsys.readouterr().out
    assert "dry-run skip POST /v1/internal/agent/runs" in out
    assert "httpx" not in out
