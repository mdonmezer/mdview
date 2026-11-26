import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, subscribeLive, toBars, type CandleResponse, type SymbolInfo, type TvAuthStatus } from './api';
import ChartView, { type Tool } from './chart/ChartView';
import { CustomIndicatorEditor, IndicatorPicker, LiveDataModal, SettingsPanel, TemplatesDialog } from './components/IndicatorUI';
import MtfPanel from './components/MtfPanel';
import Sidebar from './components/Sidebar';
import { DrawToolbar, TIMEFRAMES, TopBar } from './components/Toolbars';
import { getDefinition, newInstance, syncCustom } from './indicators/registry';
import type { IndicatorResult } from './indicators/types';
import { useAppState } from './store';
import type { Bar } from './types';

function mergeBars(old: Bar[], incoming: Bar[]): Bar[] {
  if (!incoming.length) return old;
  if (!old.length) return [...incoming].sort((a, b) => a.time - b.time);
  const map = new Map(old.map((b) => [b.time, b]));
  let changed = false;
  for (const b of incoming) {
    const cur = map.get(b.time);
    if (
      !cur ||
      cur.close !== b.close ||
      cur.high !== b.high ||
      cur.low !== b.low ||
      cur.open !== b.open ||
      cur.volume !== b.volume
    ) {
      changed = true;
      map.set(b.time, b);
    }
  }
  if (!changed) return old;
  return [...map.values()].sort((a, b) => a.time - b.time);
}

export default function App() {
  const { state, update, synced } = useAppState();
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [bars, setBars] = useState<Bar[]>([]);
  const [htf, setHtf] = useState<Record<string, Bar[]>>({});
  const [status, setStatus] = useState('Yükleniyor…');
  const [tvAuth, setTvAuth] = useState<TvAuthStatus>({ realtime: false, username: null, mode: 'Ücretsiz (15dk Gecikmeli)' });
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [tool, setTool] = useState<Tool>('cursor');
  const [drawColor, setDrawColor] = useState('#2962ff');
  const [drawOpenMobile, setDrawOpenMobile] = useState(false);
  const [picker, setPicker] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => { syncCustom(state.customIndicators); }, [state.customIndicators]);
  useEffect(() => {
    api.symbols().then(setSymbols).catch(() => undefined);
    api.tvAuthGet().then(setTvAuth).catch(() => undefined);
  }, []);

  // Load main candles + subscribe to live updates (exclusively TradingView)
  useEffect(() => {
    let alive = true;
    setStatus('Yükleniyor…');
    api.candles(state.symbol, state.tf).then((r: CandleResponse) => {
      if (!alive) return;
      const b = toBars(r);
      setBars(b);
      const src = r.derived_from ? `TradingView (${r.derived_from}→${r.tf})` : 'TradingView';
      setStatus(`${src} · ${b.length} mum${r.market_open ? ' · Seans açık' : ''}`);
    }).catch((e: Error) => alive && setStatus('Hata: ' + e.message));

    const unsub = subscribeLive(state.symbol, state.tf, (r) => {
      if (alive) setBars((old) => mergeBars(old, toBars(r)));
    });
    return () => { alive = false; unsub(); };
  }, [state.symbol, state.tf, reloadTick]);

  // Clear old symbol's HTF bars immediately when symbol changes
  useEffect(() => {
    setHtf({});
  }, [state.symbol]);

  // Load extra timeframes required by active indicators (e.g. MRC Auto/Custom MTF)
  const requiredHtf = useMemo(() => {
    const s = new Set<string>();
    for (const inst of state.indicators) {
      if (!inst.visible) continue;
      const def = getDefinition(inst.defId);
      def?.requires?.(inst.params, state.tf).forEach((t) => { if (t !== state.tf) s.add(t); });
    }
    return [...s].sort().join(',');
  }, [state.indicators, state.tf]);

  useEffect(() => {
    if (!requiredHtf) { setHtf({}); return; }
    let alive = true;
    Promise.all(requiredHtf.split(',').map((t) => api.candles(state.symbol, t).then((r) => [t, toBars(r)] as const)))
      .then((entries) => alive && setHtf(Object.fromEntries(entries)))
      .catch(() => undefined);
    return () => { alive = false; };
  }, [state.symbol, requiredHtf, reloadTick]);

  // Indicator computation depends ONLY on bars + indicator configs (NOT htf)
  const results = useMemo(() => {
    const out: Record<string, IndicatorResult | { error: string }> = {};
    if (!bars.length) return out;
    for (const inst of state.indicators) {
      const def = getDefinition(inst.defId);
      if (!def) { out[inst.uid] = { error: 'Tanım bulunamadı' }; continue; }
      try { out[inst.uid] = def.compute(bars, inst.params, { tf: state.tf, htf: {} }); }
      catch (e) { out[inst.uid] = { error: (e as Error).message }; }
    }
    return out;
  }, [bars, state.indicators, state.tf]);

  const selectSymbol = useCallback((sym: string) => {
    update((s) => ({ symbol: sym, recent: [sym, ...s.recent.filter((x) => x !== sym)].slice(0, 25) }));
    setSideOpen(false);
  }, [update]);

  const intraday = useMemo(() => !['1d', '1w', '1M'].includes(state.tf), [state.tf]);
  void TIMEFRAMES;
  const editInst = state.indicators.find((i) => i.uid === editing);
  const mrcInst = state.indicators.find((i) => i.defId === 'mrc');

  return (
    <div className="app">
      <TopBar
        symbol={state.symbol} tf={state.tf} chartType={state.chartType}
        realtime={tvAuth.realtime}
        showVolume={state.showVolume} synced={synced}
        drawOpenMobile={drawOpenMobile}
        onToggleDrawMobile={() => setDrawOpenMobile((v) => !v)}
        onMenu={() => setSideOpen((o) => !o)}
        onTf={(tf) => update({ tf })}
        onChartType={(chartType) => update({ chartType })}
        onVolume={() => update((s) => ({ showVolume: !s.showVolume }))}
        onIndicators={() => setPicker(true)}
        onTemplates={() => setTemplatesOpen(true)}
        onLiveModal={() => setLiveModalOpen(true)}
        onRefresh={() => setReloadTick((n) => n + 1)}
      />
      <div className="body">
        {sideOpen && <div className="backdrop only-mobile" onClick={() => setSideOpen(false)} />}
        <Sidebar
          symbols={symbols} current={state.symbol} favorites={state.favorites} recent={state.recent}
          open={sideOpen} onClose={() => setSideOpen(false)} onSelect={selectSymbol}
          onToggleFav={(sym) => update((s) => ({
            favorites: s.favorites.includes(sym) ? s.favorites.filter((x) => x !== sym) : [...s.favorites, sym],
          }))}
        />
        <DrawToolbar
          tool={tool} onTool={(t) => { setTool(t); }}
          color={drawColor} onColor={setDrawColor}
          openMobile={drawOpenMobile}
          onClear={() => update((s) => ({ drawings: { ...s.drawings, [s.symbol]: [] } }))}
        />
        <main className="center">
          <ChartView
            bars={bars} tf={state.tf} intraday={intraday} symbol={state.symbol}
            chartType={state.chartType} showVolume={state.showVolume}
            indicators={state.indicators} results={results}
            drawings={state.drawings[state.symbol] ?? []} tool={tool} drawColor={drawColor}
            onDrawingsChange={(d) => update((s) => ({ drawings: { ...s.drawings, [s.symbol]: d } }))}
            onToolDone={() => setTool('cursor')}
            onEditIndicator={setEditing}
            onToggleIndicator={(uid) => update((s) => ({ indicators: s.indicators.map((i) => (i.uid === uid ? { ...i, visible: !i.visible } : i)) }))}
            onRemoveIndicator={(uid) => { update((s) => ({ indicators: s.indicators.filter((i) => i.uid !== uid) })); if (editing === uid) setEditing(null); }}
            status={status}
          />
          <MtfPanel mrcInst={mrcInst} currentTf={state.tf} bars={bars} htf={htf} />
        </main>
        {editInst && (
          <SettingsPanel
            inst={editInst}
            onChange={(next) => update((s) => ({ indicators: s.indicators.map((i) => (i.uid === next.uid ? next : i)) }))}
            onClose={() => setEditing(null)}
            onRemove={() => { update((s) => ({ indicators: s.indicators.filter((i) => i.uid !== editInst.uid) })); setEditing(null); }}
          />
        )}
      </div>
      {picker && (
        <IndicatorPicker
          onAdd={(id) => { const d = getDefinition(id); if (d) update((s) => ({ indicators: [...s.indicators, newInstance(d)] })); setPicker(false); }}
          onClose={() => setPicker(false)}
          onCustom={() => { setPicker(false); setCustomOpen(true); }}
        />
      )}
      {customOpen && (
        <CustomIndicatorEditor list={state.customIndicators}
          onSave={(customIndicators) => { syncCustom(customIndicators); update({ customIndicators }); }}
          onClose={() => setCustomOpen(false)} />
      )}
      {templatesOpen && (
        <TemplatesDialog templates={state.templates} current={state.indicators}
          onSave={(templates) => update({ templates })}
          onApply={(t) => { update({ indicators: t.indicators.map((i) => ({ ...i, uid: Math.random().toString(36).slice(2, 10) })) }); setTemplatesOpen(false); }}
          onClose={() => setTemplatesOpen(false)} />
      )}
      {liveModalOpen && (
        <LiveDataModal
          status={tvAuth}
          onSave={async (payload) => {
            const next = await api.tvAuthSet(payload);
            setTvAuth(next);
            setReloadTick((n) => n + 1);
          }}
          onClose={() => setLiveModalOpen(false)}
        />
      )}
    </div>
  );
}
