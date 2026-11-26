import { useState } from 'react';
import { computeMrc, formatMrcPrice, getMrcStat, getMrcTf } from '../indicators/defs/mrc';
import type { Bar, IndicatorInstance } from '../types';

const TF_NAMES: Record<string, string> = {
  '1m': '1dk', '5m': '5dk', '15m': '15dk', '30m': '30dk',
  '1h': '1s', '2h': '2s', '4h': '4s', '1d': 'Günlük (D)', '1w': 'Haftalık (W)', '1M': 'Aylık (M)',
};

const SHORT_STAT: Record<string, string> = {
  '3': 'Aşırı Alım (Güçlü)',
  '2': 'Aşırı Alım',
  '1': 'Aşırı Alım (Zayıf)',
  '5': 'Ort. Üstü',
  '4': 'Ort. Yakın',
  '0': 'Ortalamada',
  '-4': 'Ort. Yakın',
  '-5': 'Ort. Altı',
  '-1': 'Aşırı Satım (Zayıf)',
  '-2': 'Aşırı Satım',
  '-3': 'Aşırı Satım (Güçlü)',
};

export default function MtfPanel(p: { mrcInst: IndicatorInstance | undefined; currentTf: string; bars: Bar[]; htf: Record<string, Bar[]> }) {
  const isMobileDefault = typeof window !== 'undefined' && window.innerWidth <= 760;
  const [collapsed, setCollapsed] = useState(isMobileDefault);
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

  const entries: { title: string; shortTf: string; bars: Bar[] }[] = [
    { title: `${TF_NAMES[p.currentTf] ?? p.currentTf} (Aktif)`, shortTf: TF_NAMES[p.currentTf] ?? p.currentTf, bars: p.bars },
  ];
  if (!isMonthly) {
    const b1 = tf1 === p.currentTf ? p.bars : p.htf[tf1];
    if (b1?.length) entries.push({ title: TF_NAMES[tf1] ?? tf1, shortTf: TF_NAMES[tf1] ?? tf1, bars: b1 });
  }
  if (!isWeekly && !isMonthly) {
    const b2 = tf2 === p.currentTf ? p.bars : p.htf[tf2];
    if (b2?.length) entries.push({ title: TF_NAMES[tf2] ?? tf2, shortTf: TF_NAMES[tf2] ?? tf2, bars: b2 });
  }

  const computedRows = entries.map((e) => {
    const o = computeMrc(e.bars, params);
    const i = e.bars.length - 1;
    const cond = o.condition[i];
    const mean = o.meanline[i];
    const dist = ((chartClose - mean) / chartClose) * 100;
    const cls = cond >= 1 && cond <= 3 ? 'down' : cond <= -1 && cond >= -3 ? 'up' : '';
    return { ...e, o, i, cond, mean, dist, cls };
  });

  if (collapsed || dispTyp === 'On Hover') {
    return (
      <div
        className="mtf-box mtf-compact"
        onClick={() => setCollapsed(false)}
        title="Detaylı MRC MTF tablosunu açmak için dokunun"
      >
        <span className="mtf-tag">MRC MTF</span>
        {computedRows.map((r, idx) => (
          <span key={idx} className="mtf-pill">
            <b>{r.shortTf}:</b>{' '}
            <span className={r.cls}>{SHORT_STAT[String(r.cond)] ?? '—'}</span>{' '}
            <small className={r.dist >= 0 ? 'up' : 'down'}>
              ({Number.isFinite(r.dist) ? `${r.dist >= 0 ? '+' : ''}${r.dist.toFixed(1)}%` : '—'})
            </small>
          </span>
        ))}
        <span className="mtf-caret">▲</span>
      </div>
    );
  }

  return (
    <div className="mtf-box">
      <div className="mtf-title" onClick={() => setCollapsed(true)} style={{ cursor: 'pointer' }}>
        <span>Mean Reversion Channel · Çoklu Zaman Dilimi (MTF)</span>
        <button className="mtf-close" onClick={(e) => { e.stopPropagation(); setCollapsed(true); }}>▾ Küçült</button>
      </div>
      <div className="mtf-scroll">
        <table>
          <thead>
            <tr>
              <th>Periyot</th>
              <th>Durum</th>
              <th>Ort. Fark</th>
              <th>S2 (Dış)</th>
              <th>S1 (İç)</th>
              <th>Mean</th>
              <th>R1 (İç)</th>
              <th>R2 (Dış)</th>
            </tr>
          </thead>
          <tbody>
            {computedRows.map((r, idx) => (
              <tr key={idx}>
                <td><b>{r.title}</b></td>
                <td className={r.cls}>{getMrcStat(r.cond)}</td>
                <td className={r.dist >= 0 ? 'up' : 'down'}>{Number.isFinite(r.dist) ? `${r.dist >= 0 ? '+' : ''}${r.dist.toFixed(2)}%` : '—'}</td>
                <td className="down">{formatMrcPrice(r.o.loband2[r.i])}</td>
                <td className="up">{formatMrcPrice(r.o.loband1[r.i])}</td>
                <td style={{ color: '#FFCD00', fontWeight: 600 }}>{formatMrcPrice(r.mean)}</td>
                <td className="up">{formatMrcPrice(r.o.upband1[r.i])}</td>
                <td className="down">{formatMrcPrice(r.o.upband2[r.i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
