/**
 * Offline local-file (`file://`) fallback using pre-bundled TradingView BIST data
 * and full 669 BIST symbol universe (`bist_symbols.json`).
 * Yahoo Finance is completely removed so data never diverges from TradingView.
 */
import type { CandleResponse, SymbolInfo } from './api';
import BIST_SYMBOLS from './bist_symbols.json';

type RawBar = [number, number, number, number, number, number];

interface SeedBundle {
  symbols: SymbolInfo[];
  candles: Record<string, Record<string, RawBar[]>>;
}

declare global {
  interface Window {
    __BIST_SEED__?: SeedBundle;
  }
}

const DEFAULT_SYMBOLS: SymbolInfo[] = BIST_SYMBOLS as SymbolInfo[];

export function standaloneSymbols(): SymbolInfo[] {
  return DEFAULT_SYMBOLS;
}

/** BIST 09:00 Istanbul (UTC+3) session-anchored resampler in TypeScript. */
export function resampleRaw(bars: RawBar[], target: string): RawBar[] {
  if (!bars.length) return [];
  const IST = 3 * 3600;
  const ANCHOR = 9 * 3600;
  const tfMins: Record<string, number> = { '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240 };
  const bucketKey = (utcSec: number): number => {
    const local = utcSec + IST;
    const dayStartLocal = Math.floor(local / 86400) * 86400;
    if (target in tfMins) {
      const dur = tfMins[target] * 60;
      const off = Math.max(0, local - dayStartLocal - ANCHOR);
      const b = Math.floor(off / dur);
      return dayStartLocal + ANCHOR + b * dur - IST;
    }
    const d = new Date(local * 1000);
    if (target === '1d') {
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
    }
    if (target === '1w') {
      const dow = (d.getUTCDay() + 6) % 7;
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 1000;
    }
    if (target === '1M') {
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    }
    return utcSec;
  };

  const map = new Map<number, RawBar>();
  for (const [t, o, h, l, c, v] of bars) {
    const k = bucketKey(t);
    const cur = map.get(k);
    if (!cur) map.set(k, [k, o, h, l, c, v]);
    else {
      cur[2] = Math.max(cur[2], h);
      cur[3] = Math.min(cur[3], l);
      cur[4] = c;
      cur[5] += v;
    }
  }
  return [...map.values()].sort((a, b) => a[0] - b[0]);
}

export async function standaloneCandles(symbol: string, tf: string): Promise<CandleResponse> {
  const seed = window.__BIST_SEED__?.candles?.[symbol] ?? window.__BIST_SEED__?.candles?.THYAO ?? {};
  if (seed[tf]?.length) {
    return {
      symbol, tf, provider: 'tradingview-arşiv', derived_from: null,
      errors: [], market_open: false, bars: seed[tf],
    };
  }
  if (tf === '2h' && seed['1h']?.length) {
    return {
      symbol, tf, provider: 'tradingview-arşiv', derived_from: '1h',
      errors: [], market_open: false, bars: resampleRaw(seed['1h'], '2h'),
    };
  }
  if (tf === '1M' && (seed['1d']?.length || seed['1w']?.length)) {
    const base = seed['1d']?.length ? '1d' : '1w';
    return {
      symbol, tf, provider: 'tradingview-arşiv', derived_from: base,
      errors: [], market_open: false, bars: resampleRaw(seed[base], '1M'),
    };
  }
  const fallbackTf = seed['1h']?.length ? '1h' : '1d';
  const fallbackBars = seed[fallbackTf] ?? [];
  return {
    symbol, tf, provider: 'tradingview-arşiv', derived_from: fallbackTf,
    errors: [], market_open: false,
    bars: tf in { '2h': 1, '4h': 1, '1d': 1, '1w': 1, '1M': 1 } ? resampleRaw(fallbackBars, tf) : fallbackBars,
  };
}
