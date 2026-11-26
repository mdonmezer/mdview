import type { Bar } from '../types';
import type { Series } from './ta';

export type ParamValue = number | string | boolean;

export interface ParamSpec {
  key: string;
  label: string;
  type: 'number' | 'select' | 'boolean' | 'source';
  default: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

export interface PlotSpec {
  key: string;
  label: string;
  type: 'line' | 'histogram' | 'area';
  color: string;
  lineWidth?: number;
  lineStyle?: 0 | 1 | 2 | 3; // solid, dotted, dashed, large dashed
  /** per-bar color override output key (e.g. histogram up/down colors) */
  colorKey?: string;
}

export interface FillSpec {
  key: string;
  label: string;
  from: string; // plot key
  to: string; // plot key
  color: string; // rgba
}

export interface LevelSpec {
  value: number;
  color: string;
}

export interface ComputeContext {
  tf: string;
  /** Bars of other timeframes (requested via `requires`), already loaded. */
  htf: Record<string, Bar[]>;
}

export interface IndicatorResult {
  [plotKey: string]: Series | string[];
}

export interface IndicatorDefinition {
  id: string;
  name: string;
  shortName: string;
  category: 'Özel' | 'Trend' | 'Momentum' | 'Volatilite' | 'Hacim' | 'Kullanıcı';
  overlay: boolean;
  description?: string;
  params: ParamSpec[];
  plots: PlotSpec[];
  fills?: FillSpec[];
  levels?: LevelSpec[];
  /** Extra timeframes this indicator needs (e.g. MRC MTF uses getAutoMtfTfs(tf) or 1d / 1w). */
  requires?: (params: Record<string, ParamValue>, tf?: string) => string[];
  compute(bars: Bar[], params: Record<string, ParamValue>, ctx: ComputeContext): IndicatorResult;
}
