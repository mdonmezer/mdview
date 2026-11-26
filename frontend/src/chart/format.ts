import { TickMarkType, type Time } from 'lightweight-charts';

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions, tz: string) {
  const k = JSON.stringify(opts) + tz;
  let f = fmtCache.get(k);
  if (!f) { f = new Intl.DateTimeFormat('tr-TR', { ...opts, timeZone: tz }); fmtCache.set(k, f); }
  return f;
}

/** Intraday bars are real UTC instants shown in Istanbul time; D/W/M bars are keyed at 00:00 UTC. */
export function makeFormatters(intraday: boolean) {
  const tz = intraday ? 'Europe/Istanbul' : 'UTC';
  const d = (t: Time) => new Date((t as number) * 1000);
  return {
    timeFormatter: (t: Time) =>
      intraday
        ? fmt({ day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }, tz).format(d(t))
        : fmt({ weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }, tz).format(d(t)),
    tickMarkFormatter: (t: Time, type: TickMarkType) => {
      switch (type) {
        case TickMarkType.Year: return fmt({ year: 'numeric' }, tz).format(d(t));
        case TickMarkType.Month: return fmt({ month: 'short' }, tz).format(d(t));
        case TickMarkType.DayOfMonth: return fmt({ day: 'numeric', month: 'short' }, tz).format(d(t));
        default: return fmt({ hour: '2-digit', minute: '2-digit' }, tz).format(d(t));
      }
    },
  };
}

export const fmtNum = (v: number | undefined, digits = 2) =>
  v === undefined || Number.isNaN(v) ? '—' : v.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtVol = (v: number) =>
  v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
