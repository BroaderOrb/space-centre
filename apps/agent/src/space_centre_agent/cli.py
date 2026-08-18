"""Agent entrypoint. Daily pipeline is a later PR; this process still gates on keys."""

from __future__ import annotations

import argparse
import json
import sys

from space_centre_agent.api_client import InternalApiClient, MissingServiceTokenError
from space_centre_agent.prompts import PromptError, load
from space_centre_agent.xai_client import DEFAULT_MODEL, MissingApiKeyError, XaiClient


def require_xai_api_key(*, offline: bool) -> None:
    if offline:
        return
    # Constructing the client is the start-time check used in production.
    XaiClient.from_env(offline=False)


def require_service_token(*, dry_run: bool, offline: bool) -> None:
    if dry_run or offline:
        return
    InternalApiClient.from_env(dry_run=False)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="agent")
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Skip xAI (no XAI_API_KEY required). Still loads packaged prompts.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Log intended /v1/internal writes; do not POST. No SC_SERVICE_TOKEN required.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        require_xai_api_key(offline=args.offline)
        require_service_token(dry_run=args.dry_run, offline=args.offline)
        prompt = load("summarize_launch@active")
    except MissingApiKeyError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except MissingServiceTokenError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except PromptError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    # --offline must not demand SC_SERVICE_TOKEN; dry_run on the client only skips POSTs.
    with InternalApiClient.from_env(dry_run=args.dry_run or args.offline) as api:
        payload = {
            "ok": True,
            "offline": args.offline,
            "dry_run": args.dry_run,
            "tag": prompt.tag,
            "prompt_hash": prompt.prompt_hash,
            "model": DEFAULT_MODEL,
            "api_base": api.base_url,
        }
        if args.offline:
            print(json.dumps(payload))
            return 0

        with XaiClient.from_env(offline=False) as client:
            payload["model"] = client.model
            print(json.dumps(payload))
    return 0
