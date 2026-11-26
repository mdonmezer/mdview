/**
 * App state:
 *  - Saved immediately to per-device localStorage.
 *  - Shared workspace settings (favorites, indicators, drawings, templates, customIndicators)
 *    are synced to the backend (/api/state), while active viewing tab (symbol, tf, chartType)
 *    is independent per device so having MacBook and iPhone open simultaneously never conflicts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { getDefinition, newInstance } from './indicators/registry';
import type { AppState } from './types';

const KEY = 'bist-terminal-state-v2';

export function defaultState(): AppState {
  const mrcDef = getDefinition('mrc')!;
  return {
    version: 1,
    symbol: 'THYAO',
    tf: '1d',
    chartType: 'candles',
    provider: null,
    indicators: [newInstance(mrcDef)],
    favorites: ['THYAO', 'ASELS', 'GARAN', 'AKBNK', 'TUPRS', 'BIMAS', 'XU100'],
    recent: [],
    drawings: {},
    templates: [],
    customIndicators: [],
    showVolume: true,
    updated: 0,
  };
}

function loadLocal(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...defaultState(), ...parsed };
    }
  } catch { /* ignore */ }
  return defaultState();
}

export function useAppState() {
  const [state, setState] = useState<AppState>(loadLocal);
  const [synced, setSynced] = useState<'idle' | 'saving' | 'offline'>('idle');
  const timer = useRef<number | undefined>(undefined);
  const skipPush = useRef(true);

  // Initial pull: merge shared settings (favorites, indicators, drawings, templates) without hijacking local symbol/tf
  useEffect(() => {
    api.getState().then(({ state: remote }) => {
      const local = loadLocal();
      if (remote && remote.updated > local.updated) {
        skipPush.current = true;
        setState((prev) => ({
          ...defaultState(),
          ...remote,
          // Preserve this device's active symbol & timeframe if user already had one open
          symbol: local.updated > 0 ? prev.symbol : (remote.symbol ?? prev.symbol),
          tf: local.updated > 0 ? prev.tf : (remote.tf ?? prev.tf),
          chartType: local.updated > 0 ? prev.chartType : (remote.chartType ?? prev.chartType),
        }));
      }
    }).catch(() => setSynced('offline'));
  }, []);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
    if (skipPush.current) { skipPush.current = false; return; }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSynced('saving');
      api.putState(state).then(() => setSynced('idle')).catch(() => setSynced('offline'));
    }, 1000);
  }, [state]);

  const update = useCallback((patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch), updated: Date.now() / 1000 }));
  }, []);

  return { state, update, synced };
}
