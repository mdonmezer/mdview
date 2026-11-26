"""Candle service: cache-first loading, incremental updates, provider fallback, resampling."""
from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pandas as pd

from . import storage
from .providers import DEFAULT_CHAIN, PROVIDERS, ProviderError
from .resample import normalize_daily_times, resample
from .timeframes import IST_TZ, get_tf

log = logging.getLogger(__name__)
_locks: dict[tuple, threading.Lock] = defaultdict(threading.Lock)

# How long cached data is considered fresh (seconds) before an incremental refresh.
FRESH_INTRADAY = 20
FRESH_DAILY = 60
FRESH_CLOSED = 30 * 60
# Overlap re-fetched on incremental updates so the last (still forming) bar gets corrected.
OVERLAP = {"1m": 1, "5m": 1, "15m": 2, "30m": 3, "1h": 5, "4h": 10, "1d": 10, "1w": 30, "1M": 70}


def market_open(now: datetime | None = None) -> bool:
    now = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(IST_TZ))
    if now.weekday() >= 5:
        return False
    m = now.hour * 60 + now.minute
    return 9 * 60 + 40 <= m <= 18 * 60 + 15


def _freshness(tf: str) -> int:
    if not market_open():
        return FRESH_CLOSED
    return FRESH_INTRADAY if get_tf(tf).intraday else FRESH_DAILY


def _ensure(provider_name: str, symbol: str, store_tf: str, force: bool = False) -> None:
    provider = PROVIDERS[provider_name]
    key = (provider_name, symbol, store_tf)
    with _locks[key]:
        fl = storage.get_fetch_log(provider_name, symbol, store_tf)
        if fl and not force and time.time() - fl[0] < _freshness(store_tf):
            return
        last = storage.last_time(provider_name, symbol, store_tf)
        start = None
        if fl and fl[1] and last is not None:
            start = datetime.fromtimestamp(last, timezone.utc) - timedelta(days=OVERLAP.get(store_tf, 2))
        df = provider.fetch(symbol, store_tf, start)
        if not get_tf(store_tf).intraday:
            df = normalize_daily_times(df)
        if df.empty and last is None:
            raise ProviderError(f"{provider_name}: {symbol} için veri yok")
        storage.upsert_candles(provider_name, symbol, store_tf, df)
        storage.set_fetch_log(provider_name, symbol, store_tf, full_done=True)


def get_candles(symbol: str, tf: str, provider: str | None = None, since: int | None = None,
                force: bool = False) -> dict:
    symbol = symbol.upper().strip()
    get_tf(tf)
    void_provider = provider
    del void_provider
    chain = DEFAULT_CHAIN
    errors = []
    for name in chain:
        if name not in PROVIDERS:
            errors.append(f"{name}: bilinmeyen kaynak")
            continue
        p = PROVIDERS[name]
        try:
            store_tf, needs = p.plan(tf)
            try:
                _ensure(name, symbol, store_tf, force)
            except ProviderError as e:
                # serve stale cache if we have it
                if storage.last_time(name, symbol, store_tf) is None:
                    raise
                errors.append(str(e))
            load_since = None
            if since is not None:
                # for derived bars we must reload a whole bucket
                load_since = since - (get_tf(tf).minutes * 60 if needs and get_tf(tf).intraday else 0)
                if needs and not get_tf(tf).intraday:
                    load_since = since - 40 * 86400
            df = storage.load_candles(name, symbol, store_tf, load_since)
            if needs:
                df = resample(df, tf)
            if since is not None:
                df = df[df["time"] >= since]
            return {
                "symbol": symbol, "tf": tf, "provider": name, "derived_from": store_tf if needs else None,
                "errors": errors, "market_open": market_open(),
                "bars": df.to_dict(orient="split")["data"],
            }
        except ProviderError as e:
            errors.append(str(e))
            log.warning("%s", e)
    raise ProviderError("; ".join(errors) or "veri alınamadı")
