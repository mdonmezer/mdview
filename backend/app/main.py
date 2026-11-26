"""FastAPI entrypoint: REST + WebSocket API and (in production) the built frontend."""
from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Body, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from . import storage, symbols
from .providers import DEFAULT_CHAIN, PROVIDERS, ProviderError, get_tv_auth_status, set_tv_session
from .service import get_candles, market_open
from .timeframes import TIMEFRAMES

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("bist")
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
ARCHIVE_TFS = ["1m", "5m", "15m", "1h"]


def _archiver(stop: threading.Event) -> None:
    """Keeps intraday history of favorites growing beyond provider windows (1m ≈ 12 days)."""
    while not stop.wait(15 * 60):
        if not market_open() and time.localtime().tm_min > 15:
            continue
        state, _ = storage.kv_get("state")
        favs = (state or {}).get("favorites", [])
        for sym in favs:
            for tf in ARCHIVE_TFS:
                try:
                    get_candles(sym, tf)
                except Exception as e:  # keep going
                    log.debug("arşiv %s %s: %s", sym, tf, e)


@asynccontextmanager
async def lifespan(app: FastAPI):
    storage.init()
    stop = threading.Event()
    if os.environ.get("BIST_ARCHIVER", "1") == "1":
        threading.Thread(target=_archiver, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="BIST Charting Terminal", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health():
    return {"ok": True, "market_open": market_open(), "tv_auth": get_tv_auth_status()}


@app.get("/api/tv-auth")
def tv_auth_get():
    return get_tv_auth_status()


@app.post("/api/tv-auth")
def tv_auth_set(payload: dict = Body(...)):
    try:
        return set_tv_session(
            session_id=str(payload.get("session_id", "")),
            session_sign=str(payload.get("session_sign", "")),
            auth_token=str(payload.get("auth_token", "")),
        )
    except ProviderError as e:
        raise HTTPException(400, str(e))


@app.get("/api/meta")
def meta():
    return {
        "timeframes": [dict(key=t.key, label=t.label, intraday=t.intraday) for t in TIMEFRAMES.values()],
        "providers": [dict(name=p.name, label=p.label, native=list(p.native), derived=p.derived)
                      for p in PROVIDERS.values()],
        "default_chain": DEFAULT_CHAIN,
        "tv_auth": get_tv_auth_status(),
    }


@app.get("/api/symbols")
def list_symbols(refresh: bool = False):
    return symbols.get_symbols(force=refresh)


@app.get("/api/candles")
def candles(symbol: str, tf: str = "1d", provider: Optional[str] = None,
            since: Optional[int] = None, refresh: bool = False):
    try:
        return get_candles(symbol, tf, provider, since, force=refresh)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except ProviderError as e:
        raise HTTPException(502, str(e))


@app.get("/api/archive")
def archive():
    return storage.archive_stats()


@app.get("/api/state")
def get_state():
    value, updated = storage.kv_get("state")
    return {"state": value, "updated": updated}


@app.put("/api/state")
def put_state(state: dict = Body(...)):
    return {"updated": storage.kv_set("state", state)}


@app.websocket("/ws/live")
async def live(ws: WebSocket, symbol: str = Query(...), tf: str = Query("1d"),
               provider: Optional[str] = Query(None)):
    """Pushes updated/new bars. Initial history is loaded via GET /api/candles, so wait before polling."""
    await ws.accept()
    last = None
    try:
        while True:
            await asyncio.sleep(15 if market_open() else 120)
            try:
                res = await run_in_threadpool(get_candles, symbol, tf, provider, last)
                if res["bars"]:
                    # Only send last 3 bars on live poll to keep payload tiny and fast
                    res["bars"] = res["bars"][-3:]
                    await ws.send_json({"type": "bars", **res})
                    last = res["bars"][-1][0]
            except Exception as e:
                await ws.send_json({"type": "error", "message": str(e)})
    except (WebSocketDisconnect, RuntimeError):
        return


# ---- production: serve built frontend (single port, reachable from iPhone) ----
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"])
    def spa(path: str):
        f = DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
