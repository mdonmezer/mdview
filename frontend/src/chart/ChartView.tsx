import {
  AreaSeries, BarSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries,
  LineStyle, createChart, type IChartApi, type ISeriesApi, type MouseEventParams, type SeriesType,
  type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getDefinition, instanceTitle } from '../indicators/registry';
import type { IndicatorResult } from '../indicators/types';
import type { Bar, ChartType, DrawPoint, Drawing, DrawingType, IndicatorInstance } from '../types';
import { fmtNum, fmtVol, makeFormatters } from './format';
import { BandFill, DrawingsLayer, TimeIndex, TOOL_POINTS } from './primitives';

export type Tool = 'cursor' | 'eraser' | DrawingType;

interface Props {
  bars: Bar[];
  tf: string;
  intraday: boolean;
  symbol: string;
  chartType: ChartType;
  showVolume: boolean;
  indicators: IndicatorInstance[];
  results: Record<string, IndicatorResult | { error: string }>;
  drawings: Drawing[];
  tool: Tool;
  drawColor: string;
  onDrawingsChange: (d: Drawing[]) => void;
  onToolDone: () => void;
  onEditIndicator: (uid: string) => void;
  onToggleIndicator: (uid: string) => void;
  onRemoveIndicator: (uid: string) => void;
  status: string;
}

const UP = '#26a69a';
const DOWN = '#ef5350';

function heikin(bars: Bar[]): Bar[] {
  const out: Bar[] = [];
  bars.forEach((b, i) => {
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = i ? (out[i - 1].open + out[i - 1].close) / 2 : (b.open + b.close) / 2;
    out.push({ ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) });
  });
  return out;
}

export default function ChartView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const indRef = useRef<{ series: ISeriesApi<SeriesType>[]; fills: { host: ISeriesApi<SeriesType>; prim: BandFill }[] }>({ series: [], fills: [] });
  const drawLayer = useRef<DrawingsLayer>(new DrawingsLayer(new TimeIndex([])));
  const [hover, setHover] = useState<number | null>(null);
  const [paneTops, setPaneTops] = useState<number[]>([0]);
  const [selected, setSelected] = useState<string | null>(null);
  const propsRef = useRef(p);
  propsRef.current = p;
  const lastKey = useRef('');

  // ---------- create chart once ----------
  useEffect(() => {
    const chart = createChart(box.current!, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#131722' }, textColor: '#b2b5be', fontSize: 11,
        panes: { separatorColor: '#2a2e39', separatorHoverColor: '#363a45', enableResize: true },
        attributionLogo: true,
      },
      grid: { vertLines: { color: '#1e222d' }, horzLines: { color: '#1e222d' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#2a2e39' },
      timeScale: { borderColor: '#2a2e39', rightOffset: 8, barSpacing: 7, minBarSpacing: 0.3 },
    });
    chartRef.current = chart;

    const onMove = (e: MouseEventParams<Time>) => {
      const idx = e.logical !== undefined && e.point ? Math.round(e.logical) : null;
      const n = propsRef.current.bars.length;
      setHover(idx !== null && idx >= 0 && idx < n ? idx : null);
      const dl = drawLayer.current;
      if (dl.draft && e.point && e.logical !== undefined && mainRef.current) {
        const price = mainRef.current.coordinateToPrice(e.point.y);
        if (price !== null) { dl.draft.hover = { time: dl.index.toTime(e.logical), price }; dl.update(); }
      }
    };
    const onClick = (e: MouseEventParams<Time>) => {
      const P = propsRef.current;
      const dl = drawLayer.current;
      if (!e.point || e.logical === undefined || !mainRef.current) return;
      if (P.tool === 'cursor' || P.tool === 'eraser') {
        const id = dl.hit(e.point.x, e.point.y, box.current!.clientWidth);
        if (P.tool === 'eraser' && id) {
          P.onDrawingsChange(P.drawings.filter((d) => d.id !== id));
        } else {
          dl.selected = id; setSelected(id); dl.update();
        }
        return;
      }
      const price = mainRef.current.coordinateToPrice(e.point.y);
      if (price === null) return;
      const pt: DrawPoint = { time: dl.index.toTime(e.logical), price };
      if (!dl.draft) dl.draft = { type: P.tool, points: [], hover: null, color: P.drawColor };
      dl.draft.points.push(pt);
      if (dl.draft.points.length >= TOOL_POINTS[P.tool]) {
        const d: Drawing = { id: Math.random().toString(36).slice(2, 10), type: P.tool, points: dl.draft.points, color: P.drawColor };
        dl.draft = null;
        P.onDrawingsChange([...P.drawings, d]);
        P.onToolDone();
      }
      dl.update();
    };
    chart.subscribeCrosshairMove(onMove);
    chart.subscribeClick(onClick);
    const onKey = (ev: KeyboardEvent) => {
      const P = propsRef.current;
      const dl = drawLayer.current;
      if (ev.key === 'Escape') { dl.draft = null; dl.selected = null; setSelected(null); dl.update(); P.onToolDone(); }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && dl.selected && !(ev.target instanceof HTMLInputElement)) {
        P.onDrawingsChange(P.drawings.filter((d) => d.id !== dl.selected));
        dl.selected = null; setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); chart.remove(); chartRef.current = null; };
  }, []);

  // ---------- time formatting per timeframe ----------
  useEffect(() => {
    const f = makeFormatters(p.intraday);
    chartRef.current?.applyOptions({
      localization: { timeFormatter: f.timeFormatter, locale: 'tr-TR' },
      timeScale: { tickMarkFormatter: f.tickMarkFormatter, timeVisible: p.intraday, secondsVisible: false },
    });
  }, [p.intraday]);

  // ---------- main + volume series ----------
  useEffect(() => {
    const chart = chartRef.current!;
    if (mainRef.current) { mainRef.current.detachPrimitive(drawLayer.current); chart.removeSeries(mainRef.current); }
    const pf = { type: 'price' as const, precision: 2, minMove: 0.01 };
    let s: ISeriesApi<SeriesType>;
    switch (p.chartType) {
      case 'line': s = chart.addSeries(LineSeries, { color: '#2962ff', lineWidth: 2, priceFormat: pf }); break;
      case 'area': s = chart.addSeries(AreaSeries, { lineColor: '#2962ff', topColor: 'rgba(41,98,255,0.35)', bottomColor: 'rgba(41,98,255,0)', priceFormat: pf }); break;
      case 'bars': s = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, priceFormat: pf }); break;
      default: s = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceFormat: pf });
    }
    mainRef.current = s;
    s.attachPrimitive(drawLayer.current);
    lastKey.current = '';
    return () => undefined;
  }, [p.chartType]);

  useEffect(() => {
    const chart = chartRef.current!;
    if (p.showVolume && !volRef.current) {
      volRef.current = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    } else if (!p.showVolume && volRef.current) {
      chart.removeSeries(volRef.current); volRef.current = null;
    }
  }, [p.showVolume]);

  const shown = useMemo(() => (p.chartType === 'heikin' ? heikin(p.bars) : p.bars), [p.bars, p.chartType]);

  useEffect(() => {
    const s = mainRef.current;
    if (!s) return;
    const t = (b: Bar) => b.time as UTCTimestamp;
    if (p.chartType === 'line' || p.chartType === 'area') s.setData(shown.map((b) => ({ time: t(b), value: b.close })));
    else s.setData(shown.map((b) => ({ time: t(b), open: b.open, high: b.high, low: b.low, close: b.close })));
    volRef.current?.setData(p.bars.map((b) => ({ time: t(b), value: b.volume, color: b.close >= b.open ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)' })));
    drawLayer.current.index = new TimeIndex(p.bars);
    drawLayer.current.update();
    const key = `${p.symbol}|${p.tf}|${p.chartType}`;
    if (key !== lastKey.current && p.bars.length) {
      lastKey.current = key;
      const n = p.bars.length;
      chartRef.current!.timeScale().setVisibleLogicalRange({ from: n - 160, to: n + 8 });
    }
  }, [shown, p.bars, p.symbol, p.tf, p.chartType, p.showVolume]);

  // ---------- drawings ----------
  useEffect(() => { drawLayer.current.set(p.drawings); }, [p.drawings]);
  useEffect(() => {
    if (p.tool === 'cursor' || p.tool === 'eraser') { drawLayer.current.draft = null; drawLayer.current.update(); }
  }, [p.tool]);

  // ---------- indicators ----------
  useEffect(() => {
    const chart = chartRef.current!;
    const st = indRef.current;
    st.fills.forEach(({ host, prim }) => { try { host.detachPrimitive(prim); } catch { /* removed */ } });
    st.series.forEach((s) => chart.removeSeries(s));
    st.series = []; st.fills = [];
    const times = p.bars.map((b) => b.time as UTCTimestamp);
    let pane = 0;
    const heights: number[] = [];
    for (const inst of p.indicators) {
      const def = getDefinition(inst.defId);
      const res = p.results[inst.uid];
      if (!def || !res || 'error' in res || !inst.visible) continue;
      const paneIndex = def.overlay ? 0 : ++pane;
      const byKey: Record<string, ISeriesApi<SeriesType>> = {};
      for (const plot of def.plots) {
        const style = inst.styles[plot.key] ?? { color: plot.color, lineWidth: plot.lineWidth ?? 1, visible: true };
        const values = res[plot.key] as number[] | undefined;
        if (!values || !style.visible || values.every((v) => Number.isNaN(v))) continue;
        const colors = plot.colorKey ? (res[plot.colorKey] as string[]) : null;
        const common = { lastValueVisible: true, priceLineVisible: false, title: '', crosshairMarkerVisible: false };
        let s: ISeriesApi<SeriesType>;
        if (plot.type === 'histogram') s = chart.addSeries(HistogramSeries, { ...common, color: style.color }, paneIndex);
        else s = chart.addSeries(LineSeries, { ...common, color: style.color, lineWidth: style.lineWidth as 1, lineStyle: (plot.lineStyle ?? LineStyle.Solid) as LineStyle }, paneIndex);
        s.setData(values.map((v, i) => (Number.isNaN(v) ? { time: times[i] } : colors ? { time: times[i], value: v, color: colors[i] } : { time: times[i], value: v })));
        byKey[plot.key] = s;
        st.series.push(s);
      }
      for (const lv of def.levels ?? []) {
        const host = Object.values(byKey)[0];
        host?.createPriceLine({ price: lv.value, color: lv.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' });
      }
      for (const f of def.fills ?? []) {
        const host = byKey[f.from] ?? byKey[f.to];
        const top = res[f.from] as number[] | undefined;
        const bot = res[f.to] as number[] | undefined;
        if (!host || !top || !bot) continue;
        const prim = new BandFill(p.bars.map((b) => b.time), top, bot, inst.fills[f.key] ?? f.color);
        host.attachPrimitive(prim);
        st.fills.push({ host, prim });
      }
      if (paneIndex > 0) heights[paneIndex] = 130;
    }
    // remove panes left empty, then size sub-panes
    const panes = chart.panes();
    for (let i = panes.length - 1; i > pane; i--) chart.removePane(i);
    chart.panes().forEach((pn, i) => { if (i > 0) pn.setHeight(heights[i] ?? 130); });
    requestAnimationFrame(() => {
      const tops: number[] = [];
      let acc = 0;
      chart.panes().forEach((pn) => { tops.push(acc); acc += pn.getHeight() + 1; });
      setPaneTops(tops);
    });
  }, [p.indicators, p.results, p.bars]);

  // ---------- legend ----------
  const idx = hover ?? p.bars.length - 1;
  const bar = p.bars[idx];
  const prev = p.bars[idx - 1];
  const chg = bar && prev ? ((bar.close - prev.close) / prev.close) * 100 : NaN;
  let sub = 0;

  return (
    <div className="chart-wrap">
      <div ref={box} className={`chart-box tool-${p.tool}`} />
      <div className="legend" style={{ top: 4 }}>
        <div className="legend-main">
          <b>{p.symbol}</b> <span className="muted">· {p.tf} · {p.status}</span>
          {bar && (
            <span className={chg >= 0 ? 'up' : 'down'}>
              {' '}A <i>{fmtNum(bar.open)}</i> Y <i>{fmtNum(bar.high)}</i> D <i>{fmtNum(bar.low)}</i> K <i>{fmtNum(bar.close)}</i>{' '}
              {Number.isFinite(chg) && `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`} <span className="muted">Hac {fmtVol(bar.volume)}</span>
            </span>
          )}
        </div>
        {p.indicators.map((inst) => {
          const def = getDefinition(inst.defId);
          if (!def?.overlay) return null;
          return <LegendRow key={inst.uid} inst={inst} res={p.results[inst.uid]} idx={idx} p={p} />;
        })}
      </div>
      {p.indicators.map((inst) => {
        const def = getDefinition(inst.defId);
        if (!def || def.overlay || !inst.visible) return null;
        const top = paneTops[++sub];
        if (top === undefined) return null;
        return (
          <div key={inst.uid} className="legend" style={{ top: top + 4 }}>
            <LegendRow inst={inst} res={p.results[inst.uid]} idx={idx} p={p} />
          </div>
        );
      })}
      {p.indicators.filter((i) => !i.visible && !getDefinition(i.defId)?.overlay).length > 0 && (
        <div className="legend hidden-list">
          {p.indicators.filter((i) => !i.visible && !getDefinition(i.defId)?.overlay).map((inst) => (
            <LegendRow key={inst.uid} inst={inst} res={undefined} idx={idx} p={p} />
          ))}
        </div>
      )}
      {selected && (
        <button className="del-drawing" onClick={() => { p.onDrawingsChange(p.drawings.filter((d) => d.id !== selected)); setSelected(null); drawLayer.current.selected = null; }}>
          Çizimi sil
        </button>
      )}
    </div>
  );
}

function LegendRow({ inst, res, idx, p }: { inst: IndicatorInstance; res: Props['results'][string] | undefined; idx: number; p: Props }) {
  const def = getDefinition(inst.defId);
  if (!def) return null;
  const err = res && 'error' in res ? res.error : null;
  return (
    <div className={`legend-row ${inst.visible ? '' : 'off'}`}>
      <span className="ind-title" onClick={() => p.onEditIndicator(inst.uid)}>{instanceTitle(inst)}</span>
      {err && <span className="down"> ⚠ {err}</span>}
      {res && !err && inst.visible && def.plots.map((pl) => {
        const v = (res as IndicatorResult)[pl.key] as number[] | undefined;
        if (!v || !inst.styles[pl.key]?.visible || v.every((x) => Number.isNaN(x))) return null;
        return <i key={pl.key} style={{ color: inst.styles[pl.key]?.color ?? pl.color }}> {fmtNum(v[idx])}</i>;
      })}
      <span className="legend-btns">
        <button title="Göster/Gizle" onClick={() => p.onToggleIndicator(inst.uid)}>{inst.visible ? '◉' : '○'}</button>
        <button title="Ayarlar" onClick={() => p.onEditIndicator(inst.uid)}>⚙</button>
        <button title="Kaldır" onClick={() => p.onRemoveIndicator(inst.uid)}>✕</button>
      </span>
    </div>
  );
}
