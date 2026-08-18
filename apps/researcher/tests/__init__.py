"""Make src + generated contracts importable without an editable install."""

from __future__ import annotations

import sys
from pathlib import Path

_APP = Path(__file__).resolve().parents[1]
_ROOT = _APP.parents[1]
for _path in (_APP / "src", _ROOT / "packages" / "contracts" / "gen" / "python"):
    _text = str(_path)
    if _text not in sys.path:
        sys.path.insert(0, _text)
