"""Load Researcher-owned prompt tags from packages/prompts.

Resolves ``name@active`` from manifest.yaml once per process, then freezes.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

TAG_RE = re.compile(r"^([a-z][a-z0-9_]*)@(active|v\d+)$")
_PROMPTS_ENV = "SC_PROMPTS_DIR"


class PromptError(LookupError):
    """Unknown tag, missing files, or unreadable manifest."""


@dataclass(frozen=True)
class Prompt:
    name: str
    version: str
    tag: str
    body: str
    input_schema: dict[str, Any]
    output_schema: dict[str, Any]
    prompt_hash: str

    @property
    def system(self) -> str:
        return self.body


def find_prompts_dir(start: Path | None = None) -> Path:
    env = os.environ.get(_PROMPTS_ENV)
    if env:
        path = Path(env)
        if not (path / "manifest.yaml").is_file():
            raise PromptError(f"{_PROMPTS_ENV} has no manifest.yaml: {path}")
        return path

    here = start or Path(__file__).resolve()
    for parent in [here, *here.parents]:
        candidate = parent / "packages" / "prompts"
        if (candidate / "manifest.yaml").is_file():
            return candidate
    raise PromptError("packages/prompts/manifest.yaml not found; set SC_PROMPTS_DIR")


def _read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PromptError(f"unreadable schema {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise PromptError(f"schema must be an object: {path}")
    return data


def parse_tag(tag: str) -> tuple[str, str]:
    match = TAG_RE.fullmatch(tag.strip())
    if not match:
        raise PromptError(f"invalid prompt tag {tag!r}; expected name@vN or name@active")
    return match.group(1), match.group(2)


class PromptLibrary:
    def __init__(self, root: Path | None = None) -> None:
        self.root = Path(root) if root is not None else find_prompts_dir()
        self._active = self._load_active_map(self.root / "manifest.yaml")

    @staticmethod
    def _load_active_map(manifest_path: Path) -> dict[str, str]:
        try:
            raw = yaml.safe_load(manifest_path.read_text(encoding="utf-8"))
        except (OSError, yaml.YAMLError) as exc:
            raise PromptError(f"unreadable manifest {manifest_path}: {exc}") from exc
        prompts = raw.get("prompts") if isinstance(raw, dict) else None
        if not isinstance(prompts, dict):
            raise PromptError(f"manifest missing prompts: {manifest_path}")
        active: dict[str, str] = {}
        for name, spec in prompts.items():
            if not isinstance(spec, dict) or not isinstance(spec.get("active"), str):
                raise PromptError(f"manifest entry {name!r} missing active version")
            active[str(name)] = spec["active"]
        return active

    def resolve(self, tag: str) -> tuple[str, str]:
        name, version = parse_tag(tag)
        if version == "active":
            if name not in self._active:
                raise PromptError(f"unknown prompt {name!r}")
            version = self._active[name]
        return name, version

    def load(self, tag: str) -> Prompt:
        name, version = self.resolve(tag)
        directory = self.root / name
        body_path = directory / f"{version}.md"
        input_path = directory / f"{version}.input.json"
        output_path = directory / f"{version}.output.json"
        missing = [p for p in (body_path, input_path, output_path) if not p.is_file()]
        if missing:
            raise PromptError(f"missing files for {name}@{version}: {missing[0]}")
        body = body_path.read_text(encoding="utf-8")
        return Prompt(
            name=name,
            version=version,
            tag=f"{name}@{version}",
            body=body,
            input_schema=_read_json(input_path),
            output_schema=_read_json(output_path),
            prompt_hash=hashlib.sha256(body.encode("utf-8")).hexdigest(),
        )


_LIBRARY: PromptLibrary | None = None


def reset_library() -> None:
    """Drop the process-frozen library. Tests only."""
    global _LIBRARY
    _LIBRARY = None


def library() -> PromptLibrary:
    global _LIBRARY
    if _LIBRARY is None:
        _LIBRARY = PromptLibrary()
    return _LIBRARY


def load(tag: str) -> Prompt:
    return library().load(tag)
