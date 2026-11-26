"""TradingView-sourced BIST data through the community `borsapy` library.

Not an official API: terms/limits can change at any time. Measured history depth
(THYAO, Nov 2026): 1m ~12 days, 5m ~2.5 months, 15m ~8 months, 30m ~2 years,
1h ~3 years, 4h since 2020, 1d/1w/1M since 2000. The local archive keeps growing
beyond these windows because we store every bar we receive.
"""
from __future__ import annotations

from datetime import datetime

import pandas as pd

from .base import COLS, Provider, ProviderError

try:
    import borsapy as bp
except Exception:  # pragma: no cover
    bp = None


class TradingViewProvider(Provider):
    name = "tradingview"
    label = "TradingView (borsapy)"
    native = {
        "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m",
        "1h": "1h", "4h": "4h", "1d": "1d", "1w": "1wk", "1M": "1mo",
    }
    derived = {"2h": "1h"}

    def fetch(self, symbol: str, tf: str, start: datetime | None) -> pd.DataFrame:
        if bp is None:
            raise ProviderError("borsapy kurulu değil")
        interval = self.native[tf]
        try:
            t = bp.Ticker(symbol)
            if start is None:
                if tf in ("1d", "1w", "1M"):
                    df = t.history(start="2000-01-01", interval=interval)
                else:
                    df = t.history(period="max", interval=interval)
            else:
                df = t.history(start=start.strftime("%Y-%m-%d"), interval=interval)
        except Exception as e:  # borsapy raises many types
            raise ProviderError(f"tradingview: {e}") from e
        if df is None or df.empty:
            return self.empty()
        df = df.rename(columns=str.lower)
        idx = pd.DatetimeIndex(df.index)
        if idx.tz is None:
            idx = idx.tz_localize("Europe/Istanbul")
        out = pd.DataFrame(
            {
                "time": idx.tz_convert("UTC").as_unit("s").asi8,
                "open": df["open"].values,
                "high": df["high"].values,
                "low": df["low"].values,
                "close": df["close"].values,
                "volume": df.get("volume", pd.Series(0, index=df.index)).fillna(0).values,
            }
        )
        return out.dropna(subset=["open", "high", "low", "close"])[COLS]
