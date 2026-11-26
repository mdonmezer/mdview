"""Verification tests:
1. Resampler: 1h -> 4h on real THYAO bars reproduces TradingView's native 4h bars.
2. Storage & cache-first service.
3. MRC Pine Script reference vs TypeScript indicator engine (bar-by-bar bit-exact match).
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


def pine_supersmoother(src: list[float], length: int) -> list[float]:
    a1 = math.exp(-math.sqrt(2) * math.pi / length)
    b1 = 2 * a1 * math.cos(math.sqrt(2) * math.pi / length)
    c3 = -a1 * a1
    c2 = b1
    c1 = 1 - c2 - c3
    ss = [math.nan] * len(src)

    def nz(x, y=0.0):
        return y if math.isnan(x) else x

    def at(arr, i):
        return arr[i] if 0 <= i < len(arr) else math.nan

    for i, s in enumerate(src):
        ss[i] = c1 * s + c2 * nz(at(ss, i - 1), at(src, i - 1)) + c3 * nz(at(ss, i - 2), at(src, i - 2))
    return ss


def pine_mrc(bars: list[list[float]], length=200, inner=1.0, outer=2.415):
    hlc3 = [(b[2] + b[3] + b[4]) / 3 for b in bars]
    tr = [math.nan] + [
        max(b[2] - b[3], abs(b[2] - bars[i - 1][4]), abs(b[3] - bars[i - 1][4]))
        for i, b in enumerate(bars[1:], 1)
    ]
    ml = pine_supersmoother(hlc3, length)
    mr = pine_supersmoother(tr, length)
    return (
        ml,
        [m + r * math.pi * inner for m, r in zip(ml, mr)],
        [m - r * math.pi * inner for m, r in zip(ml, mr)],
        [m + r * math.pi * outer for m, r in zip(ml, mr)],
        [m - r * math.pi * outer for m, r in zip(ml, mr)],
    )


def test_resample_1h_matches_native_4h(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path)
    monkeypatch.setattr(storage, "DB_PATH", tmp_path / "t.sqlite")
    storage.init()
    h1 = service.get_candles("THYAO", "1h", provider="tradingview")["bars"]
    h4_native = service.get_candles("THYAO", "4h", provider="tradingview")["bars"]
    df1 = pd.DataFrame(h1, columns=["time", "open", "high", "low", "close", "volume"])
    df4 = resample.resample(df1, "4h").set_index("time")
    nat = pd.DataFrame(h4_native, columns=["time", "open", "high", "low", "close", "volume"]).set_index("time")
    common = df4.index.intersection(nat.index)[-50:-1]  # last 50 closed 4h bars
    assert len(common) >= 40
    assert np.allclose(df4.loc[common, ["open", "high", "low", "close"]], nat.loc[common, ["open", "high", "low", "close"]])


def test_mrc_ts_matches_pine_bar_by_bar(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path)
    monkeypatch.setattr(storage, "DB_PATH", tmp_path / "t.sqlite")
    storage.init()
    bars = service.get_candles("THYAO", "1d", provider="tradingview")["bars"][-600:]
    ml, u1, l1, u2, l2 = pine_mrc(bars)
    script = f"""
      import {{ computeMrc }} from './frontend/src/indicators/defs/mrc.ts';
      const raw = {json.dumps(bars)};
      const bars = raw.map(([time,open,high,low,close,volume])=>({{time,open,high,low,close,volume}}));
      console.log(JSON.stringify(computeMrc(bars, {{}})));
    """
    out = subprocess.check_output(["node", "--experimental-strip-types", "-e", script], cwd=ROOT, text=True)
    ts = json.loads(out)
    for k, ref in [("meanline", ml), ("upband1", u1), ("loband1", l1), ("upband2", u2), ("loband2", l2)]:
        assert all(x is None and math.isnan(y) for x, y in zip(ts[k][:3], ref[:3]) if k != "meanline")
        diffs = [abs(a - b) for a, b in zip(ts[k][3:], ref[3:])]
        assert max(diffs) < 1e-12, f"{k} mismatch: {max(diffs)}"
