from __future__ import annotations

from datetime import UTC, datetime

import pytest

from space_centre_agent.upsert import idempotency_key, normalize_date


def test_idempotency_key_is_agent_date_public_id_tag() -> None:
    assert (
        idempotency_key("2026-08-18", "1957-001", "summarize_launch@v1")
        == "agent-2026-08-18-1957-001-summarize_launch@v1"
    )
    assert (
        idempotency_key("2026-08-18", "sc-20160901-amos-6", "skel")
        == "agent-2026-08-18-sc-20160901-amos-6-skel"
    )


def test_normalize_date_accepts_timestamptz() -> None:
    assert normalize_date("2026-08-18T06:12:00Z") == "2026-08-18"
    assert normalize_date(datetime(2026, 8, 18, 23, 59, tzinfo=UTC)) == "2026-08-18"


def test_idempotency_key_rejects_empty_parts() -> None:
    with pytest.raises(ValueError, match="launch_public_id"):
        idempotency_key("2026-08-18", "  ", "skel")
    with pytest.raises(ValueError, match="prompt_tag"):
        idempotency_key("2026-08-18", "1957-001", "")
    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        normalize_date("18")
