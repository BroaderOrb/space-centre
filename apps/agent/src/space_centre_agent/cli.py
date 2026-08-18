"""Agent entrypoint. Daily pipeline is a later PR; this process still gates on XAI_API_KEY."""

from __future__ import annotations

import argparse
import json
import sys

from space_centre_agent.prompts import PromptError, load
from space_centre_agent.xai_client import DEFAULT_MODEL, MissingApiKeyError, XaiClient


def require_xai_api_key(*, offline: bool) -> None:
    if offline:
        return
    # Constructing the client is the start-time check used in production.
    XaiClient.from_env(offline=False)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="agent")
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Skip xAI (no XAI_API_KEY required). Still loads packaged prompts.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        require_xai_api_key(offline=args.offline)
        prompt = load("summarize_launch@active")
    except MissingApiKeyError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except PromptError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    if args.offline:
        print(
            json.dumps(
                {
                    "ok": True,
                    "offline": True,
                    "tag": prompt.tag,
                    "prompt_hash": prompt.prompt_hash,
                    "model": DEFAULT_MODEL,
                }
            )
        )
        return 0

    with XaiClient.from_env(offline=False) as client:
        print(
            json.dumps(
                {
                    "ok": True,
                    "offline": False,
                    "tag": prompt.tag,
                    "prompt_hash": prompt.prompt_hash,
                    "model": client.model,
                }
            )
        )
    return 0
