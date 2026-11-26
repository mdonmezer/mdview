"""Timeframe definitions and BIST session rules.

All timestamps in the system are UTC epoch seconds. BIST runs on Europe/Istanbul
(fixed UTC+3 since 2016). Opening auction 09:40-09:55, continuous trading 10:00-18:00,
closing auction until ~18:10.

Measured on TradingView BIST data (via borsapy): 1h bars are clock aligned (09:00 bar holds
the opening auction, 18:00 bar the closing auction) and 4h bars start at 09:00, 13:00, 17:00.
So intraday aggregation buckets are anchored at 09:00 local time.
"""
from __future__ import annotations

from dataclasses import dataclass

IST_TZ = "Europe/Istanbul"
BUCKET_ANCHOR_MIN = 9 * 60  # 09:00 local


@dataclass(frozen=True)
class Timeframe:
    key: str  # API key used by frontend
    minutes: int  # 0 for calendar-based (D/W/M)
    intraday: bool
    label: str


TIMEFRAMES: dict[str, Timeframe] = {
    tf.key: tf
    for tf in [
        Timeframe("1m", 1, True, "1dk"),
        Timeframe("5m", 5, True, "5dk"),
        Timeframe("15m", 15, True, "15dk"),
        Timeframe("30m", 30, True, "30dk"),
        Timeframe("1h", 60, True, "1s"),
        Timeframe("2h", 120, True, "2s"),
        Timeframe("4h", 240, True, "4s"),
        Timeframe("1d", 0, False, "G"),
        Timeframe("1w", 0, False, "H"),
        Timeframe("1M", 0, False, "A"),
    ]
}


def get_tf(key: str) -> Timeframe:
    if key not in TIMEFRAMES:
        raise ValueError(f"Bilinmeyen zaman dilimi: {key}")
    return TIMEFRAMES[key]
