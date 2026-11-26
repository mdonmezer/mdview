import * as ta from '../ta';
import type { IndicatorDefinition } from '../types';

const src = { key: 'source', label: 'Kaynak', type: 'source', default: 'close' } as const;

export const smaDef: IndicatorDefinition = {
  id: 'sma', name: 'Basit Hareketli Ortalama', shortName: 'SMA', category: 'Trend', overlay: true,
  params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 50, min: 1 }, src],
  plots: [{ key: 'ma', label: 'SMA', type: 'line', color: '#2962ff', lineWidth: 2 }],
  compute: (b, p) => ({ ma: ta.sma(ta.source(b, String(p.source)), Number(p.length)) }),
};

export const emaDef: IndicatorDefinition = {
  id: 'ema', name: 'Üssel Hareketli Ortalama', shortName: 'EMA', category: 'Trend', overlay: true,
  params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 21, min: 1 }, src],
  plots: [{ key: 'ma', label: 'EMA', type: 'line', color: '#ff9800', lineWidth: 2 }],
  compute: (b, p) => ({ ma: ta.ema(ta.source(b, String(p.source)), Number(p.length)) }),
};

export const bbDef: IndicatorDefinition = {
  id: 'bb', name: 'Bollinger Bantları', shortName: 'BB', category: 'Volatilite', overlay: true,
  params: [
    { key: 'length', label: 'Uzunluk', type: 'number', default: 20, min: 1 },
    { key: 'mult', label: 'StdDev', type: 'number', default: 2, step: 0.1 },
    src,
  ],
  plots: [
    { key: 'basis', label: 'Orta', type: 'line', color: '#ff6d00', lineWidth: 1 },
    { key: 'upper', label: 'Üst', type: 'line', color: '#2962ff', lineWidth: 1 },
    { key: 'lower', label: 'Alt', type: 'line', color: '#2962ff', lineWidth: 1 },
  ],
  fills: [{ key: 'bg', label: 'Dolgu', from: 'upper', to: 'lower', color: 'rgba(41,98,255,0.06)' }],
  compute: (b, p) => {
    const s = ta.source(b, String(p.source));
    const n = Number(p.length);
    const basis = ta.sma(s, n);
    const dev = ta.stdev(s, n).map((x) => x * Number(p.mult));
    return { basis, upper: ta.add(basis, dev), lower: ta.sub(basis, dev) };
  },
};

export const rsiDef: IndicatorDefinition = {
  id: 'rsi', name: 'Göreceli Güç Endeksi', shortName: 'RSI', category: 'Momentum', overlay: false,
  params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 14, min: 1 }, src],
  plots: [{ key: 'rsi', label: 'RSI', type: 'line', color: '#7e57c2', lineWidth: 2 }],
  levels: [{ value: 70, color: 'rgba(239,83,80,0.5)' }, { value: 50, color: 'rgba(120,123,134,0.4)' }, { value: 30, color: 'rgba(38,166,154,0.5)' }],
  compute: (b, p) => ({ rsi: ta.rsi(ta.source(b, String(p.source)), Number(p.length)) }),
};

export const macdDef: IndicatorDefinition = {
  id: 'macd', name: 'MACD', shortName: 'MACD', category: 'Momentum', overlay: false,
  params: [
    { key: 'fast', label: 'Hızlı', type: 'number', default: 12, min: 1 },
    { key: 'slow', label: 'Yavaş', type: 'number', default: 26, min: 1 },
    { key: 'signal', label: 'Sinyal', type: 'number', default: 9, min: 1 },
    src,
  ],
  plots: [
    { key: 'hist', label: 'Histogram', type: 'histogram', color: '#26a69a', colorKey: 'histColor' },
    { key: 'macd', label: 'MACD', type: 'line', color: '#2962ff', lineWidth: 2 },
    { key: 'signal', label: 'Sinyal', type: 'line', color: '#ff6d00', lineWidth: 2 },
  ],
  compute: (b, p) => {
    const s = ta.source(b, String(p.source));
    const macd = ta.sub(ta.ema(s, Number(p.fast)), ta.ema(s, Number(p.slow)));
    const signal = ta.ema(macd, Number(p.signal));
    const hist = ta.sub(macd, signal);
    const histColor = hist.map((h, i) => {
      const prev = ta.at(hist, i - 1);
      if (h >= 0) return h >= prev || ta.isNa(prev) ? '#26a69a' : '#b2dfdb';
      return h <= prev || ta.isNa(prev) ? '#ef5350' : '#ffcdd2';
    });
    return { macd, signal, hist, histColor };
  },
};

export const atrDef: IndicatorDefinition = {
  id: 'atr', name: 'Ortalama Gerçek Aralık', shortName: 'ATR', category: 'Volatilite', overlay: false,
  params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 14, min: 1 }],
  plots: [{ key: 'atr', label: 'ATR', type: 'line', color: '#ef5350', lineWidth: 2 }],
  compute: (b, p) => ({ atr: ta.atr(b, Number(p.length)) }),
};

export const stochDef: IndicatorDefinition = {
  id: 'stoch', name: 'Stokastik', shortName: 'Stoch', category: 'Momentum', overlay: false,
  params: [
    { key: 'k', label: '%K uzunluk', type: 'number', default: 14, min: 1 },
    { key: 'ksmooth', label: '%K yumuşatma', type: 'number', default: 1, min: 1 },
    { key: 'd', label: '%D yumuşatma', type: 'number', default: 3, min: 1 },
  ],
  plots: [
    { key: 'k', label: '%K', type: 'line', color: '#2962ff', lineWidth: 2 },
    { key: 'd', label: '%D', type: 'line', color: '#ff6d00', lineWidth: 2 },
  ],
  levels: [{ value: 80, color: 'rgba(120,123,134,0.5)' }, { value: 20, color: 'rgba(120,123,134,0.5)' }],
  compute: (b, p) => {
    const n = Number(p.k);
    const hh = ta.highest(ta.high(b), n);
    const ll = ta.lowest(ta.low(b), n);
    const raw = b.map((x, i) => (hh[i] === ll[i] ? NaN : (100 * (x.close - ll[i])) / (hh[i] - ll[i])));
    const k = ta.sma(raw, Number(p.ksmooth));
    return { k, d: ta.sma(k, Number(p.d)) };
  },
};

export const obvDef: IndicatorDefinition = {
  id: 'obv', name: 'Denge Hacmi', shortName: 'OBV', category: 'Hacim', overlay: false,
  params: [],
  plots: [{ key: 'obv', label: 'OBV', type: 'line', color: '#2962ff', lineWidth: 2 }],
  compute: (b) => {
    let acc = 0;
    return {
      obv: b.map((x, i) => {
        if (i > 0) acc += x.close > b[i - 1].close ? x.volume : x.close < b[i - 1].close ? -x.volume : 0;
        return acc;
      }),
    };
  },
};

export const supertrendDef: IndicatorDefinition = {
  id: 'supertrend', name: 'Supertrend', shortName: 'ST', category: 'Trend', overlay: true,
  params: [
    { key: 'length', label: 'ATR uzunluğu', type: 'number', default: 10, min: 1 },
    { key: 'factor', label: 'Çarpan', type: 'number', default: 3, step: 0.1 },
  ],
  plots: [
    { key: 'up', label: 'Yükseliş', type: 'line', color: '#26a69a', lineWidth: 2 },
    { key: 'down', label: 'Düşüş', type: 'line', color: '#ef5350', lineWidth: 2 },
  ],
  // Port of Pine ta.supertrend
  compute: (b, p) => {
    const atr = ta.atr(b, Number(p.length));
    const f = Number(p.factor);
    const up: number[] = [];
    const down: number[] = [];
    let lb1 = NaN, ub1 = NaN, st1 = NaN;
    b.forEach((x, i) => {
      const hl2 = (x.high + x.low) / 2;
      let upper = hl2 + f * atr[i];
      let lower = hl2 - f * atr[i];
      const pl = ta.nz(lb1), pu = ta.nz(ub1);
      const pc = i > 0 ? b[i - 1].close : NaN;
      lower = lower > pl || pc < pl ? lower : pl;
      upper = upper < pu || pc > pu ? upper : pu;
      let dir: number;
      if (ta.isNa(ta.at(atr, i - 1))) dir = 1;
      else if (st1 === pu) dir = x.close > upper ? -1 : 1;
      else dir = x.close < lower ? 1 : -1;
      const st = dir === -1 ? lower : upper;
      up.push(dir === -1 && !ta.isNa(atr[i]) ? st : NaN);
      down.push(dir === 1 && !ta.isNa(atr[i]) ? st : NaN);
      lb1 = lower; ub1 = upper; st1 = st;
    });
    return { up, down };
  },
};

export const vwapDef: IndicatorDefinition = {
  id: 'vwap', name: 'VWAP (seans)', shortName: 'VWAP', category: 'Hacim', overlay: true,
  description: 'Gün içi periyotlarda her seans sıfırlanır.',
  params: [],
  plots: [{ key: 'vwap', label: 'VWAP', type: 'line', color: '#e040fb', lineWidth: 2 }],
  compute: (b) => {
    let pv = 0, vv = 0, day = -1;
    return {
      vwap: b.map((x) => {
        const d = Math.floor((x.time + 3 * 3600) / 86400);
        if (d !== day) { day = d; pv = 0; vv = 0; }
        const tp = (x.high + x.low + x.close) / 3;
        pv += tp * x.volume; vv += x.volume;
        return vv ? pv / vv : NaN;
      }),
    };
  },
};
