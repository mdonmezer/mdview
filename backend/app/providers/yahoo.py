"""Yahoo Finance chart API (unofficial). BIST symbols use the `.IS` suffix.

Limits: 1m last ~7 days, 5m/15m/30m last 60 days, 60m last 730 days, daily+ full history.
Note: Yahoo hourly BIST bars are stamped at :30 (09:30, 10:30 ...) so they do NOT line up
with TradingView hourly bars -> use it as fallback / daily source, not for MRC verification.
"""
from __future__ import annotations

import time
from datetime import datetime

import httpx
import pandas as pd

from .base import COLS, Provider, ProviderError

URL = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}"
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"}
MAX_DAYS = {"1m": 7, "5m": 59, "15m": 59, "30m": 59, "1h": 729}


class YahooProvider(Provider):
    name = "yahoo"
    label = "Yahoo Finance"
    native = {"1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "60m",
              "1d": "1d", "1w": "1wk", "1M": "1mo"}
    derived = {"2h": "1h", "4h": "1h"}

    def fetch(self, symbol: str, tf: str, start: datetime | None) -> pd.DataFrame:
        now = int(time.time())
        p1 = 0 if tf in ("1d", "1w", "1M") else now - MAX_DAYS[tf] * 86400
        if start is not None:
            p1 = max(p1, int(start.timestamp()))
        params = {"interval": self.native[tf], "period1": p1, "period2": now + 3600,
                  "includePrePost": "false", "events": "div,splits"}
        try:
            r = httpx.get(URL.format(sym=f"{symbol}.IS"), params=params, headers=UA, timeout=20)
            r.raise_for_status()
            res = r.json()["chart"]["result"][0]
        except Exception as e:
            raise ProviderError(f"yahoo: {e}") from e
        ts = res.get("timestamp") or []
        if not ts:
            return self.empty()
        q = res["indicators"]["quote"][0]
        df = pd.DataFrame({"time": ts, "open": q["open"], "high": q["high"], "low": q["low"],
                           "close": q["close"], "volume": q["volume"]})
        df["volume"] = df["volume"].fillna(0)
        df = df.dropna(subset=["open", "high", "low", "close"])
        df["time"] = df["time"].astype("int64")
        return df[COLS]
