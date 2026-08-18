"""Researcher CLI. Emits JSON. Never opens Postgres."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path

from space_centre_researcher.adapters.jsr import JsrClient
from space_centre_researcher.adapters.ll2 import Ll2Client
from space_centre_researcher.emit import default_out_path, envelope, write_json
from space_centre_researcher.reconcile import catalog_from_existing, conflict_report, reconcile


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="researcher",
        description="Structured ingest. JSON out. No HTML. No Postgres.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    ll2 = sub.add_parser(
        "ll2-backfill",
        help="Fetch Launch Library 2 launches and emit LaunchDraft JSON",
    )
    ll2.add_argument(
        "--since",
        default=None,
        help="ISO timestamptz; sent as last_updated__gte (incremental)",
    )
    ll2.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Max launches to fetch. Default: all pages (respects 15/h)",
    )
    ll2.add_argument(
        "--out",
        default=None,
        help="Output path. Default: apps/researcher/out/ll2.json. Use - for stdout.",
    )
    ll2.add_argument(
        "--strict",
        action="store_true",
        help="Fail the run if any fetched row cannot be normalized.",
    )

    jsr = sub.add_parser(
        "jsr-backfill",
        help="Fetch GCAT/JSR launch TSV (O/F/E) and emit LaunchDraft JSON",
    )
    jsr.add_argument(
        "--since",
        default=None,
        help="ISO timestamptz; keep rows with Launch_Date on or after this instant",
    )
    jsr.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Max launches to fetch. Default: all TSV rows",
    )
    jsr.add_argument(
        "--out",
        default=None,
        help="Output path. Default: apps/researcher/out/jsr.json. Use - for stdout.",
    )
    jsr.add_argument(
        "--strict",
        action="store_true",
        help="Fail the run if any fetched row cannot be normalized.",
    )

    rec = sub.add_parser(
        "reconcile",
        help="Match JSR drafts to existing external_ids (JSON snapshot or GET)",
    )
    rec.add_argument(
        "--jsr",
        required=True,
        help="JSR LaunchDraft envelope (JSON). Use - for stdin.",
    )
    rec.add_argument(
        "--existing",
        default=None,
        help="Existing LaunchDraft envelope or list (JSON snapshot). No catalog page.",
    )
    rec.add_argument(
        "--api",
        default=None,
        help="API base for GET /v1/launches?externalSystem=&externalValue=. "
        "Default: SC_API_BASE when --existing is omitted.",
    )
    rec.add_argument(
        "--out",
        default=None,
        help="Merged LaunchDraft JSON. Default: apps/researcher/out/reconcile.json.",
    )
    rec.add_argument(
        "--conflicts",
        default=None,
        help="Conflict report JSON. Default: apps/researcher/out/conflicts.json.",
    )
    return parser


def _record_label(record: object) -> str:
    if not isinstance(record, dict):
        return "?"
    payload = record.get("payload")
    if isinstance(payload, dict):
        if payload.get("Launch_Tag"):
            return str(payload["Launch_Tag"])
        if payload.get("id"):
            return str(payload["id"])
    return "?"


def _load_json(path: str) -> object:
    if path == "-":
        return json.load(sys.stdin)
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _run_ll2_backfill(args: argparse.Namespace) -> int:
    if not (os.environ.get("LL2_API_KEY") or "").strip():
        print(
            "LL2_API_KEY is unset; using the free 15 req/hour IP quota.",
            file=sys.stderr,
        )
    client = Ll2Client()
    records = client.fetch(since=args.since, limit=args.limit)
    drafts = []
    skipped = 0
    for record in records:
        try:
            drafts.append(client.normalize(record))
        except (ValueError, KeyError, TypeError) as exc:
            skipped += 1
            print(f"skip ll2 id={_record_label(record)}: {exc}", file=sys.stderr)
            if args.strict:
                raise
    out = args.out if args.out is not None else default_out_path()
    write_json(envelope(drafts), out)
    if str(out) != "-":
        print(f"wrote {len(drafts)} LaunchDraft(s) to {out}", file=sys.stderr)
    if skipped:
        print(f"skipped {skipped} unreadable row(s)", file=sys.stderr)
    return 0


def _run_jsr_backfill(args: argparse.Namespace) -> int:
    client = JsrClient()
    records = client.fetch(since=args.since, limit=args.limit)
    drafts = []
    skipped = 0
    for record in records:
        try:
            drafts.append(client.normalize(record))
        except (ValueError, KeyError, TypeError) as exc:
            skipped += 1
            print(f"skip jsr id={_record_label(record)}: {exc}", file=sys.stderr)
            if args.strict:
                raise
    out = args.out if args.out is not None else default_out_path("jsr")
    write_json(envelope(drafts, source="jsr"), out)
    if str(out) != "-":
        print(f"wrote {len(drafts)} LaunchDraft(s) to {out}", file=sys.stderr)
    if skipped:
        print(f"skipped {skipped} unreadable row(s)", file=sys.stderr)
    return 0


def _run_reconcile(args: argparse.Namespace) -> int:
    incoming_payload = _load_json(args.jsr)
    if isinstance(incoming_payload, dict):
        items = incoming_payload.get("items")
        incoming = items if isinstance(items, list) else [incoming_payload]
    elif isinstance(incoming_payload, list):
        incoming = incoming_payload
    else:
        raise ValueError("JSR input must be an envelope or list of LaunchDrafts")
    snapshot = _load_json(args.existing) if args.existing else None
    catalog = catalog_from_existing(snapshot=snapshot, api_base=args.api)
    merged, conflicts = reconcile(incoming, catalog)
    out = args.out if args.out is not None else default_out_path("reconcile")
    conflicts_out = (
        args.conflicts if args.conflicts is not None else default_out_path("conflicts")
    )
    write_json(envelope(merged, source="reconcile"), out)
    write_json(conflict_report(conflicts), conflicts_out)
    if str(out) != "-":
        print(f"wrote {len(merged)} reconciled LaunchDraft(s) to {out}", file=sys.stderr)
    if str(conflicts_out) != "-":
        print(f"wrote {len(conflicts)} conflict(s) to {conflicts_out}", file=sys.stderr)
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    if args.command == "ll2-backfill":
        return _run_ll2_backfill(args)
    if args.command == "jsr-backfill":
        return _run_jsr_backfill(args)
    if args.command == "reconcile":
        return _run_reconcile(args)
    parser.error(f"unknown command {args.command}")
    return 2
