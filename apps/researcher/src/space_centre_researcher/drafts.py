"""Load LaunchDraft JSON. Does not talk to Postgres."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Iterable

from space_centre_contracts import LaunchDraft

BATCH_SIZE = 100
REQUIRED_FIELDS = ("public_id", "class", "status", "net", "net_precision", "name")
# Only keys the LaunchDraft contract accepts (additionalProperties: false).
DRAFT_KEYS = frozenset(
    {
        "public_id",
        "cospar_series",
        "class",
        "status",
        "featured",
        "net",
        "net_precision",
        "name",
        "vehicle_config_id",
        "vehicle_family_id",
        "vehicle_config_slug",
        "external_ids",
        "stages",
        "payload_groups",
        "booster_recoveries",
        "sources",
        "summary",
        "visual",
    }
)


class DraftError(ValueError):
    pass


def load_drafts(path: Path) -> list[LaunchDraft]:
    if not path.exists():
        raise DraftError(f"no LaunchDraft JSON at {path}")
    if path.is_file():
        payloads = [_read_json(path)]
        sources = [path]
    else:
        files = sorted(p for p in path.rglob("*.json") if p.is_file())
        if not files:
            raise DraftError(f"no *.json under {path}")
        payloads = [_read_json(f) for f in files]
        sources = files

    drafts: list[LaunchDraft] = []
    for payload, source in zip(payloads, sources, strict=True):
        drafts.extend(_drafts_from_payload(payload, source))
    return sort_and_dedupe(drafts)


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise DraftError(f"invalid JSON in {path}: {exc}") from exc


def _drafts_from_payload(payload: Any, source: Path) -> list[LaunchDraft]:
    if isinstance(payload, list):
        rows = payload
    elif isinstance(payload, dict) and isinstance(payload.get("items"), list):
        rows = payload["items"]
    elif isinstance(payload, dict):
        rows = [payload]
    else:
        raise DraftError(f"{source}: expected a LaunchDraft, list, or {{items: [...]}}")

    drafts: list[LaunchDraft] = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise DraftError(f"{source}[{index}]: not an object")
        drafts.append(normalize_draft(row, label=f"{source}[{index}]"))
    return drafts


def normalize_draft(row: dict[str, Any], *, label: str) -> LaunchDraft:
    missing = [key for key in REQUIRED_FIELDS if not row.get(key)]
    if missing:
        raise DraftError(f"{label}: missing {', '.join(missing)}")
    unknown = sorted(set(row) - DRAFT_KEYS)
    if unknown:
        raise DraftError(f"{label}: unknown fields {', '.join(unknown)}")
    draft: dict[str, Any] = {key: row[key] for key in DRAFT_KEYS if key in row}
    # v1 promote must not flip featured; omit so the server keeps its default.
    if draft.pop("featured", False):
        raise DraftError(f"{label}: featured=true is not allowed on v1 promote")
    return draft  # type: ignore[return-value]


def sort_and_dedupe(drafts: Iterable[LaunchDraft]) -> list[LaunchDraft]:
    by_id: dict[str, LaunchDraft] = {}
    for draft in drafts:
        public_id = draft["public_id"]
        if public_id in by_id:
            raise DraftError(f"duplicate public_id {public_id}")
        by_id[public_id] = draft
    return [by_id[key] for key in sorted(by_id)]


def after_public_id(drafts: list[LaunchDraft], cursor: str | None) -> list[LaunchDraft]:
    if not cursor:
        return list(drafts)
    return [draft for draft in drafts if draft["public_id"] > cursor]


def chunk_drafts(drafts: list[LaunchDraft], size: int = BATCH_SIZE) -> list[list[LaunchDraft]]:
    if size < 1:
        raise DraftError("batch size must be >= 1")
    return [drafts[i : i + size] for i in range(0, len(drafts), size)]
