"""Write normalized drafts to stdout or apps/researcher/out/ (gitignored)."""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from space_centre_contracts import LaunchDraft

PACKAGE_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT_PATH = PACKAGE_ROOT / "out" / "ll2.json"


def default_out_path() -> Path:
    return DEFAULT_OUT_PATH


def envelope(drafts: list[LaunchDraft], *, generated_at: str | None = None) -> dict[str, Any]:
    stamp = generated_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "generated_at": stamp,
        "source": "ll2",
        "count": len(drafts),
        "items": drafts,
    }


def write_json(payload: dict[str, Any], out: Path | str) -> None:
    if str(out) == "-":
        json.dump(payload, sys.stdout, indent=2)
        sys.stdout.write("\n")
        return
    path = Path(out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
