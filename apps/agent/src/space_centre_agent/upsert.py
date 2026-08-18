"""Idempotent launch upserts. Same Idempotency-Key is a server no-op."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime
from typing import TYPE_CHECKING, Any, Mapping

if TYPE_CHECKING:
    from space_centre_agent.api_client import ApiResult, InternalApiClient


def normalize_date(value: date | datetime | str) -> str:
    """UTC calendar day as YYYY-MM-DD (the date slot in Idempotency-Key)."""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = value.strip()
    if len(text) < 10:
        raise ValueError(f"date must be YYYY-MM-DD, got {value!r}")
    # Allow a timestamptz; only the calendar day is part of the key.
    return text[:10]


def idempotency_key(
    day: date | datetime | str,
    launch_public_id: str,
    prompt_tag: str,
) -> str:
    """agent-{date}-{launch_public_id}-{prompt_tag}"""
    public_id = launch_public_id.strip()
    tag = prompt_tag.strip()
    if not public_id:
        raise ValueError("launch_public_id is required")
    if not tag:
        raise ValueError("prompt_tag is required")
    return f"agent-{normalize_date(day)}-{public_id}-{tag}"


def upsert_loop(
    client: InternalApiClient,
    drafts: Iterable[Mapping[str, Any]],
    *,
    date: date | datetime | str,
    prompt_tag: str,
) -> list[ApiResult]:
    """POST each draft through the internal API. Re-running the same day is safe."""
    results: list[ApiResult] = []
    for draft in drafts:
        results.append(client.upsert_launch(draft, date=date, prompt_tag=prompt_tag))
    return results
