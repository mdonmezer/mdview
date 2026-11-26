"""Data provider abstraction. Every provider returns a normalized OHLCV DataFrame:
columns time (UTC epoch seconds, int), open, high, low, close, volume.
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime

import pandas as pd

COLS = ["time", "open", "high", "low", "close", "volume"]


class ProviderError(Exception):
    pass


class Provider(ABC):
    name: str = ""
    label: str = ""
    # timeframe key -> provider specific interval string (only natively supported TFs)
    native: dict[str, str] = {}
    # timeframe key -> base timeframe key it is aggregated from
    derived: dict[str, str] = {}

    def plan(self, tf: str) -> tuple[str, bool]:
        """Return (storage tf, needs_resample)."""
        if tf in self.native:
            return tf, False
        if tf in self.derived:
            return self.derived[tf], True
        raise ProviderError(f"{self.name}: {tf} desteklenmiyor")

    @abstractmethod
    def fetch(self, symbol: str, tf: str, start: datetime | None) -> pd.DataFrame:
        """Fetch bars for a native tf. start=None => as much history as possible."""

    @staticmethod
    def empty() -> pd.DataFrame:
        return pd.DataFrame(columns=COLS)
