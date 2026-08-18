"""Agent entrypoint. Daily incremental discover/update. No DATABASE_URL."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import UTC, datetime

from space_centre_agent.api_client import InternalApiClient, MissingServiceTokenError
from space_centre_agent.ll2 import Ll2Client, MissingLl2KeyError
from space_centre_agent.pipeline import DEFAULT_LIMIT, run_daily
from space_centre_agent.prompts import PromptError, load
from space_centre_agent.xai_client import DEFAULT_MODEL, MissingApiKeyError, XaiClient

# Agent-side dry-run only. space-centre-api keeps its own copy for :batch 409.
_WRITES_TRUTHY = frozenset({"1", "true", "yes", "on"})
_WRITES_FALSY = frozenset({"0", "false", "no", "off", ""})


class _CurrentStdoutHandler(logging.Handler):
    """Write to the live sys.stdout (pytest replaces the stream per test)."""

    terminator = "\n"

    def emit(self, record: logging.LogRecord) -> None:
        try:
            sys.stdout.write(self.format(record) + self.terminator)
        except Exception:
            self.handleError(record)


def configure_logging() -> None:
    """INFO on stdout so Fly shows dry-run skips and per-launch JSON. Default is WARNING."""
    log = logging.getLogger("space_centre_agent")
    if not any(isinstance(handler, _CurrentStdoutHandler) for handler in log.handlers):
        handler = _CurrentStdoutHandler()
        handler.setFormatter(logging.Formatter("%(message)s"))
        log.addHandler(handler)
    log.setLevel(logging.INFO)
    log.propagate = False


def writes_enabled(raw: str | None = None) -> bool:
    """Falsey AGENT_WRITES_ENABLED skips POSTs. Unset stays live so local flags still work."""
    value = os.environ.get("AGENT_WRITES_ENABLED") if raw is None else raw
    if value is None:
        return True
    normalized = value.strip().lower()
    if normalized in _WRITES_FALSY:
        return False
    if normalized in _WRITES_TRUTHY:
        return True
    return False


def require_xai_api_key(*, offline: bool) -> None:
    if offline:
        return
    XaiClient.from_env(offline=False)


def require_service_token(*, dry_run: bool, offline: bool) -> None:
    if dry_run or offline:
        return
    InternalApiClient.from_env(dry_run=False)


def require_ll2_api_key(*, offline: bool) -> None:
    if offline:
        return
    if not os.environ.get("LL2_API_KEY", "").strip():
        raise MissingLl2KeyError("LL2_API_KEY is required unless --offline")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="agent")
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Skip xAI (no XAI_API_KEY). Replay recorded LL2 fixtures. Dry-run writes.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Log intended /v1/internal writes; do not POST. No SC_SERVICE_TOKEN required.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=DEFAULT_LIMIT,
        metavar="N",
        help=(
            f"Max launches this run (default {DEFAULT_LIMIT}). "
            "A launch may use several xAI calls; this is not a call cap."
        ),
    )
    parser.add_argument(
        "--date",
        default=None,
        metavar="YYYY-MM-DD",
        help="Idempotency date slot. Defaults to today's UTC date.",
    )
    parser.add_argument(
        "--ll2-fixtures",
        default=None,
        metavar="DIR",
        help="Recorded LL2 pages (packages/fixtures/ll2). Implies no live LL2.",
    )
    parser.add_argument(
        "--backfill",
        action="store_true",
        help=argparse.SUPPRESS,
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    configure_logging()
    if args.backfill:
        print("historical backfill is not this pipeline", file=sys.stderr)
        return 2
    if args.limit < 1:
        print("--limit must be >= 1", file=sys.stderr)
        return 2
    dry_run = args.dry_run or args.offline or not writes_enabled()
    try:
        require_xai_api_key(offline=args.offline)
        require_service_token(dry_run=dry_run, offline=args.offline)
        if args.ll2_fixtures is None:
            require_ll2_api_key(offline=args.offline)
        load("summarize_launch@active")
    except MissingApiKeyError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except MissingServiceTokenError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except MissingLl2KeyError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except PromptError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    run_date = args.date or datetime.now(UTC).date().isoformat()
    with InternalApiClient.from_env(dry_run=dry_run) as api:
        with Ll2Client.from_env(offline=args.offline, fixtures_dir=args.ll2_fixtures) as ll2:
            xai: XaiClient | None
            if args.offline:
                xai = None
                report = run_daily(
                    api, ll2, xai, date=run_date, limit=args.limit, offline=True
                )
            else:
                with XaiClient.from_env(offline=False) as xai:
                    report = run_daily(
                        api, ll2, xai, date=run_date, limit=args.limit, offline=False
                    )
    payload = report.as_dict()
    payload["model"] = DEFAULT_MODEL if args.offline else (xai.model if xai else DEFAULT_MODEL)
    payload["api_base"] = api.base_url
    print(json.dumps(payload))
    return 0 if report.ok else 1
