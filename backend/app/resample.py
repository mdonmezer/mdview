"""BIST-aware candle aggregation (e.g. 1h -> 2h/4h, 5m -> 15m/30m, 1d -> 1w/1M).

Intraday buckets are anchored at 09:00 Istanbul time, which reproduces TradingView's BIST
bars (4h => 09:00, 13:00, 17:00 ; 2h => 09:00, 11:00, ... ; 1h and below are clock aligned).
"""
from __future__ import annotations

import pandas as pd

from .timeframes import BUCKET_ANCHOR_MIN, IST_TZ, get_tf

AGG = {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
COLS = ["time", "open", "high", "low", "close", "volume"]


def _to_local(df: pd.DataFrame) -> pd.Series:
    return pd.to_datetime(df["time"], unit="s", utc=True).dt.tz_convert(IST_TZ)


def resample(df: pd.DataFrame, target: str) -> pd.DataFrame:
    """df columns: time(utc sec), open, high, low, close, volume. Returns same shape."""
    if df.empty:
        return df
    tf = get_tf(target)
    local = _to_local(df)
    work = df.copy()

    if tf.intraday:
        minutes = local.dt.hour * 60 + local.dt.minute
        offset = (minutes - BUCKET_ANCHOR_MIN).clip(lower=0)
        bucket = offset // tf.minutes
        day = local.dt.normalize()
        start_local = day + pd.to_timedelta(BUCKET_ANCHOR_MIN + bucket * tf.minutes, unit="m")
        work["key"] = (start_local - pd.Timestamp(0, tz="UTC")) // pd.Timedelta(seconds=1)
    elif target == "1d":
        work["key"] = _day_key(local)
    elif target == "1w":
        monday = local.dt.normalize() - pd.to_timedelta(local.dt.weekday, unit="D")
        work["key"] = _day_key(monday)
    elif target == "1M":
        first = local.dt.normalize() - pd.to_timedelta(local.dt.day - 1, unit="D")
        work["key"] = _day_key(first)
    else:
        raise ValueError(target)

    out = work.sort_values("time").groupby("key", sort=True).agg(AGG).reset_index()
    out = out.rename(columns={"key": "time"})
    out["time"] = out["time"].astype("int64")
    return out[COLS]


def _day_key(local_dates: pd.Series) -> pd.Series:
    """Calendar bars are keyed at 00:00 UTC of their local date (chart-friendly business day)."""
    d = local_dates.dt.tz_localize(None).dt.normalize()
    return (d - pd.Timestamp(0)) // pd.Timedelta(seconds=1)


def normalize_daily_times(df: pd.DataFrame) -> pd.DataFrame:
    """Map D/W/M bars from any provider to 00:00 UTC of their Istanbul-local date."""
    if df.empty:
        return df
    out = df.copy()
    out["time"] = _day_key(_to_local(df)).values
    return out.drop_duplicates("time", keep="last")
