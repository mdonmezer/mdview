"""BIST symbol universe (669 BIST stocks & indices bundled + daily TradingView scanner sync)."""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import httpx

from . import storage

log = logging.getLogger(__name__)
SCANNER = "https://scanner.tradingview.com/turkey/scan"
TTL = 24 * 3600
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Origin": "https://www.tradingview.com",
    "Referer": "https://www.tradingview.com/",
}
BUNDLED_PATH = Path(__file__).with_name("bist_symbols.json")


def _load_bundled() -> list[tuple[str, str, str]]:
    try:
        raw = json.loads(BUNDLED_PATH.read_text(encoding="utf-8"))
        return [(x["symbol"], x["name"], x.get("type", "stock")) for x in raw]
    except Exception:
        return [("THYAO", "Turk Hava Yollari", "stock"), ("XU100", "BIST 100 Endeksi", "index")]


BUNDLED = _load_bundled()


def _fetch_tradingview() -> list[tuple[str, str, str]]:
    body = {
        "columns": ["name", "description", "type", "subtype"],
        "filter": [{"left": "exchange", "operation": "equal", "right": "BIST"}],
        "range": [0, 5000],
        "sort": {"sortBy": "name", "sortOrder": "asc"},
    }
    r = httpx.post(SCANNER, json=body, headers=HEADERS, timeout=15)
    r.raise_for_status()
    out = []
    for row in r.json().get("data", []):
        name, desc, typ, sub = row["d"]
        if typ in ("stock", "dr", "fund", "index") or typ is None:
            out.append((name, desc or name, sub or typ or "stock"))
    return out


def get_symbols(force: bool = False) -> list[dict]:
    items, updated = storage.load_symbols()
    # Always ensure the full 669 bundled BIST symbols are present in SQLite
    if len(items) < len(BUNDLED):
        storage.save_symbols(BUNDLED)
        items, updated = storage.load_symbols()
    if items and not force and time.time() - updated < TTL:
        return items
    try:
        fresh = _fetch_tradingview()
        if fresh:
            storage.save_symbols(BUNDLED + fresh)
            items, _ = storage.load_symbols()
    except Exception as e:
        log.warning("Sembol listesi güncellenemedi (hazır 669 BIST listesi kullanılıyor): %s", e)
    return items
