import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
CONTRACTS = ROOT / "packages" / "contracts" / "gen" / "python"
SRC = ROOT / "apps" / "researcher" / "src"
for path in (SRC, CONTRACTS):
    text = str(path)
    if text not in sys.path:
        sys.path.insert(0, text)

FIXTURE_PAGE = Path(__file__).resolve().parent / "fixtures" / "ll2_launch_page.json"


@pytest.fixture
def ll2_page() -> dict:
    return json.loads(FIXTURE_PAGE.read_text(encoding="utf-8"))
