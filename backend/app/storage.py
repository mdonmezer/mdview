"""Local SQLite store: OHLCV archive, fetch log, symbol list and synced UI state."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path

import pandas as pd

DATA_DIR = Path(os.environ.get("BIST_DATA_DIR", Path(__file__).resolve().parents[2] / "data"))
DB_PATH = DATA_DIR / "bist.sqlite"
_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS candles (
  provider TEXT NOT NULL, symbol TEXT NOT NULL, tf TEXT NOT NULL, time INTEGER NOT NULL,
  open REAL, high REAL, low REAL, close REAL, volume REAL,
  PRIMARY KEY (provider, symbol, tf, time)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fetch_log (
  provider TEXT NOT NULL, symbol TEXT NOT NULL, tf TEXT NOT NULL,
  last_fetch REAL NOT NULL, full_done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, symbol, tf)
);
CREATE TABLE IF NOT EXISTS symbols (
  symbol TEXT PRIMARY KEY, name TEXT, type TEXT, updated REAL
);
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated REAL NOT NULL
);
"""


def init() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with conn() as c:
        c.executescript(SCHEMA)
        c.execute("DELETE FROM candles WHERE provider != 'tradingview'")
        c.execute("DELETE FROM fetch_log WHERE provider != 'tradingview'")


@contextmanager
def conn():
    c = sqlite3.connect(DB_PATH, timeout=30)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA synchronous=NORMAL")
    try:
        yield c
        c.commit()
    finally:
        c.close()


# ---------------- candles ----------------
def upsert_candles(provider: str, symbol: str, tf: str, df: pd.DataFrame) -> int:
    if df.empty:
        return 0
    rows = [
        (provider, symbol, tf, int(r.time), float(r.open), float(r.high), float(r.low),
         float(r.close), float(r.volume))
        for r in df.itertuples(index=False)
    ]
    with _lock, conn() as c:
        c.executemany("INSERT OR REPLACE INTO candles VALUES (?,?,?,?,?,?,?,?,?)", rows)
    return len(rows)


def load_candles(provider: str, symbol: str, tf: str, since: int | None = None) -> pd.DataFrame:
    q = "SELECT time,open,high,low,close,volume FROM candles WHERE provider=? AND symbol=? AND tf=?"
    args: list = [provider, symbol, tf]
    if since is not None:
        q += " AND time>=?"
        args.append(since)
    q += " ORDER BY time"
    with conn() as c:
        return pd.read_sql_query(q, c, params=args)


def last_time(provider: str, symbol: str, tf: str) -> int | None:
    with conn() as c:
        r = c.execute("SELECT MAX(time) FROM candles WHERE provider=? AND symbol=? AND tf=?",
                      (provider, symbol, tf)).fetchone()
    return r[0] if r and r[0] is not None else None


def get_fetch_log(provider: str, symbol: str, tf: str) -> tuple[float, bool] | None:
    with conn() as c:
        r = c.execute("SELECT last_fetch, full_done FROM fetch_log WHERE provider=? AND symbol=? AND tf=?",
                      (provider, symbol, tf)).fetchone()
    return (r[0], bool(r[1])) if r else None


def set_fetch_log(provider: str, symbol: str, tf: str, full_done: bool) -> None:
    with _lock, conn() as c:
        c.execute("INSERT OR REPLACE INTO fetch_log VALUES (?,?,?,?,?)",
                  (provider, symbol, tf, time.time(), int(full_done)))


def archive_stats() -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT provider, symbol, tf, COUNT(*), MIN(time), MAX(time) FROM candles "
            "GROUP BY provider, symbol, tf ORDER BY symbol, provider, tf").fetchall()
    return [dict(provider=r[0], symbol=r[1], tf=r[2], bars=r[3], first=r[4], last=r[5]) for r in rows]


# ---------------- symbols ----------------
def save_symbols(items: list[tuple[str, str, str]]) -> None:
    now = time.time()
    with _lock, conn() as c:
        c.executemany("INSERT OR REPLACE INTO symbols VALUES (?,?,?,?)",
                      [(s, n, t, now) for s, n, t in items])


def load_symbols() -> tuple[list[dict], float]:
    with conn() as c:
        rows = c.execute("SELECT symbol, name, type, updated FROM symbols ORDER BY symbol").fetchall()
    updated = max((r[3] for r in rows), default=0.0)
    return [dict(symbol=r[0], name=r[1], type=r[2]) for r in rows], updated


# ---------------- kv (UI state synced between Mac and iPhone) ----------------
def kv_get(key: str):
    with conn() as c:
        r = c.execute("SELECT value, updated FROM kv WHERE key=?", (key,)).fetchone()
    return (json.loads(r[0]), r[1]) if r else (None, 0.0)


def kv_set(key: str, value) -> float:
    now = time.time()
    with _lock, conn() as c:
        c.execute("INSERT OR REPLACE INTO kv VALUES (?,?,?)", (key, json.dumps(value), now))
    return now
