"""Reconcile JSR drafts against existing external_ids via JSON snapshot or GET.

Never pages the catalog. Never opens Postgres.
JSR wins historical terminal states; LL2 wins future NET.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from datetime import datetime, timezone
from typing import Any, Protocol

from space_centre_contracts import ExternalIdDraft, LaunchDraft, LaunchStatus, SourceDraft

Requester = Callable[[str, dict[str, str], float], tuple[int, Mapping[str, str], bytes]]

TERMINAL_STATUSES: frozenset[LaunchStatus] = frozenset(
    {"success", "partial_failure", "failure", "prelaunch_failure"}
)
# tbd is not automatically future — leftover slate rows keep tbd after NET has passed.
SLATE_STATUSES: frozenset[LaunchStatus] = frozenset({"scheduled", "go", "hold"})
COMPARE_FIELDS = ("status", "net", "name", "class", "public_id")
REQUEST_TIMEOUT_S = 60.0
USER_AGENT = "space-centre-researcher/0.0.0"


class AmbiguousMatchError(ValueError):
    """Incoming draft matched two different existing launches."""


def _iso_z(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_net(raw: object) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def is_future(draft: Mapping[str, Any], now: datetime) -> bool:
    status = draft.get("status")
    if status in TERMINAL_STATUSES:
        return False
    if status in SLATE_STATUSES:
        return True
    net = _parse_net(draft.get("net"))
    return net is not None and net > now


def _external_ids(draft: Mapping[str, Any]) -> list[ExternalIdDraft]:
    raw = draft.get("external_ids") or draft.get("externalIds") or []
    if not isinstance(raw, list):
        return []
    out: list[ExternalIdDraft] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        system = item.get("system")
        value = item.get("value")
        if isinstance(system, str) and isinstance(value, str) and system and value:
            out.append({"system": system, "value": value})  # type: ignore[typeddict-item]
    return out


def _public_id(draft: Mapping[str, Any]) -> str | None:
    raw = draft.get("public_id") or draft.get("publicId")
    return raw if isinstance(raw, str) and raw else None


def _cospar_series(draft: Mapping[str, Any]) -> str | None:
    raw = draft.get("cospar_series") or draft.get("cosparSeries")
    return raw if isinstance(raw, str) and raw else None


def match_keys(draft: Mapping[str, Any]) -> list[ExternalIdDraft]:
    keys: list[ExternalIdDraft] = []
    seen: set[tuple[str, str]] = set()

    def add(system: str, value: str) -> None:
        pair = (system, value)
        if pair in seen:
            return
        seen.add(pair)
        keys.append({"system": system, "value": value})  # type: ignore[typeddict-item]

    for ext in _external_ids(draft):
        if ext["system"] in {"jsr", "ll2", "cospar_object"}:
            add(ext["system"], ext["value"])
    cospar = _cospar_series(draft)
    if cospar:
        add("cospar", cospar)
    public_id = _public_id(draft)
    if public_id and public_id[0:4].isdigit() and "-" in public_id:
        add("cospar", public_id)
    return keys


def _as_draft(row: Mapping[str, Any]) -> LaunchDraft:
    public_id = _public_id(row)
    if not public_id:
        raise ValueError("existing launch is missing public_id")
    draft: dict[str, Any] = dict(row)
    draft["public_id"] = public_id
    if "external_ids" not in draft:
        draft["external_ids"] = _external_ids(row)
    if "cospar_series" not in draft and "cosparSeries" in row:
        draft["cospar_series"] = row.get("cosparSeries")
    if "net_precision" not in draft and "netPrecision" in row:
        draft["net_precision"] = row.get("netPrecision")
    if "payload_groups" not in draft and "payloadGroups" in row:
        draft["payload_groups"] = row.get("payloadGroups")
    return draft  # type: ignore[return-value]


def load_snapshot(payload: object) -> list[LaunchDraft]:
    if isinstance(payload, dict):
        items = payload.get("items")
        if isinstance(items, list):
            rows = items
        else:
            rows = [payload]
    elif isinstance(payload, list):
        rows = payload
    else:
        raise ValueError("snapshot must be an envelope, list, or launch object")
    drafts: list[LaunchDraft] = []
    for row in rows:
        if isinstance(row, dict):
            drafts.append(_as_draft(row))
    return drafts


class Catalog(Protocol):
    def lookup(self, draft: LaunchDraft) -> LaunchDraft | None: ...


class SnapshotCatalog:
    def __init__(self, drafts: list[LaunchDraft]) -> None:
        self._by_ext: dict[tuple[str, str], list[LaunchDraft]] = {}
        for draft in drafts:
            for key in match_keys(draft):
                self._by_ext.setdefault((key["system"], key["value"]), []).append(draft)

    def lookup(self, draft: LaunchDraft) -> LaunchDraft | None:
        hits: list[LaunchDraft] = []
        seen: set[str] = set()
        for key in match_keys(draft):
            for hit in self._by_ext.get((key["system"], key["value"]), []):
                public_id = hit["public_id"]
                if public_id in seen:
                    continue
                seen.add(public_id)
                hits.append(hit)
        if len(hits) > 1:
            ids = ", ".join(hit["public_id"] for hit in hits)
            raise AmbiguousMatchError(f"ambiguous external-id match: {ids}")
        return hits[0] if hits else None


class ApiCatalog:
    """Lookup via GET ?externalSystem=&externalValue= or GET /v1/launches/{public_id}.

    The `cospar` match key is public_id-only on this path. A row whose URL key
    is `sc-…` with `cospar_series` set is visible to SnapshotCatalog, not to
    GET /v1/launches/{cospar}, until the API can look up `cospar_series`.
    """

    def __init__(
        self,
        base_url: str,
        *,
        requester: Requester | None = None,
        timeout: float = REQUEST_TIMEOUT_S,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._requester = requester or _default_requester
        self.timeout = timeout

    def lookup(self, draft: LaunchDraft) -> LaunchDraft | None:
        hits: list[LaunchDraft] = []
        seen: set[str] = set()
        for key in match_keys(draft):
            found = self._get_by_key(key["system"], key["value"])
            if found is None:
                continue
            public_id = found["public_id"]
            if public_id in seen:
                continue
            seen.add(public_id)
            hits.append(found)
        if len(hits) > 1:
            ids = ", ".join(hit["public_id"] for hit in hits)
            raise AmbiguousMatchError(f"ambiguous external-id match: {ids}")
        return hits[0] if hits else None

    def _get_by_key(self, system: str, value: str) -> LaunchDraft | None:
        if system == "cospar":
            url = f"{self.base_url}/v1/launches/{urllib.parse.quote(value, safe='')}"
        else:
            query = urllib.parse.urlencode(
                {"externalSystem": system, "externalValue": value}
            )
            url = f"{self.base_url}/v1/launches?{query}"
        status, _headers, body = self._requester(
            url,
            {"Accept": "application/json", "User-Agent": USER_AGENT},
            self.timeout,
        )
        if status == 404:
            return None
        if status >= 400:
            snippet = body[:200].decode("utf-8", errors="replace")
            raise RuntimeError(f"API HTTP {status} for {url}: {snippet}")
        try:
            parsed = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RuntimeError(f"API returned non-JSON for {url}") from exc
        if not isinstance(parsed, dict):
            raise RuntimeError(f"API returned a non-object for {url}")
        if "items" in parsed and isinstance(parsed["items"], list):
            items = parsed["items"]
            if not items:
                return None
            if len(items) != 1 or not isinstance(items[0], dict):
                raise RuntimeError(
                    f"API returned {len(items)} launches for {url}; "
                    "expected a single card or 404"
                )
            parsed = items[0]
        draft = _as_draft(parsed)
        if not _card_matches_key(draft, system, value):
            return None
        return draft


def _default_requester(
    url: str, headers: dict[str, str], timeout: float
) -> tuple[int, Mapping[str, str], bytes]:
    request = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw_headers = {k.lower(): v for k, v in response.headers.items()}
            return int(response.status), raw_headers, response.read()
    except urllib.error.HTTPError as exc:
        raw_headers = {k.lower(): v for k, v in (exc.headers or {}).items()}
        body = exc.read() if exc.fp is not None else b""
        return int(exc.code), raw_headers, body


def _card_matches_key(draft: LaunchDraft, system: str, value: str) -> bool:
    if system == "cospar":
        return _public_id(draft) == value or _cospar_series(draft) == value
    return any(ext["system"] == system and ext["value"] == value for ext in _external_ids(draft))


def _winner_for(field: str, existing: LaunchDraft, incoming: LaunchDraft, now: datetime) -> str:
    existing_future = is_future(existing, now)
    incoming_terminal = incoming.get("status") in TERMINAL_STATUSES
    if field == "net":
        if incoming_terminal:
            return "jsr"
        if existing_future or is_future(incoming, now):
            return "ll2"
        return "jsr"
    if field == "status":
        if incoming_terminal:
            return "jsr"
        if existing_future or is_future(incoming, now):
            return "ll2"
        return "jsr"
    if field == "public_id":
        return "existing"
    if field == "class" and incoming_terminal:
        return "jsr"
    return "existing"


def _union_external_ids(existing: LaunchDraft, incoming: LaunchDraft) -> list[ExternalIdDraft]:
    merged: list[ExternalIdDraft] = []
    seen: set[tuple[str, str]] = set()
    for item in (*_external_ids(existing), *_external_ids(incoming)):
        pair = (item["system"], item["value"])
        if pair in seen:
            continue
        seen.add(pair)
        merged.append(item)
    return merged


def _union_sources(existing: LaunchDraft, incoming: LaunchDraft) -> list[SourceDraft]:
    merged: list[SourceDraft] = []
    seen: set[str] = set()
    for item in (*(existing.get("sources") or []), *(incoming.get("sources") or [])):
        if not isinstance(item, dict):
            continue
        url = item.get("url")
        if not isinstance(url, str) or url in seen:
            continue
        seen.add(url)
        merged.append(item)  # type: ignore[arg-type]
    return merged


def merge_drafts(
    existing: LaunchDraft, incoming: LaunchDraft, *, now: datetime
) -> tuple[LaunchDraft, list[dict[str, Any]]]:
    disagreements: list[dict[str, Any]] = []
    merged: dict[str, Any] = dict(existing)
    for field in COMPARE_FIELDS:
        old = existing.get(field)
        new = incoming.get(field)
        if old is None or new is None or old == new:
            continue
        winner = _winner_for(field, existing, incoming, now)
        disagreements.append(
            {"field": field, "existing": old, "incoming": new, "winner": winner}
        )
        if winner == "jsr":
            merged[field] = new
            if field == "net" and incoming.get("net_precision"):
                merged["net_precision"] = incoming["net_precision"]
        elif winner == "ll2" and field == "net":
            merged["net"] = old
            if existing.get("net_precision"):
                merged["net_precision"] = existing["net_precision"]

    if not merged.get("cospar_series") and incoming.get("cospar_series"):
        merged["cospar_series"] = incoming["cospar_series"]
    for optional in ("vehicle_family_id", "vehicle_config_slug"):
        if not merged.get(optional) and incoming.get(optional):
            merged[optional] = incoming[optional]
    if not merged.get("payload_groups") and incoming.get("payload_groups"):
        merged["payload_groups"] = incoming["payload_groups"]

    merged["external_ids"] = _union_external_ids(existing, incoming)
    sources = _union_sources(existing, incoming)
    if sources:
        merged["sources"] = sources
    merged["public_id"] = existing["public_id"]
    return merged, disagreements  # type: ignore[return-value]


def reconcile(
    incoming: list[LaunchDraft],
    catalog: Catalog,
    *,
    now: datetime | None = None,
) -> tuple[list[LaunchDraft], list[dict[str, Any]]]:
    stamp = now or datetime.now(timezone.utc)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    merged_out: list[LaunchDraft] = []
    conflicts: list[dict[str, Any]] = []
    for draft in incoming:
        keys = match_keys(draft)
        try:
            existing = catalog.lookup(draft)
        except AmbiguousMatchError as exc:
            conflicts.append(
                {
                    "kind": "ambiguous_match",
                    "match_by": keys,
                    "incoming_public_id": draft.get("public_id"),
                    "detail": str(exc),
                }
            )
            merged_out.append(draft)
            continue
        if existing is None:
            merged_out.append(draft)
            continue
        merged, disagreements = merge_drafts(existing, draft, now=stamp)
        merged_out.append(merged)
        if disagreements:
            conflicts.append(
                {
                    "kind": "field_disagreement",
                    "match_by": keys,
                    "existing_public_id": existing.get("public_id"),
                    "incoming_public_id": draft.get("public_id"),
                    "fields": disagreements,
                }
            )
    return merged_out, conflicts


def conflict_report(
    conflicts: list[dict[str, Any]], *, generated_at: str | None = None
) -> dict[str, Any]:
    return {
        "generated_at": generated_at or _iso_z(datetime.now(timezone.utc)),
        "count": len(conflicts),
        "items": conflicts,
    }


def catalog_from_existing(
    *,
    snapshot: object | None = None,
    api_base: str | None = None,
    requester: Requester | None = None,
) -> Catalog:
    if snapshot is not None:
        return SnapshotCatalog(load_snapshot(snapshot))
    base = (api_base if api_base is not None else os.environ.get("SC_API_BASE") or "").strip()
    if not base:
        raise ValueError("reconcile needs --existing JSON or --api / SC_API_BASE")
    return ApiCatalog(base, requester=requester)
