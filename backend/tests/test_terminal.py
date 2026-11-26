"""Verification tests:
1. Resampler: 1h -> 4h on real THYAO bars reproduces TradingView's native 4h bars.
2. MRC Pine Script v4 reference (SuperSmoother + all 7 SAK_smoothing filters + condition codes)
   vs TypeScript indicator engine (bar-by-bar bit-exact match).
"""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

from app import resample, service, storage

ROOT = Path(__file__).resolve().parents[2]
PI = 2 * math.asin(1)


def nz(x: float, y: float = 0.0) -> float:
    return y if math.isnan(x) else x


def at(arr: list[float], i: int) -> float:
    return arr[i] if 0 <= i < len(arr) else math.nan


def pine_supersmoother(src: list[float], length: int) -> list[float]:
    s_a1 = math.exp(-math.sqrt(2) * PI / length)
    s_b1 = 2 * s_a1 * math.cos(math.sqrt(2) * PI / length)
    s_c3 = -math.pow(s_a1, 2)
    s_c2 = s_b1
    s_c1 = 1 - s_c2 - s_c3
    ss = [math.nan] * len(src)
    for i, s in enumerate(src):
        ss[i] = s_c1 * s + s_c2 * nz(at(ss, i - 1), at(src, i - 1)) + s_c3 * nz(at(ss, i - 2), at(src, i - 2))
    return ss


def pine_sak_smoothing(typ: str, src: list[float], length: int) -> list[float]:
    c0, c1, b0, b1, b2, a1, a2 = 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0
    cycle = 2 * PI / length
    if typ == "Ehlers EMA":
        alpha = (math.cos(cycle) + math.sin(cycle) - 1) / math.cos(cycle)
        b0, a1 = alpha, 1 - alpha
    elif typ == "Gaussian":
        beta = 2.415 * (1 - math.cos(cycle))
        alpha = -beta + math.sqrt(beta * beta + 2 * beta)
        c0, a1, a2 = alpha * alpha, 2 * (1 - alpha), -(1 - alpha) * (1 - alpha)
    elif typ == "Butterworth":
        beta = 2.415 * (1 - math.cos(cycle))
        alpha = -beta + math.sqrt(beta * beta + 2 * beta)
        c0, b1, b2, a1, a2 = alpha * alpha / 4, 2.0, 1.0, 2 * (1 - alpha), -(1 - alpha) * (1 - alpha)
    elif typ == "BandStop":
        beta = math.cos(cycle)
        gamma = 1 / math.cos(cycle * 2 * 0.1)
        alpha = gamma - math.sqrt(gamma * gamma - 1)
        c0, b1, b2, a1, a2 = (1 + alpha) / 2, -2 * beta, 1.0, beta * (1 + alpha), -alpha
    elif typ == "SMA":
        c1, b0, a1 = 1 / length, 1 / length, 1.0
    elif typ == "EMA":
        alpha = 2 / (length + 1)
        b0, a1 = alpha, 1 - alpha
    elif typ == "RMA":
        alpha = 1 / length
        b0, a1 = alpha, 1 - alpha
    out = [math.nan] * len(src)
    for i, s in enumerate(src):
        out[i] = (
            c0 * (b0 * s + b1 * nz(at(src, i - 1)) + b2 * nz(at(src, i - 2)))
            + a1 * nz(at(out, i - 1))
            + a2 * nz(at(out, i - 2))
            - c1 * nz(at(src, i - length))
        )
    return out


def pine_mrc(bars: list[list[float]], typ="SuperSmoother", length=200, inner=1.0, outer=2.415):
    hlc3 = [(b[2] + b[3] + b[4]) / 3 for b in bars]
    tr = [math.nan] + [
        max(b[2] - b[3], abs(b[2] - bars[i - 1][4]), abs(b[3] - bars[i - 1][4]))
        for i, b in enumerate(bars[1:], 1)
    ]
    mr = pine_supersmoother(tr, length)
    ml = pine_supersmoother(hlc3, length) if typ == "SuperSmoother" else pine_sak_smoothing(typ, hlc3, length)
    u1 = [m + r * PI * inner for m, r in zip(ml, mr)]
    l1 = [m - r * PI * inner for m, r in zip(ml, mr)]
    u2 = [m + r * PI * outer for m, r in zip(ml, mr)]
    l2 = [m - r * PI * outer for m, r in zip(ml, mr)]
    cond = []
    for i, b in enumerate(bars):
        c, h, lo = b[4], b[2], b[3]
        m, r, up2, lo2 = ml[i], mr[i], u2[i], l2[i]
        if math.isnan(m) or math.isnan(r):
            cond.append(0)
        elif c > m:
            u2_1, u2_9 = up2 + r * 2.0, up2 - r * 2.0
            cond.append(1 if u2_9 <= h < up2 else 2 if up2 <= h < u2_1 else 3 if h >= u2_1 else 4 if c <= m + r else 5)
        elif c < m:
            l2_1, l2_9 = lo2 - r * 2.0, lo2 + r * 2.0
            cond.append(-1 if lo2 < lo <= l2_9 else -2 if l2_1 < lo <= lo2 else -3 if lo <= l2_1 else -4 if c >= m + r else -5)
        else:
            cond.append(0)
    return ml, u1, l1, u2, l2, cond


def test_resample_1h_matches_native_4h(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path)
    monkeypatch.setattr(storage, "DB_PATH", tmp_path / "t.sqlite")
    storage.init()
    h1 = service.get_candles("THYAO", "1h", provider="tradingview")["bars"]
    h4_native = service.get_candles("THYAO", "4h", provider="tradingview")["bars"]
    df1 = pd.DataFrame(h1, columns=["time", "open", "high", "low", "close", "volume"])
    df4 = resample.resample(df1, "4h").set_index("time")
    nat = pd.DataFrame(h4_native, columns=["time", "open", "high", "low", "close", "volume"]).set_index("time")
    common = df4.index.intersection(nat.index)[-50:-1]
    assert len(common) >= 40
    assert np.allclose(df4.loc[common, ["open", "high", "low", "close"]], nat.loc[common, ["open", "high", "low", "close"]])


def test_mrc_ts_matches_pine_bar_by_bar(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path)
    monkeypatch.setattr(storage, "DB_PATH", tmp_path / "t.sqlite")
    storage.init()
    bars = service.get_candles("THYAO", "1d", provider="tradingview")["bars"][-500:]
    filters = ["SuperSmoother", "Ehlers EMA", "Gaussian", "Butterworth", "BandStop", "SMA", "EMA", "RMA"]
    script = f"""
      import {{ computeMrc }} from './frontend/src/indicators/defs/mrc.ts';
      const raw = {json.dumps(bars)};
      const bars = raw.map(([time,open,high,low,close,volume])=>({{time,open,high,low,close,volume}}));
      const filters = {json.dumps(filters)};
      const out = {{}};
      for (const f of filters) out[f] = computeMrc(bars, {{ filter: f }});
      console.log(JSON.stringify(out));
    """
    out = subprocess.check_output(["node", "--experimental-strip-types", "-e", script], cwd=ROOT, text=True)
    ts_all = json.loads(out)
    for f in filters:
        ml, u1, l1, u2, l2, cond = pine_mrc(bars, typ=f)
        ts = ts_all[f]
        for k, ref in [("meanline", ml), ("upband1", u1), ("loband1", l1), ("upband2", u2), ("loband2", l2)]:
            diffs = [abs(a - b) for a, b in zip(ts[k][3:], ref[3:])]
            assert max(diffs) < 1e-12, f"{f} {k} mismatch: {max(diffs)}"
        assert ts["condition"][3:] == cond[3:], f"{f} condition mismatch"
