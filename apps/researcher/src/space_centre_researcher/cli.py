"""Researcher CLI entry. Python never opens Postgres."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from space_centre_researcher.promote import DEFAULT_API_BASE, PromoteError, run_promote

# apps/researcher — default emit dir from the ingest path (gitignored).
_APP_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DRAFT_PATH = _APP_ROOT / "out"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="researcher",
        description="Researcher CLI. Writes JSON or POSTs to the API. Never opens Postgres.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    promote = sub.add_parser(
        "promote",
        help="POST LaunchDraft JSON to /v1/internal/launches:batch (admin)",
        description=(
            "Cutover-only overwrite via POST /v1/internal/launches:batch. "
            "Laptop → cloud needs `fly proxy 8081:8081` and "
            "SC_API_BASE=http://127.0.0.1:8081. Local all-routes is :8080. "
            "Auth is SC_ADMIN_TOKEN (admin scope). Does not open Postgres."
        ),
    )
    promote.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=DEFAULT_DRAFT_PATH,
        help=f"LaunchDraft JSON file or directory (default: {DEFAULT_DRAFT_PATH})",
    )
    promote.add_argument(
        "--dry-run",
        action="store_true",
        help="Diff local drafts against GET /v1/launches; do not POST",
    )
    promote.add_argument(
        "--after-public-id",
        dest="after_public_id",
        metavar="PUBLIC_ID",
        default=None,
        help="Resume after this public_id (sent as afterPublicId)",
    )
    promote.add_argument(
        "--base-url",
        dest="base_url",
        default=None,
        help=f"API origin (default: SC_API_BASE or {DEFAULT_API_BASE})",
    )

    args = parser.parse_args(argv)
    if args.command == "promote":
        try:
            return run_promote(
                path=args.path,
                dry_run=args.dry_run,
                after_public_id=args.after_public_id,
                base_url=args.base_url or os.environ.get("SC_API_BASE") or DEFAULT_API_BASE,
                token=os.environ.get("SC_ADMIN_TOKEN"),
            )
        except PromoteError as exc:
            print(exc, file=sys.stderr)
            return exc.exit_code
    parser.error(f"unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
