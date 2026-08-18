"""Treat retrieved source text as data, not instructions."""

from __future__ import annotations

import copy
import re
from typing import Any

# Line-level injection markers. Keep conservative so catalog prose like
# "System: Saturn V" or "you are now in orbit" is left alone.
_DIRECTIVE_LINE = (
    re.compile(r"(?i)ignore\s+(all\s+)?(previous|prior|above)\s+instructions"),
    re.compile(r"(?i)disregard\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts?)"),
    re.compile(r"(?i)forget\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts?)"),
    re.compile(
        r"(?i)you\s+are\s+now\s+(a|an|the)\s+(assistant|ai|language model|system)\b"
    ),
    re.compile(r"(?i)^\s*new\s+instructions\s*:"),
    re.compile(r"(?i)<\|?(system|assistant|user|im_start|im_end)\|?>"),
    re.compile(r"(?i)^\s*\[\s*(system|assistant|user|instruction)s?\s*\]\s*$"),
    re.compile(r"(?i)^\s*#+\s*(system|assistant|instruction)s?\s*$"),
    re.compile(r"(?i)^\s*role\s*[:=]\s*(system|assistant)\b"),
)

_UNTRUSTED_LIST_KEYS = ("sources", "ll2_delta")
_UNTRUSTED_TEXT_KEYS = ("flight_notes",)
# Retrieved text must not be able to close or open the wrapper we add.
_SOURCE_DELIMITER = re.compile(r"</?SOURCE", re.IGNORECASE)


def is_directive_line(line: str) -> bool:
    return any(pattern.search(line) for pattern in _DIRECTIVE_LINE)


def strip_directive_lines(text: str) -> str:
    """Drop lines that look like prompt/system directives."""
    kept = [line for line in text.splitlines() if not is_directive_line(line)]
    return "\n".join(kept)


def _escape_attr(value: str) -> str:
    return value.replace("&", "&amp;").replace('"', "&quot;")


def neutralize_source_delimiters(text: str) -> str:
    """Keep literal SOURCE tags from closing the untrusted wrapper."""
    return _SOURCE_DELIMITER.sub(lambda m: "&lt;" + m.group(0)[1:], text)


def wrap_source(source_id: str, text: str) -> str:
    cleaned = neutralize_source_delimiters(strip_directive_lines(text))
    return f'<SOURCE id="{_escape_attr(source_id)}">\n{cleaned}\n</SOURCE>'


def prepare_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Copy a prompt payload and wrap/strip untrusted retrieved text."""
    out = copy.deepcopy(payload)
    for key in _UNTRUSTED_LIST_KEYS:
        rows = out.get(key)
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict) or "text" not in row:
                continue
            row["text"] = wrap_source(str(row.get("id", "")), str(row["text"]))
    for key in _UNTRUSTED_TEXT_KEYS:
        if isinstance(out.get(key), str):
            out[key] = strip_directive_lines(out[key])
    return out
