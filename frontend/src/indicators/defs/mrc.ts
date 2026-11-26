/**
 * MRC — Mean Reversion Channel (exact port of ©fareidzulkifli's TradingView Pine Script).
 *
 * Includes:
 *  - `supersmoother` and Ehlers' `SAK_smoothing` (Swiss Army Knife) filters:
 *    SuperSmoother, Ehlers EMA, Gaussian, Butterworth, BandStop, SMA, EMA, RMA.
 *  - 8-step gradient zone clouds (`upband2_1..9` & `loband2_1..9`, `gradsize = 0.5`, `color1..color8`).
 *  - Horizontal price line extensions (`displayline`).
 *  - Auto / Custom Multi-TimeFrame resolution (`get_tf(1)`, `get_tf(2)`).
 */
import type { Bar } from '../../types.ts';
import * as ta from '../ta.ts';
import type { IndicatorDefinition, ParamValue } from '../types.ts';

export const MRC_FILTERS = [
  'SuperSmoother', 'Ehlers EMA', 'Gaussian', 'Butterworth', 'BandStop', 'SMA', 'EMA', 'RMA',
] as const;

export interface MrcOutput {
  meanline: ta.Series;
  meanrange: ta.Series;
  upband1: ta.Series;
  loband1: ta.Series;
  upband2: ta.Series;
  loband2: ta.Series;
  condition: ta.Series;
}

/** Exact port of `SAK_smoothing(_type, _src, _length)` from the MRC Pine Script. */
export function sakSmoothing(type: string, src: ta.Series, len: number): ta.Series {
  let c0 = 1.0, c1 = 0.0, b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0;
  let alpha = 0.0, beta = 0.0, gamma = 0.0;
  const cycle = (2 * Math.PI) / len;
  if (type === 'Ehlers EMA') {
    alpha = (Math.cos(cycle) + Math.sin(cycle) - 1) / Math.cos(cycle);
    b0 = alpha; a1 = 1 - alpha;
  } else if (type === 'Gaussian') {
    beta = 2.415 * (1 - Math.cos(cycle));
    alpha = -beta + Math.sqrt(beta * beta + 2 * beta);
    c0 = alpha * alpha; a1 = 2 * (1 - alpha); a2 = -(1 - alpha) * (1 - alpha);
  } else if (type === 'Butterworth') {
    beta = 2.415 * (1 - Math.cos(cycle));
    alpha = -beta + Math.sqrt(beta * beta + 2 * beta);
    c0 = (alpha * alpha) / 4; b1 = 2; b2 = 1;
    a1 = 2 * (1 - alpha); a2 = -(1 - alpha) * (1 - alpha);
  } else if (type === 'BandStop') {
    beta = Math.cos(cycle);
    gamma = 1 / Math.cos(cycle * 2 * 0.1);
    alpha = gamma - Math.sqrt(gamma * gamma - 1);
    c0 = (1 + alpha) / 2; b1 = -2 * beta; b2 = 1;
    a1 = beta * (1 + alpha); a2 = -alpha;
  } else if (type === 'SMA') {
    c1 = 1 / len; b0 = 1 / len; a1 = 1;
  } else if (type === 'EMA') {
    alpha = 2 / (len + 1); b0 = alpha; a1 = 1 - alpha;
  } else if (type === 'RMA') {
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

export function computeMrc(bars: Bar[], p: Record<string, ParamValue>): MrcOutput {
  const src = ta.source(bars, String(p.source ?? 'hlc3'));
  const len = Number(p.length ?? 200);
  const type = String(p.filter ?? 'SuperSmoother');
  const meanrange = ta.supersmoother(ta.tr(bars, false), len);
  const meanline = type === 'SuperSmoother' ? ta.supersmoother(src, len) : sakSmoothing(type, src, len);
  const m1 = Math.PI * Number(p.innermult ?? 1.0);
  const m2 = Math.PI * Number(p.outermult ?? 2.415);
  const upband1 = meanline.map((m, i) => m + meanrange[i] * m1);
  const loband1 = meanline.map((m, i) => m - meanrange[i] * m1);
  const upband2 = meanline.map((m, i) => m + meanrange[i] * m2);
  const loband2 = meanline.map((m, i) => m - meanrange[i] * m2);
  const condition = bars.map((b, i) => mrcCondition(b, meanline[i], meanrange[i], upband2[i], loband2[i]));
  return { meanline, meanrange, upband1, loband1, upband2, loband2, condition };
}

/** Exact port of `get_mrc()` condition codes in the original Pine Script (gradsize = 0.5). */
export function mrcCondition(b: Bar, mean: number, rng: number, up2: number, lo2: number): number {
  if (ta.isNa(mean) || ta.isNa(rng)) return 0;
  const g = 0.5;
  if (b.close > mean) {
    const up2_1 = up2 + rng * g * 4;
    const up2_9 = up2 + rng * g * -4;
    if (b.high >= up2_9 && b.high < up2) return 1;
    if (b.high >= up2 && b.high < up2_1) return 2;
    if (b.high >= up2_1) return 3;
    if (b.close <= mean + rng) return 4;
    return 5;
  }
  if (b.close < mean) {
    const lo2_1 = lo2 - rng * g * 4;
    const lo2_9 = lo2 - rng * g * -4;
    if (b.low <= lo2_9 && b.low > lo2) return -1;
    if (b.low <= lo2 && b.low > lo2_1) return -2;
    if (b.low <= lo2_1) return -3;
    if (b.close >= mean + rng) return -4;
    return -5;
  }
  return 0;
}

/** Exact port of `get_tf(_lvl)` auto MTF resolution from the original Pine Script. */
export function getAutoMtfTfs(chartTf: string): [string, string] {
  switch (chartTf) {
    case '1m': return ['5m', '15m'];
    case '5m': return ['15m', '1h'];
    case '15m':
    case '30m': return ['1h', '4h'];
    case '1h':
    case '2h': return ['4h', '1d'];
    case '4h': return ['1d', '1w'];
    case '1d': return ['1w', '1M'];
    case '1w': return ['1M', '1M'];
    default: return ['1d', '1w'];
  }
}

export const ZONE_LABELS: Record<string, string> = {
  '3': 'Aşırı Alım (Güçlü)',
  '2': 'Aşırı Alım',
  '1': 'Aşırı Alım (Zayıf)',
  '5': 'Ortalama Üstü',
  '4': 'Ortalamaya Yakın',
  '0': 'Ortalama Çizgisinde',
  '-4': 'Ortalamaya Yakın',
  '-5': 'Ortalama Altı',
  '-1': 'Aşırı Satım (Zayıf)',
  '-2': 'Aşırı Satım',
  '-3': 'Aşırı Satım (Güçlü)',
};

const HTF_SECONDS: Record<string, (t: number) => number> = {
  '1d': () => 86400,
  '1w': () => 7 * 86400,
  '1M': () => 30 * 86400,
};

export const mrc: IndicatorDefinition = {
  id: 'mrc',
  name: 'Mean Reversion Channel',
  shortName: 'MRC',
  category: 'Özel',
  overlay: true,
  description: 'SuperSmoother / Ehlers SAK tabanlı ortalama-dönüş kanalı, 8 kademeli gradyan bölge ve MTF analizi.',
  params: [
    { key: 'source', label: 'Price Source', type: 'source', default: 'hlc3' },
    { key: 'filter', label: 'Filter Type', type: 'select', default: 'SuperSmoother', options: [...MRC_FILTERS] },
    { key: 'length', label: 'Lookback Period', type: 'number', default: 200, min: 1, step: 1 },
    { key: 'innermult', label: 'Inner Channel Multiplier', type: 'number', default: 1.0, min: 0.1, step: 0.1 },
    { key: 'outermult', label: 'Outer Channel Multiplier', type: 'number', default: 2.415, min: 0.1, step: 0.005 },
    { key: 'displayzone', label: 'Draw Zone (8 Kademe Gradyan)', type: 'boolean', default: true },
    { key: 'zonetransp', label: 'Zone Transparency (0-100)', type: 'number', default: 60, min: 0, max: 100, step: 5 },
    { key: 'displayline', label: 'Display Line Extension', type: 'boolean', default: true },
    { key: 'mtf', label: 'Enable MTF Analysis', type: 'boolean', default: true },
    { key: 'mtfMode', label: 'MTF Type', type: 'select', default: 'Auto', options: ['Auto', 'Custom (G/H)'] },
    { key: 'htfLine', label: 'Üst periyot ortalaması', type: 'select', default: 'Yok', options: ['Yok', '1d', '1w'] },
  ],
  plots: [
    { key: 'meanline', label: 'Mean', type: 'line', color: '#ffcd00', lineWidth: 2 },
    { key: 'upband1', label: 'R1 (İç Üst)', type: 'line', color: 'rgba(76,175,80,0.75)', lineWidth: 1, lineStyle: 1 },
    { key: 'loband1', label: 'S1 (İç Alt)', type: 'line', color: 'rgba(76,175,80,0.75)', lineWidth: 1, lineStyle: 1 },
    { key: 'upband2', label: 'R2 (Dış Üst)', type: 'line', color: 'rgba(255,82,82,0.8)', lineWidth: 1 },
    { key: 'loband2', label: 'S2 (Dış Alt)', type: 'line', color: 'rgba(255,82,82,0.8)', lineWidth: 1 },
    { key: 'htf', label: 'Üst periyot ortalaması', type: 'line', color: '#b388ff', lineWidth: 2, lineStyle: 2 },
  ],
  requires: (p, tf = '1d') => {
    const r = new Set<string>();
    if (p.mtf !== false) {
      if (p.mtfMode === 'Custom (G/H)') {
        r.add('1d'); r.add('1w');
      } else {
        const [t1, t2] = getAutoMtfTfs(tf);
        r.add(t1); r.add(t2);
      }
    }
    if (p.htfLine && p.htfLine !== 'Yok') r.add(String(p.htfLine));
    return [...r];
  },
  compute(bars, p, ctx) {
    const o = computeMrc(bars, p);
    let htf: ta.Series = new Array(bars.length).fill(NaN);
    const h = String(p.htfLine ?? 'Yok');
    if (h !== 'Yok' && ctx.htf[h]?.length && ctx.tf !== h) {
      const hb = ctx.htf[h];
      const ho = computeMrc(hb, p);
      htf = ta.alignHtf(bars.map((b) => b.time), hb.map((b) => b.time), ho.meanline, HTF_SECONDS[h] ?? (() => 86400));
    }
    return { ...o, htf };
  },
};
