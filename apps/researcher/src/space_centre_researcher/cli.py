"""Researcher CLI. Emits JSON. Never opens Postgres."""

from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Sequence

from space_centre_researcher.adapters.ll2 import Ll2Client
from space_centre_researcher.emit import default_out_path, envelope, write_json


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
    return parser


def _record_label(record: object) -> str:
    if not isinstance(record, dict):
        return "?"
    payload = record.get("payload")
    if isinstance(payload, dict) and payload.get("id"):
        return str(payload["id"])
    return "?"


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


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    if args.command == "ll2-backfill":
        return _run_ll2_backfill(args)
    parser.error(f"unknown command {args.command}")
    return 2
