import { fmtNum } from '../chart/format';
import { computeMrc, ZONE_LABELS } from '../indicators/defs/mrc';
import type { Bar, IndicatorInstance } from '../types';

export default function MtfPanel(p: { mrcInst: IndicatorInstance | undefined; currentTf: string; bars: Bar[]; htf: Record<string, Bar[]> }) {
  if (!p.mrcInst || !p.mrcInst.visible || !p.mrcInst.params.mtf) return null;
  const rows: [string, string, Bar[]][] = [
    ['Grafik (' + p.currentTf + ')', p.currentTf, p.bars],
    ...(p.currentTf !== '1d' && p.htf['1d'] ? [['Günlük (1d)', '1d', p.htf['1d']] as [string, string, Bar[]]] : []),
    ...(p.currentTf !== '1w' && p.htf['1w'] ? [['Haftalık (1w)', '1w', p.htf['1w']] as [string, string, Bar[]]] : []),
  ];
  return (
    <div className="mtf-box">
      <div className="mtf-title">MRC Çoklu Zaman Dilimi</div>
      <table>
        <thead>
          <tr><th>Periyot</th><th>Kapanış</th><th>Fark %</th><th>S2 (Dış)</th><th>S1 (İç)</th><th>Mean</th><th>R1 (İç)</th><th>R2 (Dış)</th><th>Durum</th></tr>
        </thead>
        <tbody>
          {rows.map(([label, k, b]) => {
            if (!b.length) return null;
            const o = computeMrc(b, p.mrcInst!.params);
            const i = b.length - 1;
            const z = o.condition[i];
            const dist = ((b[i].close - o.meanline[i]) / b[i].close) * 100;
            const cls = z >= 1 && z <= 3 ? 'down' : z <= -1 && z >= -3 ? 'up' : '';
            return (
              <tr key={k}>
                <td><b>{label}</b></td>
                <td>{fmtNum(b[i].close)}</td>
                <td className={dist >= 0 ? 'up' : 'down'}>{Number.isFinite(dist) ? `${dist >= 0 ? '+' : ''}${dist.toFixed(2)}%` : '—'}</td>
                <td className="up">{fmtNum(o.loband2[i])}</td>
                <td>{fmtNum(o.loband1[i])}</td>
                <td style={{ color: '#ffcd00' }}>{fmtNum(o.meanline[i])}</td>
                <td>{fmtNum(o.upband1[i])}</td>
                <td className="down">{fmtNum(o.upband2[i])}</td>
                <td className={cls}>{ZONE_LABELS[String(z)] ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
