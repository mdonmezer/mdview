/**
 * MRC — Mean Reversion Channel - MRI Variant
 * 1:1 port of ©fareidzulkifli's Pine Script v4 code provided by the user.
 */
import type { Bar } from '../../types.ts';
import * as ta from '../ta.ts';
import type { IndicatorDefinition, ParamValue } from '../types.ts';

export const MRC_FILTERS = [
  'SuperSmoother', 'Ehlers EMA', 'Gaussian', 'Butterworth', 'BandStop', 'SMA', 'EMA', 'RMA',
] as const;

export const MTF_LEVEL_OPTIONS = ['1m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w', '1M'] as const;

export interface MrcOutput {
  meanline: ta.Series;
  meanrange: ta.Series;
  upband1: ta.Series;
  loband1: ta.Series;
  upband2: ta.Series;
  loband2: ta.Series;
  condition: ta.Series;
}

/** Exact 1:1 port of `SAK_smoothing(_type, _src, _length)` from the user's Pine Script v4. */
export function sakSmoothing(type: string, src: ta.Series, len: number): ta.Series {
  const pi = 2 * Math.asin(1);
  let c0 = 1.0, c1 = 0.0, b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0;
  let alpha = 0.0, beta = 0.0, gamma = 0.0;
  const cycle = (2 * pi) / len;

  if (type === 'Ehlers EMA') {
    alpha = (Math.cos(cycle) + Math.sin(cycle) - 1) / Math.cos(cycle);
    b0 = alpha; a1 = 1 - alpha;
  }
  if (type === 'Gaussian') {
    beta = 2.415 * (1 - Math.cos(cycle));
    alpha = -beta + Math.sqrt(beta * beta + 2 * beta);
    c0 = alpha * alpha;
    a1 = 2 * (1 - alpha);
    a2 = -(1 - alpha) * (1 - alpha);
  }
  if (type === 'Butterworth') {
    beta = 2.415 * (1 - Math.cos(cycle));
    alpha = -beta + Math.sqrt(beta * beta + 2 * beta);
    c0 = (alpha * alpha) / 4;
    b1 = 2; b2 = 1;
    a1 = 2 * (1 - alpha);
    a2 = -(1 - alpha) * (1 - alpha);
  }
  if (type === 'BandStop') {
    beta = Math.cos(cycle);
    gamma = 1 / Math.cos(cycle * 2 * 0.1);
    alpha = gamma - Math.sqrt(gamma * gamma - 1);
    c0 = (1 + alpha) / 2;
    b1 = -2 * beta; b2 = 1;
    a1 = beta * (1 + alpha);
    a2 = -alpha;
  }
  if (type === 'SMA') {
    c1 = 1 / len; b0 = 1 / len; a1 = 1;
  }
  if (type === 'EMA') {
    alpha = 2 / (len + 1); b0 = alpha; a1 = 1 - alpha;
  }
  if (type === 'RMA') {
    alpha = 1 / len; b0 = alpha; a1 = 1 - alpha;
  }

  const out = new Array(src.length).fill(NaN);
  for (let i = 0; i < src.length; i++) {
    out[i] =
      c0 * (b0 * src[i] + b1 * ta.nz(ta.at(src, i - 1)) + b2 * ta.nz(ta.at(src, i - 2))) +
      a1 * ta.nz(ta.at(out, i - 1)) +
      a2 * ta.nz(ta.at(out, i - 2)) -
      c1 * ta.nz(ta.at(src, i - len));
  }
  return out;
}

/** Exact 1:1 port of `get_mrc()` from the user's Pine Script v4. */
export function computeMrc(bars: Bar[], p: Record<string, ParamValue>): MrcOutput {
  const pi = 2 * Math.asin(1);
  const src = ta.source(bars, String(p.source ?? 'hlc3'));
  const len = Number(p.length ?? 200);
  const type = String(p.filter ?? 'SuperSmoother');
  const mult = pi * Number(p.innermult ?? 1.0);
  const mult2 = pi * Number(p.outermult ?? 2.415);

  const meanrange = ta.supersmoother(ta.tr(bars, false), len);
  const meanline = type === 'SuperSmoother' ? ta.supersmoother(src, len) : sakSmoothing(type, src, len);

  const upband1 = meanline.map((m, i) => m + meanrange[i] * mult);
  const loband1 = meanline.map((m, i) => m - meanrange[i] * mult);
  const upband2 = meanline.map((m, i) => m + meanrange[i] * mult2);
  const loband2 = meanline.map((m, i) => m - meanrange[i] * mult2);
  const condition = bars.map((b, i) => mrcCondition(b, meanline[i], meanrange[i], upband2[i], loband2[i]));
  return { meanline, meanrange, upband1, loband1, upband2, loband2, condition };
}

/** Exact 1:1 port of `-- Check Condition` in `get_mrc()` (gradsize = 0.5). */
export function mrcCondition(b: Bar, v_meanline: number, v_meanrange: number, v_upband2: number, v_loband2: number): number {
  if (ta.isNa(v_meanline) || ta.isNa(v_meanrange)) return 0;
  const gradsize = 0.5;
  let v_condition = 0;
  if (b.close > v_meanline) {
    const v_upband2_1 = v_upband2 + v_meanrange * gradsize * 4;
    const v_upband2_9 = v_upband2 + v_meanrange * gradsize * -4;
    if (b.high >= v_upband2_9 && b.high < v_upband2) v_condition = 1;
    else if (b.high >= v_upband2 && b.high < v_upband2_1) v_condition = 2;
    else if (b.high >= v_upband2_1) v_condition = 3;
    else if (b.close <= v_meanline + v_meanrange) v_condition = 4;
    else v_condition = 5;
  }
  if (b.close < v_meanline) {
    const v_loband2_1 = v_loband2 - v_meanrange * gradsize * 4;
    const v_loband2_9 = v_loband2 - v_meanrange * gradsize * -4;
    if (b.low <= v_loband2_9 && b.low > v_loband2) v_condition = -1;
    else if (b.low <= v_loband2 && b.low > v_loband2_1) v_condition = -2;
    else if (b.low <= v_loband2_1) v_condition = -3;
    else if (b.close >= v_meanline + v_meanrange) v_condition = -4;
    else v_condition = -5;
  }
  return v_condition;
}

/** Exact 1:1 port of `f_resInMinutes()` and `get_tf(_lvl)` from the user's Pine Script v4. */
const RES_MINUTES: Record<string, number> = {
  '1m': 1, '5m': 5, '15m': 15, '30m': 30,
  '1h': 60, '2h': 120, '4h': 240,
  '1d': 1440, '1w': 10080, '1M': 60 * 24 * 30.4375,
};

function normalizeTfCode(code: string): string {
  const c = code.trim();
  if (c === 'D' || c === '1D') return '1d';
  if (c === 'W' || c === '1W') return '1w';
  if (c === 'M' || c === '1M') return '1M';
  if (c === '1') return '1m';
  if (c === '5') return '5m';
  if (c === '15') return '15m';
  if (c === '30') return '30m';
  if (c === '60') return '1h';
  if (c === '120') return '2h';
  if (c === '240') return '4h';
  return c;
}

export function getMrcTf(chartTf: string, lvl: 1 | 2, mtfTyp: string, custom1: string, custom2: string): string {
  if (mtfTyp !== 'Auto') {
    return normalizeTfCode(lvl === 1 ? custom1 : custom2);
  }
  const y = RES_MINUTES[chartTf] ?? 1440;
  if (y < 1) return lvl === 1 ? '1m' : '5m';
  if (y <= 3) return lvl === 1 ? '5m' : '15m';
  if (y <= 10) return lvl === 1 ? '15m' : '1h';
  if (y <= 30) return lvl === 1 ? '1h' : '4h';
  if (y <= 120) return lvl === 1 ? '4h' : '1d';
  if (y <= 240) return lvl === 1 ? '1d' : '1w';
  if (y <= 1440) return lvl === 1 ? '1w' : '1M';
  if (y <= 10080) return lvl === 1 ? '1M' : chartTf;
  return chartTf;
}

/** Exact 1:1 port of `get_stat(_cond)` from the user's Pine Script v4 (with Turkish & English labels). */
export function getMrcStat(cond: number): string {
  switch (cond) {
    case 1: return 'Overbought (Weak) · Aşırı Alım (Zayıf)';
    case 2: return 'Overbought · Aşırı Alım';
    case 3: return 'Overbought (Strong) · Aşırı Alım (Güçlü)';
    case 4: return 'Price Near Mean · Ortalamaya Yakın';
    case 5: return 'Price Above Mean · Ortalama Üstü';
    case -1: return 'Oversold (Weak) · Aşırı Satım (Zayıf)';
    case -2: return 'Oversold · Aşırı Satım';
    case -3: return 'Oversold (Strong) · Aşırı Satım (Güçlü)';
    case -4: return 'Price Near Mean · Ortalamaya Yakın';
    case -5: return 'Price Below Mean · Ortalama Altı';
    default: return 'Price at Mean Line · Ortalama Çizgisinde';
  }
}

/** Exact 1:1 port of `format_price(x)` from the user's Pine Script v4. */
export function formatMrcPrice(x: number): string {
  if (Number.isNaN(x)) return '—';
  if (x > 1000) return x.toFixed(2);
  if (x > 10) return x.toFixed(3);
  return x.toFixed(5);
}

export const mrc: IndicatorDefinition = {
  id: 'mrc',
  name: 'Mean Reversion Channel - MRI Variant',
  shortName: 'MRC',
  category: 'Özel',
  overlay: true,
  description: '©fareidzulkifli Mean Reversion Channel — MRI Variant (SuperSmoother / SAK + 8 kademe gradyan + MTF).',
  params: [
    { key: 'source', label: 'Price Source', type: 'source', default: 'hlc3' },
    { key: 'filter', label: 'Filter Type', type: 'select', default: 'SuperSmoother', options: [...MRC_FILTERS] },
    { key: 'length', label: 'Lookback Period', type: 'number', default: 200, min: 1, step: 1 },
    { key: 'innermult', label: 'Inner Channel Size Multiplier', type: 'number', default: 1.0, min: 0.1, step: 0.1 },
    { key: 'outermult', label: 'Outer Channel Size Multiplier', type: 'number', default: 2.415, min: 0.1, step: 0.005 },
    { key: 'drawchannel', label: 'Draw Channel', type: 'boolean', default: true },
    { key: 'displayzone', label: 'Draw Zone (With Channel)', type: 'boolean', default: true },
    { key: 'zonetransp', label: 'Zone Transparency', type: 'number', default: 60, min: 0, max: 100, step: 5 },
    { key: 'displayline', label: 'Display Line Extension', type: 'boolean', default: true },
    { key: 'mtf', label: 'Enable Multiple TimeFrame Analysis', type: 'boolean', default: true },
    { key: 'mtf_disp_typ', label: 'MTF Display Type', type: 'select', default: 'Always Display', options: ['Always Display', 'On Hover'] },
    { key: 'mtf_typ', label: 'Multiple TimeFrame Type', type: 'select', default: 'Auto', options: ['Auto', 'Custom'] },
    { key: 'mtf_lvl1', label: 'Custom MTF Level 1', type: 'select', default: '1d', options: [...MTF_LEVEL_OPTIONS] },
    { key: 'mtf_lvl2', label: 'Custom MTF Level 2', type: 'select', default: '1w', options: [...MTF_LEVEL_OPTIONS] },
  ],
  plots: [
    { key: 'meanline', label: 'Mean', type: 'line', color: '#FFCD00', lineWidth: 2 },
    { key: 'upband1', label: 'R1', type: 'line', color: 'rgba(0,128,0,0.5)', lineWidth: 1, lineStyle: 1 },
    { key: 'loband1', label: 'S1', type: 'line', color: 'rgba(0,128,0,0.5)', lineWidth: 1, lineStyle: 1 },
    { key: 'upband2', label: 'R2', type: 'line', color: 'rgba(255,0,0,0.5)', lineWidth: 1 },
    { key: 'loband2', label: 'S2', type: 'line', color: 'rgba(255,0,0,0.5)', lineWidth: 1 },
  ],
  requires: (p, tf = '1d') => {
    if (p.mtf === false) return [];
    const typ = String(p.mtf_typ ?? 'Auto');
    const l1 = String(p.mtf_lvl1 ?? '1d');
    const l2 = String(p.mtf_lvl2 ?? '1w');
    const t1 = getMrcTf(tf, 1, typ, l1, l2);
    const t2 = getMrcTf(tf, 2, typ, l1, l2);
    return [...new Set([t1, t2])];
  },
  compute(bars, p) {
    const o = computeMrc(bars, p);
    if (p.drawchannel === false) {
      const empty = new Array(bars.length).fill(NaN);
      return { ...o, meanline: empty, upband1: empty, loband1: empty, upband2: empty, loband2: empty };
    }
    return { ...o };
  },
};
