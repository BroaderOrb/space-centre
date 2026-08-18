"""Adapter contract: structured fetch only. No HTML. No Postgres."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Protocol, TypedDict

from space_centre_contracts import LaunchDraft


class RawRecord(TypedDict):
    source: Literal["ll2", "jsr"]
    retrieved_at: str
    payload: dict[str, Any]


class Adapter(Protocol):
    name: str

    def fetch(
        self, since: datetime | str | None = None, *, limit: int | None = None
    ) -> list[RawRecord]: ...

    def normalize(self, record: RawRecord) -> LaunchDraft: ...
