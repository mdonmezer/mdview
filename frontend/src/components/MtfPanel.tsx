import { useState } from 'react';
import { computeMrc, formatMrcPrice, getMrcStat, getMrcTf } from '../indicators/defs/mrc';
import type { Bar, IndicatorInstance } from '../types';

const TF_NAMES: Record<string, string> = {
  '1m': '1', '5m': '5', '15m': '15', '30m': '30',
  '1h': '60', '2h': '120', '4h': '240', '1d': 'D', '1w': 'W', '1M': 'M',
};

export default function MtfPanel(p: { mrcInst: IndicatorInstance | undefined; currentTf: string; bars: Bar[]; htf: Record<string, Bar[]> }) {
  const [hoverOpen, setHoverOpen] = useState(false);
  if (!p.mrcInst || !p.mrcInst.visible || p.mrcInst.params.mtf === false || !p.bars.length) return null;

  const params = p.mrcInst.params;
  const dispTyp = String(params.mtf_disp_typ ?? 'Always Display');
  const mtfTyp = String(params.mtf_typ ?? 'Auto');
  const lvl1 = String(params.mtf_lvl1 ?? '1d');
  const lvl2 = String(params.mtf_lvl2 ?? '1w');

  const tf1 = getMrcTf(p.currentTf, 1, mtfTyp, lvl1, lvl2);
  const tf2 = getMrcTf(p.currentTf, 2, mtfTyp, lvl1, lvl2);

  const isMonthly = p.currentTf === '1M';
  const isWeekly = p.currentTf === '1w';
  const chartClose = p.bars[p.bars.length - 1].close;

  // Build rows following exact Pine Script rules:
  // tf0 = always; tf1 = not timeframe.ismonthly; tf2 = not timeframe.isweekly and not timeframe.ismonthly
  const entries: { title: string; bars: Bar[] }[] = [
    { title: `${TF_NAMES[p.currentTf] ?? p.currentTf} (Current)`, bars: p.bars },
  ];
  if (!isMonthly) {
    const b1 = tf1 === p.currentTf ? p.bars : p.htf[tf1];
    if (b1?.length) entries.push({ title: TF_NAMES[tf1] ?? tf1, bars: b1 });
  }
  if (!isWeekly && !isMonthly) {
    const b2 = tf2 === p.currentTf ? p.bars : p.htf[tf2];
    if (b2?.length) entries.push({ title: TF_NAMES[tf2] ?? tf2, bars: b2 });
  }

  if (dispTyp === 'On Hover' && !hoverOpen) {
    return (
      <div
        className="mtf-box mtf-badge"
        onMouseEnter={() => setHoverOpen(true)}
        onClick={() => setHoverOpen(true)}
        title="MTF analizini görmek için üzerine gelin veya tıklayın"
      >
        Check MTF ▾
      </div>
    );
  }

  return (
    <div className="mtf-box" onMouseLeave={() => dispTyp === 'On Hover' && setHoverOpen(false)}>
      <div className="mtf-title">
        <span>Mean Reversion Channel · Multiple TimeFrame Analysis</span>
        {dispTyp === 'On Hover' && (
          <button className="mtf-close" onClick={() => setHoverOpen(false)}>✕</button>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Timeframe</th>
            <th>Status</th>
            <th>Distance from Mean</th>
            <th>S2</th>
            <th>S1</th>
            <th>Mean</th>
            <th>R1</th>
            <th>R2</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, idx) => {
            const o = computeMrc(e.bars, params);
            const i = e.bars.length - 1;
            const cond = o.condition[i];
            const mean = o.meanline[i];
            // Exact Pine formula: ((close - mtf_meanline) / close) * 100 using current chart close
            const dist = ((chartClose - mean) / chartClose) * 100;
            const cls = cond >= 1 && cond <= 3 ? 'down' : cond <= -1 && cond >= -3 ? 'up' : '';
            return (
              <tr key={idx}>
                <td><b>{e.title}</b></td>
                <td className={cls}>{getMrcStat(cond)}</td>
                <td className={dist >= 0 ? 'up' : 'down'}>{Number.isFinite(dist) ? `${dist.toFixed(2)} %` : '—'}</td>
                <td className="down">{formatMrcPrice(o.loband2[i])}</td>
                <td className="up">{formatMrcPrice(o.loband1[i])}</td>
                <td style={{ color: '#FFCD00' }}>{formatMrcPrice(mean)}</td>
                <td className="up">{formatMrcPrice(o.upband1[i])}</td>
                <td className="down">{formatMrcPrice(o.upband2[i])}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
