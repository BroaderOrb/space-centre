"""Daily incremental discover/update. Safe to re-run. No DATABASE_URL."""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Mapping

from space_centre_agent.api_client import InternalApiClient, InternalApiHttpError
from space_centre_agent.draft import (
    catalog_source_draft,
    ll2_config_slug,
    ll2_family_id,
    ll2_id,
    ll2_name,
    ll2_status,
    public_id_for,
    retrieved_source,
    skeleton_draft,
)
from space_centre_agent.ll2 import Ll2Client, Ll2Delta, lookback_cursor, utc_stamp
from space_centre_agent.prompts import load
from space_centre_agent.xai_client import InvokeResult, XaiClient

logger = logging.getLogger("space_centre_agent.pipeline")

DEFAULT_LIMIT = 50
SYNTHETIC_RUN_ID = "00000000-0000-4000-8000-000000000001"
FAILURE_STATUSES = frozenset({"failure", "partial_failure", "prelaunch_failure"})
TERMINAL_STATUSES = FAILURE_STATUSES | frozenset({"success", "scrubbed", "cancelled"})


def _pick(row: Mapping[str, Any], *names: str, default: Any = None) -> Any:
    for name in names:
        if name in row and row[name] is not None:
            return row[name]
    return default


def _external_ll2(row: Mapping[str, Any]) -> str | None:
    ids = row.get("externalIds") or row.get("external_ids") or []
    for item in ids:
        if isinstance(item, Mapping) and item.get("system") == "ll2" and item.get("value"):
            return str(item["value"])
    return None


def summary_input_hash(
    *,
    status: str,
    sources: list[Mapping[str, Any]],
    prompt_tag: str,
    prompt_hash: str,
) -> str:
    rows = [
        {
            "url": item.get("url") or "",
            "kind": item.get("kind") or "",
            "title": item.get("title") or "",
            "weight": item.get("weight"),
        }
        for item in sources
        if isinstance(item, Mapping)
    ]
    rows.sort(key=lambda item: str(item["url"]))
    payload = {
        "status": status,
        "prompt_tag": prompt_tag,
        "prompt_hash": prompt_hash,
        "sources": rows,
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


@dataclass
class RunReport:
    ok: bool
    run_id: str
    previous_cursor: str | None
    cursor: str | None
    limit: int
    counts: dict[str, int] = field(
        default_factory=lambda: {"launches_touched": 0, "invocations": 0, "errors": 0}
    )
    error: str | None = None
    offline: bool = False
    dry_run: bool = False
    stopped_on_429: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "run_id": self.run_id,
            "previous_cursor": self.previous_cursor,
            "cursor": self.cursor,
            "limit": self.limit,
            "counts": dict(self.counts),
            "error": self.error,
            "offline": self.offline,
            "dry_run": self.dry_run,
            "stopped_on_429": self.stopped_on_429,
        }


@dataclass
class _Candidate:
    ll2_value: str | None
    record: dict[str, Any] | None
    our: dict[str, Any] | None
    last_updated: str | None


def _not_found(exc: Exception) -> bool:
    return isinstance(exc, InternalApiHttpError) and exc.status_code == 404


def _lookup_ll2(api: InternalApiClient, value: str) -> dict[str, Any] | None:
    try:
        result = api.get_launches(external_system="ll2", external_value=value)
    except InternalApiHttpError as exc:
        if _not_found(exc):
            return None
        raise
    return result.body


def _list_updated_since(api: InternalApiClient, since: str) -> list[dict[str, Any]]:
    """Our incremental window. `since` is always a timestamptz (cursor or 24h lookback)."""
    rows: list[dict[str, Any]] = []
    page_cursor: str | None = None
    while True:
        result = api.get_launches(updated_since=since, cursor=page_cursor, limit=200)
        body = result.body
        items = body.get("items")
        if isinstance(items, list):
            rows.extend(item for item in items if isinstance(item, dict))
        elif body.get("id") or body.get("publicId") or body.get("public_id"):
            rows.append(body)
        nxt = body.get("nextCursor")
        if not nxt:
            break
        page_cursor = str(nxt)
    return rows


def _name_net_match(our: Mapping[str, Any], record: Mapping[str, Any]) -> bool:
    our_name = str(our.get("name") or "").casefold()
    rec_name = str(record.get("name") or "").casefold()
    mission = ll2_name(record).casefold()
    names = {rec_name, mission}
    if "|" in rec_name:
        names.add(rec_name.split("|", 1)[1].strip())
    if our_name not in names:
        return False
    return (str(our.get("net") or "")[:10] or None) == (str(record.get("net") or "")[:10] or None)


def _merge_candidates(
    our_rows: list[dict[str, Any]],
    records: list[dict[str, Any]],
    *,
    limit: int,
) -> tuple[list[_Candidate], list[_Candidate]]:
    ours_by_ll2: dict[str, dict[str, Any]] = {}
    leftovers: list[dict[str, Any]] = []
    for row in our_rows:
        value = _external_ll2(row)
        if value:
            ours_by_ll2[value] = row
        else:
            leftovers.append(row)
    out: list[_Candidate] = []
    seen_ll2: set[str] = set()
    for record in records:
        value = ll2_id(record) or None
        if value:
            seen_ll2.add(value)
        out.append(
            _Candidate(
                ll2_value=value,
                record=record,
                our=ours_by_ll2.get(value) if value else None,
                last_updated=str(record.get("last_updated") or record.get("net") or "") or None,
            )
        )
    for row in leftovers:
        out.append(
            _Candidate(
                ll2_value=None,
                record=None,
                our=row,
                last_updated=str(row.get("updated_at") or row.get("updatedAt") or "") or None,
            )
        )
    for value, row in ours_by_ll2.items():
        if value in seen_ll2:
            continue
        out.append(
            _Candidate(
                ll2_value=value,
                record=None,
                our=row,
                last_updated=str(row.get("updated_at") or row.get("updatedAt") or "") or None,
            )
        )
    out.sort(key=lambda item: (item.last_updated or "", item.ll2_value or ""))
    return out[:limit], out[limit:]


def _launch_context(detail: Mapping[str, Any], draft: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "public_id": _pick(detail, "public_id", "publicId", default=draft["public_id"]),
        "name": _pick(detail, "name", default=draft["name"]),
        "status": _pick(detail, "status", default=draft["status"]),
        "class": _pick(detail, "class", default=draft["class"]),
        "net": _pick(detail, "net", default=draft["net"]),
        "net_precision": _pick(detail, "net_precision", "netPrecision", default=draft["net_precision"]),
        "cospar_series": _pick(detail, "cospar_series", "cosparSeries", default=None),
        "vehicle_family_id": _pick(detail, "vehicle_family_id", default=draft.get("vehicle_family_id")),
        "vehicle_config_slug": _pick(
            detail, "vehicle_config_slug", default=draft.get("vehicle_config_slug")
        ),
    }


def _source_items(body: Mapping[str, Any]) -> list[dict[str, Any]]:
    items = body.get("items")
    if isinstance(items, list):
        return [item for item in items if isinstance(item, dict)]
    return []


def _source_fingerprint(items: list[Mapping[str, Any]]) -> list[tuple[str, str, str, Any]]:
    rows = [
        (
            str(item.get("url") or ""),
            str(item.get("kind") or ""),
            str(item.get("title") or ""),
            item.get("weight"),
        )
        for item in items
    ]
    rows.sort()
    return rows


def _templates_for(family: Mapping[str, Any], config_slug: str | None) -> dict[str, Any] | None:
    configs = family.get("configs") or []
    chosen: Mapping[str, Any] | None = None
    for config in configs:
        if not isinstance(config, Mapping):
            continue
        if config_slug and config.get("slug") == config_slug:
            chosen = config
            break
        if chosen is None:
            chosen = config
    if chosen is None:
        return None
    templates = []
    for raw in chosen.get("stage_templates") or []:
        if not isinstance(raw, Mapping):
            continue
        templates.append(
            {
                "key": raw["key"],
                "role": raw["role"],
                "count": raw["count"],
                "recoverable": raw["recoverable"],
                "draw_order": raw.get("draw_order", 0),
            }
        )
    if not templates:
        return None
    return {
        "family_id": family.get("family_id"),
        "config_id": chosen.get("slug"),
        "display_name": chosen.get("display_name"),
        "stage_templates": templates,
    }


class DailyPipeline:
    def __init__(
        self,
        api: InternalApiClient,
        ll2: Ll2Client,
        xai: XaiClient | None,
        *,
        date: str,
        limit: int = DEFAULT_LIMIT,
        offline: bool = False,
        now: datetime | None = None,
    ) -> None:
        if limit < 1:
            raise ValueError("limit must be >= 1")
        self.api = api
        self.ll2 = ll2
        self.xai = xai
        self.date = date
        self.limit = limit
        self.offline = offline
        self.now = now or datetime.now(UTC)
        self.counts = {"launches_touched": 0, "invocations": 0, "errors": 0}

    def run(self) -> RunReport:
        run_id = SYNTHETIC_RUN_ID
        previous_cursor: str | None = None
        cursor: str | None = None
        dry_run = bool(getattr(self.api, "_dry_run", False))
        try:
            started = self.api.start_run(date=self.date)
            run_id = str(started.body.get("id") or SYNTHETIC_RUN_ID)
            previous_cursor = _pick(started.body, "previousCursor", "previous_cursor")
            if previous_cursor is None and not self.offline:
                # dry-run start_run returns {}; read the last successful cursor
                previous_cursor = self._previous_from_runs()
            since = previous_cursor or lookback_cursor(self.now)
            our_rows: list[dict[str, Any]] = []
            if not self.offline:
                our_rows = _list_updated_since(self.api, since)
            delta = self.ll2.fetch_since(previous_cursor, now=self.now)
            candidates, remainder = _merge_candidates(our_rows, delta.records, limit=self.limit)
            succeeded: list[str] = []
            failed: list[str] = []
            for candidate in candidates:
                ok = self._process(run_id, candidate, our_rows)
                stamp = candidate.last_updated
                if stamp and ok:
                    succeeded.append(stamp)
                elif stamp:
                    failed.append(stamp)
            unprocessed = failed + [item.last_updated for item in remainder if item.last_updated]
            cursor = self._next_cursor(previous_cursor, delta, succeeded, unprocessed)
            self.api.patch_run(
                run_id,
                {"status": "succeeded", "cursor": cursor, "counts": dict(self.counts)},
                date=self.date,
            )
            self.api.prune_usage(date=self.date)
            report = RunReport(
                ok=True,
                run_id=run_id,
                previous_cursor=previous_cursor,
                cursor=cursor,
                limit=self.limit,
                counts=dict(self.counts),
                offline=self.offline,
                dry_run=dry_run,
                stopped_on_429=delta.stopped_on_429,
            )
            logger.info(json.dumps({"service": "agent", "event": "run", **report.as_dict()}))
            return report
        except Exception as exc:
            self.counts["errors"] = self.counts.get("errors", 0) + 1
            try:
                self.api.patch_run(
                    run_id,
                    {"status": "failed", "error": str(exc), "counts": dict(self.counts)},
                    date=self.date,
                )
            except Exception:
                logger.exception("failed to mark agent run failed")
            logger.exception("agent run failed")
            return RunReport(
                ok=False,
                run_id=run_id,
                previous_cursor=previous_cursor,
                cursor=cursor,
                limit=self.limit,
                counts=dict(self.counts),
                error=str(exc),
                offline=self.offline,
                dry_run=dry_run,
            )

    def _previous_from_runs(self) -> str | None:
        try:
            listed = self.api.list_runs(status="succeeded", limit=1)
        except InternalApiHttpError:
            return None
        items = listed.body.get("items") or []
        if not items or not isinstance(items[0], Mapping):
            return None
        return _pick(items[0], "cursor")

    def _next_cursor(
        self,
        previous: str | None,
        delta: Ll2Delta,
        succeeded: list[str],
        unprocessed: list[str],
    ) -> str | None:
        # Fetch is inclusive (>=). Persist the first unfinished stamp so the
        # next run drops the completed prefix; last-success would refill --limit.
        # Keep previous only when nothing before the barrier succeeded.
        if unprocessed:
            barrier = min(unprocessed)
            if any(stamp < barrier for stamp in succeeded):
                return barrier
            return previous
        if succeeded:
            return max(succeeded)
        if delta.complete:
            return utc_stamp(self.now)
        return previous

    def _process(self, run_id: str, candidate: _Candidate, our_rows: list[dict[str, Any]]) -> bool:
        public_id = "unknown"
        try:
            record = candidate.record
            lookup = candidate.our
            if record and candidate.ll2_value and lookup is None and not self.offline:
                lookup = _lookup_ll2(self.api, candidate.ll2_value)
                candidate.our = lookup
                if lookup is None:
                    lookup = self._resolve_ambiguous(run_id, record, our_rows)
                    candidate.our = lookup
                    if lookup is False:  # still ambiguous — skip
                        self.counts["errors"] += 1
                        return False

            retrieved_at = utc_stamp(self.now)
            prior: dict[str, Any] | None = None
            if lookup and not self.offline:
                prior_id = str(_pick(lookup, "id", "publicId", "public_id", default=""))
                if prior_id:
                    prior = self._get_launch(prior_id, lookup)
            if record is not None:
                draft = skeleton_draft(record, retrieved_at=retrieved_at)
                if lookup:
                    draft["public_id"] = _pick(lookup, "publicId", "public_id", default=draft["public_id"])
                public_id = str(draft["public_id"])
                upserted = self.api.upsert_launch(
                    draft, date=self.date, prompt_tag="skel", launch_public_id=public_id
                )
                launch_id = str(upserted.body.get("id") or _pick(lookup or {}, "id", default=public_id))
                detail = self._get_launch(launch_id, upserted.body)
            elif lookup is not None:
                public_id = str(_pick(lookup, "publicId", "public_id", default="unknown"))
                launch_id = str(_pick(lookup, "id", default=public_id))
                detail = self._get_launch(launch_id, lookup)
                draft = {
                    "public_id": public_id,
                    "class": _pick(detail, "class", default="orbital"),
                    "status": _pick(detail, "status", default="tbd"),
                    "net": _pick(detail, "net"),
                    "net_precision": _pick(detail, "net_precision", "netPrecision", default="second"),
                    "name": _pick(detail, "name", default=public_id),
                    "vehicle_family_id": ll2_family_id(record) if record else None,
                    "vehicle_config_slug": None,
                }
            else:
                return False

            status = str(_pick(detail, "status", default=draft["status"]))
            previous_status = str(_pick(lookup or {}, "status", default=status)) if lookup else None
            self._maybe_extract(
                run_id, launch_id, public_id, detail, draft, record, existing=prior
            )
            detail = self._get_launch(launch_id, detail)
            stored_sources, sources_changed = self._maybe_sources(
                run_id, launch_id, public_id, detail, draft, record, previous_status
            )
            self._maybe_summarize(
                run_id,
                launch_id,
                public_id,
                detail,
                draft,
                record,
                stored_sources,
                previous_status=previous_status,
                sources_changed=sources_changed,
            )
            self.counts["launches_touched"] += 1
            logger.info(
                json.dumps(
                    {
                        "service": "agent",
                        "event": "launch",
                        "run_id": run_id,
                        "public_id": public_id,
                        "launch_id": launch_id,
                    }
                )
            )
            return True
        except Exception:
            self.counts["errors"] += 1
            logger.exception("launch %s failed; continuing", public_id)
            return False

    def _resolve_ambiguous(
        self,
        run_id: str,
        record: Mapping[str, Any],
        our_rows: list[dict[str, Any]],
    ) -> dict[str, Any] | None | bool:
        matches = [
            row
            for row in our_rows
            if _external_ll2(row) is None and _name_net_match(row, record)
        ]
        if len(matches) != 1:
            return None if not matches else False
        if self.xai is None:
            return None
        prompt = load("discover_changes@active")
        payload = {
            "our_snapshot": [
                {
                    "public_id": _pick(row, "publicId", "public_id"),
                    "name": row.get("name"),
                    "status": row.get("status"),
                    "net": row.get("net"),
                    "updated_at": _pick(row, "updated_at", "updatedAt", default=utc_stamp(self.now)),
                    "external_ids": [
                        {"system": item.get("system"), "value": item.get("value")}
                        for item in (row.get("externalIds") or row.get("external_ids") or [])
                        if isinstance(item, Mapping)
                    ],
                }
                for row in matches
            ],
            "ll2_delta": [
                {
                    "id": f"delta-{ll2_id(record)}",
                    "external_value": ll2_id(record),
                    "name": record.get("name"),
                    "net": record.get("net"),
                    "status": ll2_status(record),
                    "text": retrieved_source(record)["text"],
                }
            ],
        }
        invoked = self._invoke(run_id, None, public_id_for(record), prompt, payload)
        if not invoked or not invoked.ok or not invoked.parsed:
            return False
        changes = invoked.parsed.get("changes") or []
        if not changes:
            return matches[0]
        change = changes[0]
        kind = change.get("change")
        if kind == "ambiguous":
            return False
        if kind == "updated" and change.get("public_id"):
            for row in matches:
                if _pick(row, "publicId", "public_id") == change["public_id"]:
                    return row
        return None

    def _get_launch(self, launch_id: str, fallback: Mapping[str, Any]) -> dict[str, Any]:
        if self.offline:
            return dict(fallback)
        try:
            return self.api.get_launch(launch_id).body
        except InternalApiHttpError as exc:
            if _not_found(exc):
                return dict(fallback)
            raise

    def _maybe_extract(
        self,
        run_id: str,
        launch_id: str,
        public_id: str,
        detail: Mapping[str, Any],
        draft: Mapping[str, Any],
        record: Mapping[str, Any] | None,
        *,
        existing: Mapping[str, Any] | None = None,
    ) -> None:
        if self.xai is None:
            return
        stored = existing or detail
        stages = stored.get("stages") or []
        existing_family = _pick(stored, "vehicle_family_id", default=None)
        family_id = draft.get("vehicle_family_id") or (ll2_family_id(record) if record else None)
        existing_slug = _pick(stored, "vehicle_config_slug", default=None)
        new_slug = draft.get("vehicle_config_slug") or (
            ll2_config_slug(record) if record else None
        )
        config_changed = bool(
            (family_id and existing_family and existing_family != family_id)
            or (existing_slug and new_slug and existing_slug != new_slug)
        )
        if stages and not config_changed:
            return
        if not family_id:
            return
        try:
            family = self.api.get_vehicle(str(family_id)).body
        except InternalApiHttpError as exc:
            if _not_found(exc):
                return
            raise
        vehicle_config = _templates_for(family, draft.get("vehicle_config_slug") or ll2_config_slug(record or {}))
        if vehicle_config is None:
            return
        prompt = load("extract_stages@active")
        sources = [retrieved_source(record)] if record else []
        if not sources:
            return
        notes = ""
        if record and isinstance(record.get("mission"), Mapping):
            notes = str(record["mission"].get("description") or "")
        invoked = self._invoke(
            run_id,
            launch_id,
            public_id,
            prompt,
            {
                "launch": _launch_context(detail, draft),
                "vehicle_config": vehicle_config,
                **({"flight_notes": notes} if notes else {}),
                "sources": sources,
            },
        )
        if not invoked or not invoked.ok or not invoked.parsed:
            return
        parsed = invoked.parsed
        if_match = str(_pick(detail, "updated_at", "updatedAt", default="*"))
        patched = self.api.patch_launch(
            launch_id,
            {
                "stages": parsed.get("stages") or [],
                "booster_recoveries": parsed.get("recoveries") or [],
                "vehicle_family_id": vehicle_config["family_id"],
                "vehicle_config_slug": vehicle_config["config_id"],
            },
            if_match=if_match,
            date=self.date,
            prompt_tag=prompt.tag,
            launch_public_id=public_id,
        )
        visual = parsed.get("visual") or {}
        if visual:
            self.api.patch_visual(
                launch_id,
                visual,
                if_match=str(patched.body.get("updated_at") or if_match),
                date=self.date,
                prompt_tag=f"{prompt.tag}-visual",
                launch_public_id=public_id,
            )

    def _maybe_sources(
        self,
        run_id: str,
        launch_id: str,
        public_id: str,
        detail: Mapping[str, Any],
        draft: Mapping[str, Any],
        record: Mapping[str, Any] | None,
        previous_status: str | None,
    ) -> tuple[list[dict[str, Any]], bool]:
        stored: list[dict[str, Any]] = []
        if not self.offline:
            try:
                stored = _source_items(self.api.get_sources(launch_id).body)
            except InternalApiHttpError as exc:
                if not _not_found(exc):
                    raise
        status = str(_pick(detail, "status", default=draft["status"]))
        entered_terminal = status in TERMINAL_STATUSES and previous_status not in TERMINAL_STATUSES
        if self.xai is None or record is None:
            return stored, False
        if status not in FAILURE_STATUSES and not entered_terminal:
            return stored, False
        prompt = load("find_primary_sources@active")
        retrieved = retrieved_source(record)
        invoked = self._invoke(
            run_id,
            launch_id,
            public_id,
            prompt,
            {
                "launch": _launch_context(detail, draft),
                "existing_source_urls": [item["url"] for item in stored if item.get("url")],
                "sources": [retrieved],
            },
        )
        if not invoked or not invoked.ok or not invoked.parsed:
            return stored, False
        items = []
        for row in invoked.parsed.get("sources") or []:
            if not isinstance(row, Mapping) or not row.get("url"):
                continue
            items.append(
                {
                    "url": row["url"],
                    "title": row.get("title") or row["url"],
                    "kind": row.get("kind") or "other",
                    "weight": row.get("weight") or 0,
                    "published_at": row.get("published_at"),
                    "retrieved_at": utc_stamp(self.now),
                }
            )
        items.append(catalog_source_draft(record, retrieved_at=utc_stamp(self.now)))
        written = self.api.put_sources(
            launch_id,
            items,
            date=self.date,
            prompt_tag=prompt.tag,
            launch_public_id=public_id,
        )
        written_items = _source_items(written.body) or items
        return written_items, _source_fingerprint(stored) != _source_fingerprint(written_items)

    def _maybe_summarize(
        self,
        run_id: str,
        launch_id: str,
        public_id: str,
        detail: Mapping[str, Any],
        draft: Mapping[str, Any],
        record: Mapping[str, Any] | None,
        stored_sources: list[dict[str, Any]],
        *,
        previous_status: str | None,
        sources_changed: bool,
    ) -> None:
        if self.xai is None:
            return
        prompt = load("summarize_launch@active")
        status = str(_pick(detail, "status", default=draft["status"]))
        sources_for_hash = list(stored_sources)
        retrieved = [retrieved_source(record)] if record else []
        if not retrieved and not stored_sources:
            return
        current_hash = summary_input_hash(
            status=status,
            sources=sources_for_hash or retrieved,
            prompt_tag=prompt.tag,
            prompt_hash=prompt.prompt_hash,
        )
        existing_hash = None
        pending_review = False
        if not self.offline:
            try:
                summary = self.api.get_summary(launch_id).body
                pending_review = bool(summary.get("pendingReview"))
                current = summary.get("summary") if isinstance(summary, Mapping) else None
                if isinstance(current, Mapping):
                    existing_hash = current.get("input_hash")
                    if current.get("prompt_tag") != prompt.tag:
                        existing_hash = None
            except InternalApiHttpError as exc:
                if not _not_found(exc):
                    raise
        if existing_hash == current_hash:
            return
        # Failure drafts are not is_current, so GET hides their input_hash.
        # pendingReview means a draft already exists unless input actually changed.
        status_changed = previous_status is not None and previous_status != status
        if pending_review and not sources_changed and not status_changed:
            return
        model_sources = retrieved or [
            {
                "id": str(item.get("id") or item.get("url") or "src"),
                "kind": item.get("kind") or "other",
                "title": item.get("title") or item.get("url") or "source",
                "url": item.get("url"),
                "weight": item.get("weight") or 0,
                "published_at": item.get("published_at"),
                "text": item.get("title") or item.get("url") or "",
            }
            for item in stored_sources
        ]
        invoked = self._invoke(
            run_id,
            launch_id,
            public_id,
            prompt,
            {"launch": _launch_context(detail, draft), "sources": model_sources},
        )
        if not invoked or not invoked.ok or not invoked.parsed:
            return
        failure = status in FAILURE_STATUSES
        needs_review = True if failure else bool(invoked.parsed.get("needs_review"))
        self.api.put_summary(
            launch_id,
            {
                "body": invoked.parsed["body"],
                "body_long": invoked.parsed.get("body_long"),
                "prompt_tag": prompt.tag,
                "model": invoked.model,
                "prompt_hash": prompt.prompt_hash,
                "input_hash": current_hash,
                "created_by": "agent",
                "needs_review": needs_review,
                "is_current": not failure,
            },
            date=self.date,
            prompt_tag=prompt.tag,
            launch_public_id=public_id,
        )

    def _invoke(
        self,
        run_id: str,
        launch_id: str | None,
        public_id: str,
        prompt: Any,
        payload: Mapping[str, Any],
    ) -> InvokeResult | None:
        if self.xai is None:
            return None
        result = self.xai.invoke(prompt, payload)
        self.api.create_invocation(
            {
                "run_id": run_id,
                "launch_id": launch_id,
                "tag": prompt.tag,
                "prompt_hash": prompt.prompt_hash,
                "model": result.model,
                "tokens_in": result.tokens_in,
                "tokens_out": result.tokens_out,
                "ok": result.ok,
                "error": result.error,
            },
            date=self.date,
            prompt_tag=f"{prompt.tag}-inv",
            launch_public_id=public_id,
        )
        self.counts["invocations"] += 1
        if not result.ok:
            self.counts["errors"] += 1
        return result


def run_daily(
    api: InternalApiClient,
    ll2: Ll2Client,
    xai: XaiClient | None,
    *,
    date: str,
    limit: int = DEFAULT_LIMIT,
    offline: bool = False,
    now: datetime | None = None,
) -> RunReport:
    return DailyPipeline(
        api, ll2, xai, date=date, limit=limit, offline=offline, now=now
    ).run()
