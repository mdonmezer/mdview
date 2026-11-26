import { standaloneCandles, standaloneSymbols } from './standalone';
import type { AppState, Bar } from './types';

// Same origin in production (FastAPI serves the app). Falls back to standalone mode if no server is running.
const BASE = '';

export interface CandleResponse {
  symbol: string;
  tf: string;
  provider: string;
  derived_from: string | null;
  errors: string[];
  market_open: boolean;
  bars: [number, number, number, number, number, number][];
}

export interface SymbolInfo {
  symbol: string;
  name: string;
  type: string;
}

export const toBars = (r: CandleResponse): Bar[] =>
  r.bars.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));

const isFileOrStandalone = () => location.protocol === 'file:' || Boolean(window.__BIST_SEED__ && !location.port);

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  if (location.protocol === 'file:') throw new Error('standalone');
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 3500);
  try {
    const r = await fetch(BASE + url, { ...init, signal: ctrl.signal });
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).detail ?? msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    return await r.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export const api = {
  candles: async (symbol: string, tf: string, provider?: string | null, since?: number): Promise<CandleResponse> => {
    if (!isFileOrStandalone()) {
      try {
        const q = new URLSearchParams({ symbol, tf });
        if (provider) q.set('provider', provider);
        if (since) q.set('since', String(since));
        return await json<CandleResponse>(`/api/candles?${q}`);
      } catch {
        // Backend not running -> fall through to standalone
      }
    }
    return standaloneCandles(symbol, tf);
  },
  symbols: async (): Promise<SymbolInfo[]> => {
    if (!isFileOrStandalone()) {
      try {
        return await json<SymbolInfo[]>('/api/symbols');
      } catch {
        // fall through
      }
    }
    return standaloneSymbols();
  },
  getState: () => json<{ state: AppState | null; updated: number }>('/api/state'),
  putState: (s: AppState) =>
    json<{ updated: number }>('/api/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s),
    }),
};

/** Live bar updates over WebSocket with auto-reconnect. Returns a close function. */
export function subscribeLive(symbol: string, tf: string, provider: string | null,
  onBars: (r: CandleResponse) => void): () => void {
  if (location.protocol === 'file:' || !location.host) return () => undefined;
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | undefined;
  const connect = () => {
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const q = new URLSearchParams({ symbol, tf });
      if (provider) q.set('provider', provider);
      ws = new WebSocket(`${proto}://${location.host}/ws/live?${q}`);
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === 'bars') onBars(m);
      };
      ws.onclose = () => { if (!closed) timer = window.setTimeout(connect, 10000); };
    } catch { /* ignore in standalone mode */ }
  };
  connect();
  return () => { closed = true; window.clearTimeout(timer); ws?.close(); };
}
