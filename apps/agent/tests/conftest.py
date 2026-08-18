from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _no_live_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    monkeypatch.delenv("XAI_BASE_URL", raising=False)
    monkeypatch.delenv("XAI_MODEL", raising=False)
    monkeypatch.delenv("SC_SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("SC_API_BASE", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
