import type { ChartType } from '../types';
import type { Tool } from '../chart/ChartView';

export const TIMEFRAMES = [
  ['1m', '1dk'], ['5m', '5dk'], ['15m', '15dk'], ['30m', '30dk'], ['1h', '1s'], ['2h', '2s'],
  ['4h', '4s'], ['1d', 'G'], ['1w', 'H'], ['1M', 'A'],
] as const;

const CHART_TYPES: [ChartType, string][] = [
  ['candles', 'Mum'], ['heikin', 'Heikin Ashi'], ['bars', 'Bar'], ['line', 'Çizgi'], ['area', 'Alan'],
];

interface TopProps {
  symbol: string;
  tf: string;
  chartType: ChartType;
  provider: string | null;
  showVolume: boolean;
  drawOpenMobile: boolean;
  onToggleDrawMobile: () => void;
  onMenu: () => void;
  onTf: (tf: string) => void;
  onChartType: (c: ChartType) => void;
  onProvider: (p: string | null) => void;
  onVolume: () => void;
  onIndicators: () => void;
  onTemplates: () => void;
  onRefresh: () => void;
  synced: string;
}

export function TopBar(p: TopProps) {
  return (
    <header className="topbar">
      <div className="top-row-main">
        <button className="only-mobile icon" onClick={p.onMenu} title="Hisse Listesi">☰</button>
        <button className="sym-btn" onClick={p.onMenu}>{p.symbol} ▾</button>
        <div className="tf-group hide-mobile">
          {TIMEFRAMES.map(([k, l]) => (
            <button key={k} className={p.tf === k ? 'on' : ''} onClick={() => p.onTf(k)}>{l}</button>
          ))}
        </div>
        <select value={p.chartType} onChange={(e) => p.onChartType(e.target.value as ChartType)}>
          {CHART_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button onClick={p.onIndicators}>ƒx <span className="hide-xs">İndikatör</span></button>
        <button className={`only-mobile icon ${p.drawOpenMobile ? 'on' : ''}`} onClick={p.onToggleDrawMobile} title="Çizim Araçları">✎</button>
        <button onClick={p.onTemplates} className="hide-mobile">Şablonlar</button>
        <button className={`hide-mobile ${p.showVolume ? 'on' : ''}`} onClick={p.onVolume}>Hacim</button>
        <span className="spacer" />
        <select className="hide-mobile" title="Veri kaynağı" value={p.provider ?? ''} onChange={(e) => p.onProvider(e.target.value || null)}>
          <option value="">Kaynak: Otomatik</option>
          <option value="tradingview">TradingView</option>
          <option value="yahoo">Yahoo</option>
        </select>
        <button className="icon" title="Yenile" onClick={p.onRefresh}>⟳</button>
        <span className={`sync ${p.synced}`} title={`Senkron: ${p.synced}`}>●</span>
      </div>
      <div className="tf-group-mobile only-mobile-flex">
        {TIMEFRAMES.map(([k, l]) => (
          <button key={k} className={p.tf === k ? 'on' : ''} onClick={() => p.onTf(k)}>{l}</button>
        ))}
      </div>
    </header>
  );
}

const TOOLS: [Tool, string, string][] = [
  ['cursor', '↖', 'İmleç / seç'],
  ['trend', '╱', 'Trend çizgisi'],
  ['ray', '↗', 'Işın'],
  ['hline', '―', 'Yatay çizgi'],
  ['vline', '│', 'Dikey çizgi'],
  ['channel', '▱', 'Paralel kanal (3 tık)'],
  ['fib', 'φ', 'Fibonacci düzeltme'],
  ['rect', '▭', 'Dikdörtgen'],
  ['eraser', '⌫', 'Silgi'],
];
const COLORS = ['#2962ff', '#f5a623', '#ef5350', '#26a69a', '#e040fb', '#ffffff'];

export function DrawToolbar(p: {
  tool: Tool;
  onTool: (t: Tool) => void;
  color: string;
  onColor: (c: string) => void;
  openMobile: boolean;
  onClear: () => void;
}) {
  return (
    <nav className={`drawbar ${p.openMobile ? 'open-mobile' : ''}`}>
      {TOOLS.map(([k, icon, title]) => (
        <button key={k} title={title} className={p.tool === k ? 'on' : ''} onClick={() => p.onTool(k)}>{icon}</button>
      ))}
      <div className="colors">
        {COLORS.map((c) => (
          <button key={c} title={c} className={`swatch ${p.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => p.onColor(c)} />
        ))}
      </div>
      <button title="Bu hissedeki tüm çizimleri sil" onClick={p.onClear}>🗑</button>
    </nav>
  );
}
