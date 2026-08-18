from __future__ import annotations

import json
from pathlib import Path

import pytest

from space_centre_agent.prompts import PromptError, PromptLibrary, parse_tag


def test_parse_tag_accepts_version_and_active() -> None:
    assert parse_tag("summarize_launch@v1") == ("summarize_launch", "v1")
    assert parse_tag("summarize_launch@active") == ("summarize_launch", "active")


def test_parse_tag_rejects_garbage() -> None:
    with pytest.raises(PromptError):
        parse_tag("summarize_launch")
    with pytest.raises(PromptError):
        parse_tag("summarize_launch@latest")


def test_load_summarize_launch_v1() -> None:
    prompt = PromptLibrary().load("summarize_launch@v1")
    assert prompt.tag == "summarize_launch@v1"
    assert prompt.version == "v1"
    assert "summarize_launch@v1" in prompt.body
    assert prompt.output_schema["required"] == ["body", "cited_source_ids", "needs_review"]
    assert len(prompt.prompt_hash) == 64
    assert prompt.prompt_hash == PromptLibrary().load("summarize_launch@v1").prompt_hash


def test_load_summarize_launch_active_is_v1() -> None:
    prompt = PromptLibrary().load("summarize_launch@active")
    assert prompt.tag == "summarize_launch@v1"


def test_active_is_frozen_at_library_init(tmp_path: Path) -> None:
    root = _write_prompt_tree(tmp_path, active="v1")
    library = PromptLibrary(root)
    _write_prompt_tree(tmp_path, active="v2")
    loaded = library.load("summarize_launch@active")
    assert loaded.tag == "summarize_launch@v1"
    assert "version one" in loaded.body
    explicit = library.load("summarize_launch@v2")
    assert explicit.tag == "summarize_launch@v2"


def test_unknown_prompt_name() -> None:
    with pytest.raises(PromptError, match="unknown prompt"):
        PromptLibrary().load("not_a_prompt@active")


def test_missing_version_files(tmp_path: Path) -> None:
    root = _write_prompt_tree(tmp_path, active="v1")
    (root / "summarize_launch" / "v9.md").unlink(missing_ok=True)
    with pytest.raises(PromptError, match="missing files"):
        PromptLibrary(root).load("summarize_launch@v9")


def _write_prompt_tree(root: Path, *, active: str) -> Path:
    name = "summarize_launch"
    directory = root / name
    directory.mkdir(parents=True, exist_ok=True)
    schema = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": True,
    }
    for version, label in (("v1", "version one"), ("v2", "version two")):
        (directory / f"{version}.md").write_text(f"# {name}@{version}\n{label}\n", encoding="utf-8")
        (directory / f"{version}.input.json").write_text(json.dumps(schema), encoding="utf-8")
        (directory / f"{version}.output.json").write_text(json.dumps(schema), encoding="utf-8")
    (root / "manifest.yaml").write_text(
        f"prompts:\n  {name}:\n    active: {active}\n",
        encoding="utf-8",
    )
    return root
