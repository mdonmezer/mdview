/**
 * Custom Lightweight Charts primitives: band fills (MRC channels, BB) and drawing tools.
 */
import type {
  IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive,
  SeriesAttachedParameter, SeriesType, Time,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Bar, DrawPoint, Drawing, DrawingType } from '../types';

type Ctx = CanvasRenderingContext2D;

abstract class CanvasPrimitive implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null;
  protected series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly view: IPrimitivePaneView;
  private readonly z: 'bottom' | 'normal' | 'top';

  constructor(z: 'bottom' | 'normal' | 'top' = 'normal') {
    this.z = z;
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          if (this.chart && this.series) this.draw(context, mediaSize.width, mediaSize.height);
        });
      },
    };
    this.view = { zOrder: () => this.z, renderer: () => renderer };
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<SeriesType>;
    this.requestUpdate = p.requestUpdate;
  }
  detached() { this.chart = null; this.series = null; this.requestUpdate = null; }
  paneViews() { return [this.view]; }
  update() { this.requestUpdate?.(); }
  protected abstract draw(ctx: Ctx, w: number, h: number): void;
}

/** Fills the area between two value arrays aligned with `times`. */
export class BandFill extends CanvasPrimitive {
  private times: number[];
  private top: number[];
  private bottom: number[];
  private color: string;
  constructor(times: number[], top: number[], bottom: number[], color: string) {
    super('bottom');
    this.times = times; this.top = top; this.bottom = bottom; this.color = color;
  }
  setData(times: number[], top: number[], bottom: number[], color: string) {
    this.times = times; this.top = top; this.bottom = bottom; this.color = color; this.update();
  }
  protected draw(ctx: Ctx) {
    const ts = this.chart!.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const from = Math.max(0, Math.floor(range.from) - 1);
    const to = Math.min(this.times.length - 1, Math.ceil(range.to) + 1);
    ctx.fillStyle = this.color;
    let seg: [number, number, number][] = [];
    const flush = () => {
      if (seg.length > 1) {
        ctx.beginPath();
        seg.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let k = seg.length - 1; k >= 0; k--) ctx.lineTo(seg[k][0], seg[k][2]);
        ctx.closePath();
        ctx.fill();
      }
      seg = [];
    };
    for (let i = from; i <= to; i++) {
      const a = this.top[i], b = this.bottom[i];
      if (Number.isNaN(a) || Number.isNaN(b)) { flush(); continue; }
      const x = ts.logicalToCoordinate(i as never);
      const y1 = this.series!.priceToCoordinate(a);
      const y2 = this.series!.priceToCoordinate(b);
      if (x === null || y1 === null || y2 === null) { flush(); continue; }
      seg.push([x, y1, y2]);
    }
    flush();
  }
}

// ---------------------------------------------------------------- drawings
export const TOOL_POINTS: Record<DrawingType, number> = {
  trend: 2, ray: 2, hline: 1, vline: 1, fib: 2, channel: 3, rect: 2,
};
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff'];

/**
 * Converts between time and x via bar indices so drawings survive timeframe switches
 * (a point drawn on 1h maps to the right place on 1d) and can extend into the future.
 */
export class TimeIndex {
  bars: Bar[];
  constructor(bars: Bar[]) { this.bars = bars; }
  private step() {
    const n = this.bars.length;
    return n > 1 ? this.bars[n - 1].time - this.bars[n - 2].time : 86400;
  }
  toLogical(t: number): number {
    const b = this.bars;
    const n = b.length;
    if (!n) return 0;
    if (t >= b[n - 1].time) return n - 1 + (t - b[n - 1].time) / this.step();
    if (t <= b[0].time) return (t - b[0].time) / this.step();
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].time <= t) lo = m; else hi = m; }
    return lo + (t - b[lo].time) / (b[hi].time - b[lo].time);
  }
  toTime(logical: number): number {
    const b = this.bars;
    const n = b.length;
    if (!n) return 0;
    if (logical >= n - 1) return Math.round(b[n - 1].time + (logical - (n - 1)) * this.step());
    if (logical <= 0) return Math.round(b[0].time + logical * this.step());
    const i = Math.floor(logical);
    return Math.round(b[i].time + (logical - i) * (b[i + 1].time - b[i].time));
  }
}

export class DrawingsLayer extends CanvasPrimitive {
  drawings: Drawing[] = [];
  draft: { type: DrawingType; points: DrawPoint[]; hover: DrawPoint | null; color: string } | null = null;
  selected: string | null = null;
  index: TimeIndex;
  constructor(index: TimeIndex) { super('top'); this.index = index; }

  set(d: Drawing[]) { this.drawings = d; this.update(); }

  xy(p: DrawPoint): [number, number] | null {
    const x = this.chart!.timeScale().logicalToCoordinate(this.index.toLogical(p.time) as never);
    const y = this.series!.priceToCoordinate(p.price);
    return x === null || y === null ? null : [x, y];
  }

  protected draw(ctx: Ctx, w: number) {
    const all = [...this.drawings];
    if (this.draft) {
      const pts = [...this.draft.points, ...(this.draft.hover ? [this.draft.hover] : [])];
      if (pts.length) all.push({ id: '__draft', type: this.draft.type, points: pts, color: this.draft.color });
    }
    for (const d of all) this.drawOne(ctx, d, w, d.id === this.selected);
  }

  private drawOne(ctx: Ctx, d: Drawing, w: number, sel: boolean) {
    const pts = d.points.map((p) => this.xy(p));
    if (pts.some((p) => p === null)) return;
    const P = pts as [number, number][];
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.color;
    ctx.lineWidth = sel ? 2.5 : 1.5;
    ctx.setLineDash([]);
    const line = (a: [number, number], b: [number, number]) => {
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    };
    const extend = (a: [number, number], b: [number, number]): [number, number] => {
      const dx = b[0] - a[0];
      if (Math.abs(dx) < 1e-6) return [b[0], b[1] > a[1] ? 1e5 : -1e5];
      const k = (b[1] - a[1]) / dx;
      const xe = dx > 0 ? w : 0;
      return [xe, a[1] + k * (xe - a[0])];
    };
    switch (d.type) {
      case 'hline':
        line([0, P[0][1]], [w, P[0][1]]);
        this.label(ctx, d.points[0].price.toFixed(2), w - 60, P[0][1] - 4, d.color);
        break;
      case 'vline':
        line([P[0][0], -1e4], [P[0][0], 1e4]);
        break;
      case 'trend':
        if (P.length > 1) line(P[0], P[1]);
        break;
      case 'ray':
        if (P.length > 1) line(P[0], extend(P[0], P[1]));
        break;
      case 'rect':
        if (P.length > 1) {
          ctx.globalAlpha = 0.12; ctx.fillRect(P[0][0], P[0][1], P[1][0] - P[0][0], P[1][1] - P[0][1]);
          ctx.globalAlpha = 1; ctx.strokeRect(P[0][0], P[0][1], P[1][0] - P[0][0], P[1][1] - P[0][1]);
        }
        break;
      case 'channel':
        if (P.length > 1) line(P[0], P[1]);
        if (P.length > 2) {
          const dy = P[2][1] - (P[0][1] + ((P[1][1] - P[0][1]) * (P[2][0] - P[0][0])) / (P[1][0] - P[0][0] || 1));
          const a: [number, number] = [P[0][0], P[0][1] + dy];
          const b: [number, number] = [P[1][0], P[1][1] + dy];
          line(a, b);
          ctx.setLineDash([4, 4]);
          line([P[0][0], P[0][1] + dy / 2], [P[1][0], P[1][1] + dy / 2]);
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.08;
          ctx.beginPath(); ctx.moveTo(...P[0]); ctx.lineTo(...P[1]); ctx.lineTo(...b); ctx.lineTo(...a); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1;
        }
        break;
      case 'fib':
        if (P.length > 1) {
          const [p0, p1] = d.points;
          const x0 = Math.min(P[0][0], P[1][0]);
          const x1 = Math.max(P[0][0], P[1][0]);
          ctx.setLineDash([3, 3]); line(P[0], P[1]); ctx.setLineDash([]);
          FIB_LEVELS.forEach((lv, k) => {
            const price = p1.price + (p0.price - p1.price) * lv;
            const y = this.series!.priceToCoordinate(price);
            if (y === null) return;
            ctx.strokeStyle = FIB_COLORS[k];
            line([x0, y], [x1, y]);
            this.label(ctx, `${lv} (${price.toFixed(2)})`, x0 + 2, y - 3, FIB_COLORS[k]);
          });
        }
        break;
    }
    if (sel) {
      ctx.fillStyle = '#fff';
      P.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); });
    }
  }

  private label(ctx: Ctx, text: string, x: number, y: number, color: string) {
    ctx.font = '11px -apple-system, system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** Returns the id of the drawing near (x, y) in pixels. */
  hit(x: number, y: number, w: number): string | null {
    const distSeg = (p: [number, number], a: [number, number], b: [number, number]) => {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
      return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    };
    for (let k = this.drawings.length - 1; k >= 0; k--) {
      const d = this.drawings[k];
      const P = d.points.map((p) => this.xy(p));
      if (P.some((p) => !p)) continue;
      const Q = P as [number, number][];
      let dist = Infinity;
      if (d.type === 'hline') dist = Math.abs(y - Q[0][1]);
      else if (d.type === 'vline') dist = Math.abs(x - Q[0][0]);
      else if (d.type === 'fib' || d.type === 'rect') {
        const inX = x >= Math.min(Q[0][0], Q[1][0]) - 5 && x <= Math.max(Q[0][0], Q[1][0]) + 5;
        const inY = y >= Math.min(Q[0][1], Q[1][1]) - 5 && y <= Math.max(Q[0][1], Q[1][1]) + 5;
        dist = inX && inY ? 0 : Infinity;
      } else if (Q.length > 1) {
        dist = distSeg([x, y], Q[0], d.type === 'ray' ? [w * 2, Q[0][1] + ((Q[1][1] - Q[0][1]) / (Q[1][0] - Q[0][0] || 1)) * (w * 2 - Q[0][0])] : Q[1]);
      }
      if (dist < 7) return d.id;
    }
    return null;
  }
}
