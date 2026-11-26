import { standaloneCandles, standaloneSymbols } from './standalone';
import type { AppState, Bar } from './types';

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

export interface TvAuthStatus {
  realtime: boolean;
  username: string | null;
  mode: string;
}

export const toBars = (r: CandleResponse): Bar[] =>
  r.bars.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));

const isLocalFile = () => location.protocol === 'file:';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  if (isLocalFile()) throw new Error('standalone');
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 25000);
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
  candles: async (symbol: string, tf: string, since?: number): Promise<CandleResponse> => {
    if (isLocalFile()) return standaloneCandles(symbol, tf);
    const q = new URLSearchParams({ symbol, tf });
    if (since) q.set('since', String(since));
    return await json<CandleResponse>(`/api/candles?${q}`);
  },
  symbols: async (): Promise<SymbolInfo[]> => {
    if (!isLocalFile()) {
      try {
        const list = await json<SymbolInfo[]>('/api/symbols');
        if (list.length >= 100) return list;
      } catch {
        // use bundled 669 BIST symbol universe
      }
    }
    return standaloneSymbols();
  },
  tvAuthGet: () => json<TvAuthStatus>('/api/tv-auth'),
  tvAuthSet: (payload: { session_id?: string; session_sign?: string; auth_token?: string }) =>
    json<TvAuthStatus>('/api/tv-auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }),
  getState: () => json<{ state: AppState | null; updated: number }>('/api/state'),
  putState: (s: AppState) =>
    json<{ updated: number }>('/api/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s),
    }),
};

/** Live bar updates over WebSocket with auto-reconnect. Returns a close function. */
export function subscribeLive(symbol: string, tf: string,
  onBars: (r: CandleResponse) => void): () => void {
  if (isLocalFile() || !location.host) return () => undefined;
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | undefined;
  const connect = () => {
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const q = new URLSearchParams({ symbol, tf });
      ws = new WebSocket(`${proto}://${location.host}/ws/live?${q}`);
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === 'bars') onBars(m);
      };
      ws.onclose = () => { if (!closed) timer = window.setTimeout(connect, 10000); };
    } catch { /* ignore */ }
  };
  connect();
  return () => { closed = true; window.clearTimeout(timer); ws?.close(); };
}
