import type { AppState, Bar } from './types';

// Same origin in production (FastAPI serves the app). In dev, Vite proxies /api and /ws.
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

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(BASE + url, init);
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return r.json();
}

export const api = {
  candles: (symbol: string, tf: string, provider?: string | null, since?: number) => {
    const q = new URLSearchParams({ symbol, tf });
    if (provider) q.set('provider', provider);
    if (since) q.set('since', String(since));
    return json<CandleResponse>(`/api/candles?${q}`);
  },
  symbols: () => json<SymbolInfo[]>('/api/symbols'),
  getState: () => json<{ state: AppState | null; updated: number }>('/api/state'),
  putState: (s: AppState) =>
    json<{ updated: number }>('/api/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s),
    }),
};

/** Live bar updates over WebSocket with auto-reconnect. Returns a close function. */
export function subscribeLive(symbol: string, tf: string, provider: string | null,
  onBars: (r: CandleResponse) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | undefined;
  const connect = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ symbol, tf });
    if (provider) q.set('provider', provider);
    ws = new WebSocket(`${proto}://${location.host}/ws/live?${q}`);
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.type === 'bars') onBars(m);
    };
    ws.onclose = () => { if (!closed) timer = window.setTimeout(connect, 5000); };
  };
  connect();
  return () => { closed = true; window.clearTimeout(timer); ws?.close(); };
}
