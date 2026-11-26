"""BIST symbol universe. Primary: TradingView public scanner. Cached in SQLite for a day."""
from __future__ import annotations

import logging
import time

import httpx

from . import storage

log = logging.getLogger(__name__)
SCANNER = "https://scanner.tradingview.com/turkey/scan"
TTL = 24 * 3600

# Minimal fallback so the app works offline on first launch.
SEED = [
    ("AKBNK", "Akbank"), ("ASELS", "Aselsan"), ("BIMAS", "BIM Birlesik Magazalar"),
    ("EREGL", "Eregli Demir Celik"), ("FROTO", "Ford Otosan"), ("GARAN", "Garanti BBVA"),
    ("ISCTR", "Is Bankasi (C)"), ("KCHOL", "Koc Holding"), ("PGSUS", "Pegasus"),
    ("SAHOL", "Sabanci Holding"), ("SASA", "Sasa Polyester"), ("SISE", "Sisecam"),
    ("TCELL", "Turkcell"), ("THYAO", "Turk Hava Yollari"), ("TOASO", "Tofas"),
    ("TUPRS", "Tupras"), ("YKBNK", "Yapi Kredi"), ("XU100", "BIST 100 Endeksi"),
]


def _fetch_tradingview() -> list[tuple[str, str, str]]:
    body = {
        "columns": ["name", "description", "type", "subtype"],
        "filter": [{"left": "exchange", "operation": "equal", "right": "BIST"}],
        "range": [0, 5000],
        "sort": {"sortBy": "name", "sortOrder": "asc"},
    }
    r = httpx.post(SCANNER, json=body, timeout=20)
    r.raise_for_status()
    out = []
    for row in r.json().get("data", []):
        name, desc, typ, sub = row["d"]
        if typ in ("stock", "dr", "fund", "index") or typ is None:
            out.append((name, desc or name, sub or typ or "stock"))
    return out


def get_symbols(force: bool = False) -> list[dict]:
    items, updated = storage.load_symbols()
    if items and not force and time.time() - updated < TTL:
        return items
    try:
        fresh = _fetch_tradingview()
        idx = [("XU100", "BIST 100 Endeksi", "index"), ("XU030", "BIST 30 Endeksi", "index"),
               ("XBANK", "BIST Banka Endeksi", "index")]
        storage.save_symbols(fresh + idx)
        items, _ = storage.load_symbols()
    except Exception as e:  # network down -> keep cache / seed
        log.warning("Sembol listesi alınamadı: %s", e)
        if not items:
            storage.save_symbols([(s, n, "stock") for s, n in SEED])
            items, _ = storage.load_symbols()
    return items
