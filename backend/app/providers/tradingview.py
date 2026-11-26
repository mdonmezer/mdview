"""Direct TradingView WebSocket OHLCV provider for BIST instruments.

Uses TradingView's chart socket (`wss://data.tradingview.com/socket.io/websocket`).
Supports both:
 - Free guest mode (`unauthorized_user_token`, 15-minute delayed BIST data)
 - Real-time authenticated mode (when user provides a TradingView `sessionid` or `auth_token`
   from a TradingView account with the $2/mo BIST Real-Time Data subscription).
"""
from __future__ import annotations

import json
import os
import random
import re
import string
import threading
import time
from datetime import datetime, timezone

import httpx
import pandas as pd
import websocket

from .. import storage
from .base import COLS, Provider, ProviderError

WS_URL = "wss://data.tradingview.com/socket.io/websocket?type=chart"
ORIGIN = "https://www.tradingview.com"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
_tv_lock = threading.Lock()


def _resolve_token_from_session(session_id: str, session_sign: str = "") -> dict:
    cookies = f"sessionid={session_id.strip()}"
    if session_sign.strip():
        cookies += f"; sessionid_sign={session_sign.strip()}"
    r = httpx.get(
        "https://www.tradingview.com/",
        headers={"User-Agent": UA, "Cookie": cookies},
        follow_redirects=True,
        timeout=15,
    )
    r.raise_for_status()
    html = r.text
    m_tok = re.search(r'"auth_token"\s*:\s*"([^"]+)"', html)
    if not m_tok:
        raise ProviderError("TradingView sessionid geçersiz veya süresi dolmuş (auth_token bulunamadı).")
    m_user = re.search(r'"username"\s*:\s*"([^"]+)"', html)
    return {
        "auth_token": m_tok.group(1),
        "username": m_user.group(1) if m_user else "TradingView Kullanıcısı",
        "session_id": session_id.strip(),
        "session_sign": session_sign.strip(),
        "updated": time.time(),
    }


def get_tv_auth_status() -> dict:
    saved, _ = storage.kv_get("tv_auth")
    if isinstance(saved, dict) and saved.get("auth_token"):
        return {"realtime": True, "username": saved.get("username", "Aktif"), "mode": "TradingView Canlı Oturum"}
    env_tok = os.environ.get("TV_AUTH_TOKEN", "").strip()
    if env_tok:
        return {"realtime": True, "username": "ENV_TOKEN", "mode": "TradingView Canlı Token"}
    env_sess = os.environ.get("TV_SESSION_ID", "").strip()
    if env_sess:
        try:
            info = _resolve_token_from_session(env_sess, os.environ.get("TV_SESSION_SIGN", ""))
            storage.kv_set("tv_auth", info)
            return {"realtime": True, "username": info["username"], "mode": "TradingView Canlı Oturum"}
        except Exception:
            pass
    return {"realtime": False, "username": None, "mode": "Ücretsiz (15dk Gecikmeli)"}


def set_tv_session(session_id: str = "", session_sign: str = "", auth_token: str = "") -> dict:
    if not session_id.strip() and not auth_token.strip():
        storage.kv_set("tv_auth", {})
        return get_tv_auth_status()
    if auth_token.strip():
        info = {
            "auth_token": auth_token.strip(),
            "username": "Özel Token",
            "session_id": "",
            "session_sign": "",
            "updated": time.time(),
        }
    else:
        info = _resolve_token_from_session(session_id, session_sign)
    storage.kv_set("tv_auth", info)
    # Clear fetch_log so next candle request immediately fetches fresh real-time bars
    with storage.conn() as c:
        c.execute("DELETE FROM fetch_log")
    return get_tv_auth_status()


def _active_auth_token() -> str:
    saved, _ = storage.kv_get("tv_auth")
    if isinstance(saved, dict) and saved.get("auth_token"):
        # Refresh token from sessionid every 6 hours if session_id is stored
        if saved.get("session_id") and time.time() - saved.get("updated", 0) > 6 * 3600:
            try:
                fresh = _resolve_token_from_session(saved["session_id"], saved.get("session_sign", ""))
                storage.kv_set("tv_auth", fresh)
                return fresh["auth_token"]
            except Exception:
                pass
        return saved["auth_token"]
    env_tok = os.environ.get("TV_AUTH_TOKEN", "").strip()
    if env_tok:
        return env_tok
    return "unauthorized_user_token"


def _pkt(method: str, params: list) -> str:
    body = json.dumps({"m": method, "p": params}, separators=(",", ":"))
    return f"~m~{len(body)}~m~{body}"


def _bars_needed(tf: str, start: datetime | None) -> int:
    if start is None:
        return 7500
    days = max(1, int((datetime.now(timezone.utc) - start.astimezone(timezone.utc)).total_seconds() / 86400) + 2)
    mins = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60, "4h": 240,
            "1d": 1440, "1w": 10080, "1M": 43200}[tf]
    per_day = 540 if mins < 1440 else 1440
    return max(20, min(7500, int((days * per_day) / mins) + 10))


class TradingViewProvider(Provider):
    name = "tradingview"
    label = "TradingView"
    native = {
        "1m": "1", "5m": "5", "15m": "15", "30m": "30",
        "1h": "60", "4h": "240", "1d": "1D", "1w": "1W", "1M": "1M",
    }
    derived = {"2h": "1h"}

    def fetch(self, symbol: str, tf: str, start: datetime | None) -> pd.DataFrame:
        last_err: Exception | None = None
        for attempt in range(2):
            try:
                with _tv_lock:
                    return self._fetch_once(symbol, tf, start)
            except ProviderError as e:
                last_err = e
                time.sleep(0.3 * (attempt + 1))
        raise last_err or ProviderError("tradingview: bağlantı hatası")

    def _fetch_once(self, symbol: str, tf: str, start: datetime | None) -> pd.DataFrame:
        tv_tf = self.native[tf]
        n_bars = _bars_needed(tf, start)
        cs = "cs_" + "".join(random.choices(string.ascii_lowercase + string.digits, k=12))
        clean = symbol.upper().replace(".IS", "").strip()
        tv_sym = f"BIST:{clean}"
        rows: dict[int, tuple] = {}
        err: str | None = None
        token = _active_auth_token()

        ws = None
        try:
            ws = websocket.create_connection(WS_URL, timeout=12, origin=ORIGIN)
            ws.send(_pkt("set_auth_token", [token]))
            ws.send(_pkt("chart_create_session", [cs, ""]))
            cfg = json.dumps({"symbol": tv_sym, "adjustment": "splits", "session": "regular"}, separators=(",", ":"))
            ws.send(_pkt("resolve_symbol", [cs, "ser_1", f"={cfg}"]))
            ws.send(_pkt("create_series", [cs, "$prices", "s1", "ser_1", tv_tf, n_bars, ""]))

            deadline = time.time() + 12
            done = False
            while time.time() < deadline and not done:
                raw = ws.recv()
                if not raw:
                    break
                for part in re.split(r"~m~\d+~m~", raw):
                    if not part:
                        continue
                    if part.startswith("~h~"):
                        ws.send(f"~m~{len(part)}~m~{part}")
                        continue
                    try:
                        msg = json.loads(part)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(msg, dict):
                        continue
                    m = msg.get("m")
                    p = msg.get("p") or []
                    if m == "timescale_update" and len(p) >= 2 and isinstance(p[1], dict):
                        for c in p[1].get("$prices", {}).get("s", []):
                            v = c.get("v") or []
                            if len(v) >= 5:
                                ts = int(v[0])
                                rows[ts] = (ts, float(v[1]), float(v[2]), float(v[3]), float(v[4]),
                                            float(v[5]) if len(v) >= 6 and v[5] is not None else 0.0)
                    elif m == "series_completed":
                        done = True
                    elif m in ("critical_error", "symbol_error"):
                        err = str(p)
                        done = True
        except Exception as e:
            raise ProviderError(f"tradingview: {e}") from e
        finally:
            if ws is not None:
                try:
                    ws.close()
                except Exception:
                    pass

        if not rows:
            # If user's saved auth_token expired, retry once with guest token so chart never breaks
            if token != "unauthorized_user_token":
                storage.kv_set("tv_auth", {})
                return self._fetch_once(symbol, tf, start)
            if err:
                raise ProviderError(f"tradingview: {err}")
            return self.empty()
        df = pd.DataFrame(sorted(rows.values()), columns=COLS)
        if start is not None:
            df = df[df["time"] >= int(start.timestamp())]
        return df.dropna(subset=["open", "high", "low", "close"])[COLS]
