"""Promote LaunchDraft JSON through POST /v1/internal/launches:batch."""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, TextIO

from space_centre_contracts import LaunchDraft

from space_centre_researcher.drafts import (
    BATCH_SIZE,
    DraftError,
    after_public_id as slice_after,
    chunk_drafts,
    load_drafts,
)
from space_centre_researcher.http import ApiClient, ApiError

DEFAULT_API_BASE = "http://127.0.0.1:8080"
BATCH_PATH = "/v1/internal/launches:batch"
LIST_PATH = "/v1/launches"
# LaunchLookup (catalog page) is camelCase; drafts are snake_case.
_DIFF_FIELDS = (
    ("name", "name"),
    ("net", "net"),
    ("net_precision", "netPrecision"),
    ("class", "class"),
    ("status", "status"),
)


class PromoteError(Exception):
    def __init__(self, message: str, *, exit_code: int = 1) -> None:
        super().__init__(message)
        self.exit_code = exit_code


@dataclass(frozen=True)
class FieldChange:
    field: str
    before: Any
    after: Any


@dataclass(frozen=True)
class DiffRow:
    public_id: str
    kind: str  # create | update | same
    name: str
    changes: tuple[FieldChange, ...] = ()


@dataclass(frozen=True)
class PromoteDiff:
    rows: tuple[DiffRow, ...]
    remote_only: tuple[str, ...]
    remote_reachable: bool
    remote_error: str | None = None

    @property
    def creates(self) -> list[DiffRow]:
        return [row for row in self.rows if row.kind == "create"]

    @property
    def updates(self) -> list[DiffRow]:
        return [row for row in self.rows if row.kind == "update"]

    @property
    def sames(self) -> list[DiffRow]:
        return [row for row in self.rows if row.kind == "same"]


def run_promote(
    *,
    path: Path,
    dry_run: bool,
    after_public_id: str | None,
    base_url: str,
    token: str | None,
    client: ApiClient | None = None,
    out: TextIO = sys.stdout,
    err: TextIO = sys.stderr,
) -> int:
    if not dry_run and not token:
        raise PromoteError(
            "SC_ADMIN_TOKEN is required to POST :batch "
            "(admin scope). Dry-run with --dry-run."
        )

    try:
        drafts = load_drafts(path)
    except DraftError as exc:
        raise PromoteError(str(exc)) from exc

    pending = slice_after(drafts, after_public_id)
    batches = chunk_drafts(pending)
    print(
        f"{'dry-run' if dry_run else 'promote'}  base={base_url}  "
        f"drafts={len(drafts)}  pending={len(pending)}  batches={len(batches)}",
        file=out,
    )
    if after_public_id:
        print(f"resume afterPublicId={after_public_id}", file=out)

    api = client or ApiClient(base_url, token)

    if dry_run:
        diff = diff_against_remote(api, pending)
        _print_diff(diff, out=out, err=err)
        return 0

    if not pending:
        print("nothing to promote", file=out)
        return 0

    return _post_batches(api, batches, start_cursor=after_public_id, out=out)


def _resume_hint(cursor: str | None) -> str:
    # Exclusive afterPublicId: only a committed cursor is safe. A first-window
    # miss must not suggest the unwritten first public_id.
    if cursor:
        return f"resume: researcher promote --after-public-id {cursor}"
    return "resume: researcher promote  (retry from the start; do not pass --after-public-id)"


def _post_batches(
    api: ApiClient,
    batches: list[list[LaunchDraft]],
    *,
    start_cursor: str | None,
    out: TextIO,
) -> int:
    cursor = start_cursor
    wrote = 0
    failed = 0
    incomplete = False
    total = len(batches)
    try:
        for index, chunk in enumerate(batches, start=1):
            body: dict[str, Any] = {"items": chunk}
            if cursor:
                body["afterPublicId"] = cursor
            first_id = chunk[0]["public_id"]
            last_id = chunk[-1]["public_id"]
            # Stable per window so a transport retry is a replay, not a new write.
            idem = f"promote-{cursor or 'start'}-{first_id}-{last_id}"
            print(
                f"batch {index}/{total}  {first_id}..{last_id}  n={len(chunk)}",
                file=out,
            )
            response = api.post_json(BATCH_PATH, body, idempotency_key=idem)
            results = response.get("results") if isinstance(response, dict) else None
            if not isinstance(results, list):
                raise PromoteError(
                    f"unexpected :batch body (missing results); {_resume_hint(cursor)}"
                )
            window_failed = 0
            for row in results:
                if isinstance(row, dict) and row.get("ok"):
                    wrote += 1
                else:
                    window_failed += 1
                    failed += 1
                    public_id = row.get("public_id") if isinstance(row, dict) else "?"
                    error = row.get("error") if isinstance(row, dict) else row
                    print(f"  fail {public_id}: {error}", file=out)
            next_cursor = (
                response.get("nextPromoteCursor")
                if isinstance(response, dict)
                else None
            )
            if not isinstance(next_cursor, str) or not next_cursor:
                print("  nextPromoteCursor=  (stop; do not skip this window)", file=out)
                if index < total:
                    incomplete = True
                break
            if window_failed:
                # Replay this window. last-written cursor would skip failed ids.
                print(
                    f"  nextPromoteCursor={next_cursor}  "
                    f"(stop; {window_failed} row(s) failed)",
                    file=out,
                )
                break
            cursor = next_cursor
            print(f"  nextPromoteCursor={cursor}", file=out)
    except ApiError as exc:
        raise PromoteError(f"{exc}\n{_resume_hint(cursor)}") from exc
    except ConnectionError as exc:
        raise PromoteError(f"{exc}\n{_resume_hint(cursor)}") from exc

    print(f"done  wrote={wrote}  failed={failed}  cursor={cursor}", file=out)
    if failed or incomplete:
        print(_resume_hint(cursor), file=out)
    return 1 if failed or incomplete else 0


def fetch_remote_catalog(api: ApiClient) -> dict[str, dict[str, Any]]:
    """Page GET /v1/launches (public). Cursor is opaque — do not parse it."""
    remote: dict[str, dict[str, Any]] = {}
    cursor: str | None = None
    while True:
        query: dict[str, str] = {"limit": "200"}
        if cursor:
            query["cursor"] = cursor
        page = api.get_json(LIST_PATH, query)
        if not isinstance(page, dict):
            raise PromoteError("GET /v1/launches returned a non-object")
        items = page.get("items")
        # Point-lookup shape is a single card without items.
        if items is None and page.get("publicId"):
            items = [page]
        if not isinstance(items, list):
            raise PromoteError("GET /v1/launches missing items")
        for item in items:
            if not isinstance(item, dict):
                continue
            public_id = item.get("publicId") or item.get("public_id")
            if public_id:
                remote[str(public_id)] = item
        next_cursor = page.get("nextCursor")
        if not next_cursor or next_cursor == cursor:
            break
        cursor = str(next_cursor)
    return remote


def diff_drafts(
    drafts: list[LaunchDraft],
    remote: dict[str, dict[str, Any]],
) -> PromoteDiff:
    rows: list[DiffRow] = []
    for draft in drafts:
        public_id = draft["public_id"]
        existing = remote.get(public_id)
        if existing is None:
            rows.append(DiffRow(public_id, "create", draft["name"]))
            continue
        changes = tuple(_field_changes(draft, existing))
        kind = "update" if changes else "same"
        rows.append(DiffRow(public_id, kind, draft["name"], changes))
    local_ids = {draft["public_id"] for draft in drafts}
    remote_only = tuple(sorted(pid for pid in remote if pid not in local_ids))
    return PromoteDiff(rows=tuple(rows), remote_only=remote_only, remote_reachable=True)


def _field_changes(draft: LaunchDraft, remote: dict[str, Any]) -> list[FieldChange]:
    changes: list[FieldChange] = []
    for local_key, remote_key in _DIFF_FIELDS:
        local_val = draft.get(local_key)  # type: ignore[literal-required]
        remote_val = remote.get(remote_key)
        if remote_val is None and remote_key != local_key:
            remote_val = remote.get(local_key)
        if local_val != remote_val:
            changes.append(FieldChange(local_key, remote_val, local_val))
    return changes


def diff_against_remote(api: ApiClient, drafts: list[LaunchDraft]) -> PromoteDiff:
    try:
        remote = fetch_remote_catalog(api)
    except (ApiError, ConnectionError, PromoteError) as exc:
        return PromoteDiff(
            rows=tuple(
                DiffRow(d["public_id"], "create", d["name"]) for d in drafts
            ),
            remote_only=(),
            remote_reachable=False,
            remote_error=str(exc),
        )
    return diff_drafts(drafts, remote)


def _print_diff(diff: PromoteDiff, *, out: TextIO, err: TextIO) -> None:
    if not diff.remote_reachable:
        print(f"warning: catalog unread ({diff.remote_error})", file=err)
        print(
            f"would POST {len(diff.rows)} drafts in "
            f"{_batch_count(len(diff.rows))} batches of <={BATCH_SIZE}",
            file=out,
        )
        return

    print(
        f"create={len(diff.creates)}  update={len(diff.updates)}  "
        f"same={len(diff.sames)}  remote-only={len(diff.remote_only)}",
        file=out,
    )
    for row in diff.updates:
        bits = [f"{c.field} {c.before!r}->{c.after!r}" for c in row.changes]
        print(f"  update  {row.public_id}  {'; '.join(bits)}", file=out)
    shown = 0
    for row in diff.creates:
        if shown >= 10:
            print(f"  create  … {len(diff.creates) - shown} more", file=out)
            break
        print(f"  create  {row.public_id}  {row.name}", file=out)
        shown += 1
    if diff.remote_only:
        print(
            f"  remote-only (not in this promote): {len(diff.remote_only)} "
            f"(left untouched; :batch overwrites sent rows only)",
            file=out,
        )


def _batch_count(n: int) -> int:
    if n == 0:
        return 0
    return (n + BATCH_SIZE - 1) // BATCH_SIZE
