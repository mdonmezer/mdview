/**
 * Pine Script compatible technical-analysis primitives.
 *
 * Conventions (match Pine semantics so ported indicators give identical numbers):
 *  - A series is a number[] aligned with bars; `NaN` plays the role of Pine's `na`.
 *  - `x[i - k]` with i - k < 0 is `na`.
 *  - Functions that Pine seeds in a specific way (ema, rma, ...) are seeded identically.
 */
import type { Bar } from '../types';

export type Series = number[];
export const na = NaN;
export const isNa = (x: number) => Number.isNaN(x);
/** Pine nz(x, y): y when x is na. */
export const nz = (x: number, y = 0) => (Number.isNaN(x) ? y : x);
/** Safe history access: s[i-k] or na. */
export const at = (s: Series, i: number) => (i >= 0 && i < s.length ? s[i] : NaN);

// ---------- sources ----------
export const open = (b: Bar[]) => b.map((x) => x.open);
export const high = (b: Bar[]) => b.map((x) => x.high);
export const low = (b: Bar[]) => b.map((x) => x.low);
export const close = (b: Bar[]) => b.map((x) => x.close);
export const volume = (b: Bar[]) => b.map((x) => x.volume);
export const hl2 = (b: Bar[]) => b.map((x) => (x.high + x.low) / 2);
export const hlc3 = (b: Bar[]) => b.map((x) => (x.high + x.low + x.close) / 3);
export const ohlc4 = (b: Bar[]) => b.map((x) => (x.open + x.high + x.low + x.close) / 4);
export const hlcc4 = (b: Bar[]) => b.map((x) => (x.high + x.low + 2 * x.close) / 4);

export const SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'hlcc4'] as const;
export function source(b: Bar[], name: string): Series {
  switch (name) {
    case 'open': return open(b);
    case 'high': return high(b);
    case 'low': return low(b);
    case 'hl2': return hl2(b);
    case 'hlc3': return hlc3(b);
    case 'ohlc4': return ohlc4(b);
    case 'hlcc4': return hlcc4(b);
    default: return close(b);
  }
}

// ---------- element-wise helpers ----------
export const map2 = (a: Series, b: Series, f: (x: number, y: number) => number) => a.map((x, i) => f(x, b[i]));
export const add = (a: Series, b: Series) => map2(a, b, (x, y) => x + y);
export const sub = (a: Series, b: Series) => map2(a, b, (x, y) => x - y);
export const mul = (a: Series, k: number) => a.map((x) => x * k);

/** ta.tr(handle_na). Pine's built-in `ta.tr` / `tr` variable == ta.tr(false): na on the first bar. */
export function tr(b: Bar[], handleNa = false): Series {
  return b.map((x, i) => {
    const pc = i > 0 ? b[i - 1].close : NaN;
    if (Number.isNaN(pc)) return handleNa ? x.high - x.low : NaN;
    return Math.max(x.high - x.low, Math.abs(x.high - pc), Math.abs(x.low - pc));
  });
}

/** ta.sma — na until `len` non-na values are available in the window. */
export function sma(s: Series, len: number): Series {
  const out = new Array(s.length).fill(NaN);
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < s.length; i++) {
    const v = s[i];
    if (!isNa(v)) { sum += v; cnt++; }
    if (i >= len) {
      const o = s[i - len];
      if (!isNa(o)) { sum -= o; cnt--; }
    }
    if (i >= len - 1 && cnt === len) out[i] = sum / len;
  }
  return out;
}

/** Recursive MA seeded with SMA like Pine's ta.ema / ta.rma. */
function seededRecursive(s: Series, len: number, alpha: number): Series {
  const out = new Array(s.length).fill(NaN);
  let prev = NaN;
  let seedSum = 0;
  let seedCnt = 0;
  for (let i = 0; i < s.length; i++) {
    const v = s[i];
    if (isNa(v)) { out[i] = prev; continue; }
    if (isNa(prev)) {
      seedSum += v;
      seedCnt++;
      if (seedCnt === len) { prev = seedSum / len; out[i] = prev; }
      continue;
    }
    prev = alpha * v + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}
export const ema = (s: Series, len: number) => seededRecursive(s, len, 2 / (len + 1));
export const rma = (s: Series, len: number) => seededRecursive(s, len, 1 / len);

export function wma(s: Series, len: number): Series {
  const out = new Array(s.length).fill(NaN);
  const denom = (len * (len + 1)) / 2;
  for (let i = len - 1; i < s.length; i++) {
    let acc = 0;
    let ok = true;
    for (let j = 0; j < len; j++) {
      const v = s[i - j];
      if (isNa(v)) { ok = false; break; }
      acc += v * (len - j);
    }
    if (ok) out[i] = acc / denom;
  }
  return out;
}

/** ta.stdev (biased, population) like Pine. */
export function stdev(s: Series, len: number): Series {
  const m = sma(s, len);
  return s.map((_, i) => {
    if (isNa(m[i])) return NaN;
    let acc = 0;
    for (let j = 0; j < len; j++) acc += (s[i - j] - m[i]) ** 2;
    return Math.sqrt(acc / len);
  });
}

export function highest(s: Series, len: number): Series {
  return s.map((_, i) => {
    if (i < len - 1) return NaN;
    let m = -Infinity;
    for (let j = 0; j < len; j++) m = Math.max(m, s[i - j]);
    return m;
  });
}
export function lowest(s: Series, len: number): Series {
  return s.map((_, i) => {
    if (i < len - 1) return NaN;
    let m = Infinity;
    for (let j = 0; j < len; j++) m = Math.min(m, s[i - j]);
    return m;
  });
}

export const change = (s: Series, k = 1) => s.map((x, i) => x - at(s, i - k));

export function rsi(s: Series, len: number): Series {
  const ch = change(s);
  const up = rma(ch.map((x) => (isNa(x) ? NaN : Math.max(x, 0))), len);
  const dn = rma(ch.map((x) => (isNa(x) ? NaN : Math.max(-x, 0))), len);
  return up.map((u, i) => {
    const d = dn[i];
    if (isNa(u) || isNa(d)) return NaN;
    if (d === 0) return 100;
    if (u === 0) return 0;
    return 100 - 100 / (1 + u / d);
  });
}

export const atr = (b: Bar[], len: number) => rma(tr(b, true), len);

/**
 * Ehlers 2-pole SuperSmoother exactly as written in the MRC Pine source:
 *   ss := c1*src + c2*nz(ss[1], src[1]) + c3*nz(ss[2], src[2])
 */
export function supersmoother(src: Series, len: number): Series {
  const a1 = Math.exp((-Math.SQRT2 * Math.PI) / len);
  const b1 = 2 * a1 * Math.cos((Math.SQRT2 * Math.PI) / len);
  const c3 = -a1 * a1;
  const c2 = b1;
  const c1 = 1 - c2 - c3;
  const out = new Array(src.length).fill(NaN);
  for (let i = 0; i < src.length; i++) {
    out[i] = c1 * src[i] + c2 * nz(at(out, i - 1), at(src, i - 1)) + c3 * nz(at(out, i - 2), at(src, i - 2));
  }
  return out;
}

/** Map a higher-timeframe series onto chart bars without lookahead (value of last *closed* HTF bar). */
export function alignHtf(chartTimes: number[], htfTimes: number[], htfValues: Series, htfBarSeconds: (t: number) => number): Series {
  const out = new Array(chartTimes.length).fill(NaN);
  let j = -1;
  for (let i = 0; i < chartTimes.length; i++) {
    while (j + 1 < htfTimes.length && htfTimes[j + 1] + htfBarSeconds(htfTimes[j + 1]) <= chartTimes[i] + 1) j++;
    if (j >= 0) out[i] = htfValues[j];
  }
  return out;
}
