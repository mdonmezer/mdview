export interface Bar {
  time: number; // UTC epoch seconds (D/W/M bars: 00:00 UTC of the Istanbul date)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type ChartType = 'candles' | 'bars' | 'line' | 'area' | 'heikin';

export type DrawingType = 'trend' | 'ray' | 'hline' | 'vline' | 'fib' | 'channel' | 'rect';

export interface DrawPoint {
  time: number;
  price: number;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: DrawPoint[];
  color: string;
}

export interface PlotStyle {
  color: string;
  lineWidth: number;
  visible: boolean;
}

export interface IndicatorInstance {
  uid: string;
  defId: string;
  params: Record<string, number | string | boolean>;
  styles: Record<string, PlotStyle>;
  fills: Record<string, string>;
  visible: boolean;
}

export interface CustomIndicatorSource {
  id: string;
  code: string;
}

export interface Template {
  name: string;
  indicators: IndicatorInstance[];
}

export interface AppState {
  version: 1;
  symbol: string;
  tf: string;
  chartType: ChartType;
  provider: string | null; // null = automatic (TradingView -> Yahoo)
  indicators: IndicatorInstance[];
  favorites: string[];
  recent: string[];
  drawings: Record<string, Drawing[]>; // per symbol
  templates: Template[];
  customIndicators: CustomIndicatorSource[];
  showVolume: boolean;
  updated: number;
}
