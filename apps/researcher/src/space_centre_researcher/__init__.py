"""Researcher CLI — ingest, sources, prompts. Does not open Postgres."""

from space_centre_researcher.adapters.base import RawRecord
from space_centre_researcher.adapters.jsr import JsrClient, normalize_jsr
from space_centre_researcher.adapters.ll2 import Ll2Client, normalize_ll2

__all__ = [
    "JsrClient",
    "Ll2Client",
    "RawRecord",
    "normalize_jsr",
    "normalize_ll2",
]
