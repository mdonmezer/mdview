/**
 * App state: persisted to localStorage instantly and synced to the backend (debounced),
 * so favorites, layouts, indicators and drawings are shared between MacBook and iPhone.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { getDefinition, newInstance } from './indicators/registry';
import type { AppState } from './types';

const KEY = 'bist-terminal-state';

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
    if (raw) return { ...defaultState(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return defaultState();
}

export function useAppState() {
  const [state, setState] = useState<AppState>(loadLocal);
  const [synced, setSynced] = useState<'idle' | 'saving' | 'offline'>('idle');
  const timer = useRef<number | undefined>(undefined);
  const skipPush = useRef(true);

  // initial pull: server wins if newer
  useEffect(() => {
    api.getState().then(({ state: remote }) => {
      if (remote && remote.updated > loadLocal().updated) {
        skipPush.current = true;
        setState({ ...defaultState(), ...remote });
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
    }, 800);
  }, [state]);

  const update = useCallback((patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch), updated: Date.now() / 1000 }));
  }, []);

  return { state, update, synced };
}
