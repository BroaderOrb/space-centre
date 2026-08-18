"""Hourly request pacing. Free LL2 is 15 req/hour; bursting that quota then waiting is worse."""

from __future__ import annotations

import time
from collections.abc import Callable


class HourlyRateLimiter:
    def __init__(
        self,
        max_per_hour: int = 15,
        *,
        sleep: Callable[[float], None] = time.sleep,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        if max_per_hour < 0:
            raise ValueError("max_per_hour must be >= 0")
        self.max_per_hour = max_per_hour
        self._sleep = sleep
        self._monotonic = monotonic
        self._window: list[float] = []
        self._last: float | None = None

    @property
    def min_interval(self) -> float:
        if self.max_per_hour <= 0:
            return 0.0
        return 3600.0 / self.max_per_hour

    def wait(self) -> None:
        if self.max_per_hour <= 0:
            return
        now = self._monotonic()
        horizon = now - 3600.0
        self._window = [stamp for stamp in self._window if stamp > horizon]
        delay = 0.0
        if self._last is not None:
            delay = max(delay, self.min_interval - (now - self._last))
        if len(self._window) >= self.max_per_hour:
            delay = max(delay, self._window[0] + 3600.0 - now)
        if delay > 0:
            self._sleep(delay)
            now = self._monotonic()
        self._window.append(now)
        self._last = now
