/**
 * Zero-server standalone fallback:
 * When the FastAPI backend (/api/*) is not running (e.g. opened directly as a standalone
 * HTML file on MacBook/iPhone or inside an artifact preview), provides:
 *  1. Embedded real BIST OHLCV dataset (window.__BIST_SEED__) for instant offline rendering
 *  2. Live browser fetch via CORS-friendly Yahoo Finance endpoints for any of the 652 BIST stocks
 *  3. BIST 09:00-anchored resampling (1h -> 2h/4h, 1d -> 1w/1M) matching the Python resampler.
 */
import type { CandleResponse, SymbolInfo } from './api';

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

const DEFAULT_SYMBOLS: SymbolInfo[] = [
  { symbol: 'THYAO', name: 'Türk Hava Yolları', type: 'stock' },
  { symbol: 'ASELS', name: 'Aselsan', type: 'stock' },
  { symbol: 'GARAN', name: 'Garanti BBVA', type: 'stock' },
  { symbol: 'AKBNK', name: 'Akbank', type: 'stock' },
  { symbol: 'TUPRS', name: 'Tüpraş', type: 'stock' },
  { symbol: 'BIMAS', name: 'BİM Birleşik Mağazalar', type: 'stock' },
  { symbol: 'EREGL', name: 'Erdemir', type: 'stock' },
  { symbol: 'KCHOL', name: 'Koç Holding', type: 'stock' },
  { symbol: 'YKBNK', name: 'Yapı Kredi', type: 'stock' },
  { symbol: 'SISE', name: 'Şişecam', type: 'stock' },
  { symbol: 'FROTO', name: 'Ford Otosan', type: 'stock' },
  { symbol: 'PGSUS', name: 'Pegasus', type: 'stock' },
  { symbol: 'SAHOL', name: 'Sabancı Holding', type: 'stock' },
  { symbol: 'ISCTR', name: 'İş Bankası (C)', type: 'stock' },
  { symbol: 'TCELL', name: 'Turkcell', type: 'stock' },
  { symbol: 'TOASO', name: 'Tofaş', type: 'stock' },
  { symbol: 'SASA', name: 'Sasa Polyester', type: 'stock' },
  { symbol: 'XU100', name: 'BIST 100 Endeksi', type: 'index' },
];

export function standaloneSymbols(): SymbolInfo[] {
  return window.__BIST_SEED__?.symbols?.length ? window.__BIST_SEED__.symbols : DEFAULT_SYMBOLS;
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
      const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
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

async function tryBrowserYahoo(symbol: string, tf: string): Promise<RawBar[] | null> {
  const ivMap: Record<string, [string, string]> = {
    '1m': ['1m', '7d'], '5m': ['5m', '60d'], '15m': ['15m', '60d'], '30m': ['30m', '60d'],
    '1h': ['60m', '730d'], '2h': ['60m', '730d'], '4h': ['60m', '730d'],
    '1d': ['1d', '10y'], '1w': ['1wk', '10y'], '1M': ['1mo', '10y'],
  };
  const [iv, range] = ivMap[tf] ?? ['1d', '5y'];
  const ySym = symbol === 'XU100' ? 'XU100.IS' : `${symbol}.IS`;
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${iv}&range=${range}`;
  const urls = [
    `https://corsproxy.io/?${encodeURIComponent(target)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
  ];
  for (const u of urls) {
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 4500);
      const r = await fetch(u, { signal: ctrl.signal });
      window.clearTimeout(timer);
      if (!r.ok) continue;
      const j = await r.json();
      const res = j?.chart?.result?.[0];
      const ts: number[] = res?.timestamp ?? [];
      const q = res?.indicators?.quote?.[0];
      if (!ts.length || !q) continue;
      const out: RawBar[] = [];
      for (let i = 0; i < ts.length; i++) {
        if (q.open[i] == null || q.close[i] == null) continue;
        out.push([ts[i], q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] ?? 0]);
      }
      if (!out.length) continue;
      if (tf === '2h' || tf === '4h' || tf === '1d' || tf === '1w' || tf === '1M') {
        return resampleRaw(out, tf);
      }
      return out;
    } catch {
      // try next
    }
  }
  return null;
}

export async function standaloneCandles(symbol: string, tf: string): Promise<CandleResponse> {
  const seed = window.__BIST_SEED__?.candles?.[symbol];
  // 1. Direct match in embedded seed for this exact symbol
  if (seed?.[tf]?.length) {
    return {
      symbol, tf, provider: 'yerel-arşiv', derived_from: null,
      errors: [], market_open: false, bars: seed[tf],
    };
  }
  // 2. Resample from embedded seed for this exact symbol (2h from 1h, 1M from 1w/1d)
  if (tf === '2h' && seed?.['1h']?.length) {
    return {
      symbol, tf, provider: 'yerel-arşiv', derived_from: '1h',
      errors: [], market_open: false, bars: resampleRaw(seed['1h'], '2h'),
    };
  }
  if (tf === '1M' && (seed?.['1d']?.length || seed?.['1w']?.length)) {
    const base = seed['1d']?.length ? '1d' : '1w';
    return {
      symbol, tf, provider: 'yerel-arşiv', derived_from: base,
      errors: [], market_open: false, bars: resampleRaw(seed[base], '1M'),
    };
  }
  // 3. Try live browser fetch for any of the 652 BIST symbols
  const live = await tryBrowserYahoo(symbol, tf);
  if (live?.length) {
    return {
      symbol, tf, provider: 'yahoo-web', derived_from: null,
      errors: [], market_open: false, bars: live,
    };
  }
  // 4. Fallback to embedded seed if offline
  const fb = seed ?? window.__BIST_SEED__?.candles?.THYAO ?? {};
  const fallbackTf = fb['1h']?.length ? '1h' : '1d';
  const fallbackBars = fb[fallbackTf] ?? [];
  return {
    symbol, tf, provider: 'yerel-arşiv', derived_from: fallbackTf,
    errors: [], market_open: false,
    bars: tf in { '2h': 1, '4h': 1, '1d': 1, '1w': 1, '1M': 1 } ? resampleRaw(fallbackBars, tf) : fallbackBars,
  };
}
