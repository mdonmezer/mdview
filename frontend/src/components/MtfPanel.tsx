import { fmtNum } from '../chart/format';
import { computeMrc, getAutoMtfTfs, ZONE_LABELS } from '../indicators/defs/mrc';
import type { Bar, IndicatorInstance } from '../types';

const TF_NAMES: Record<string, string> = {
  '1m': '1dk', '5m': '5dk', '15m': '15dk', '30m': '30dk',
  '1h': '1s', '2h': '2s', '4h': '4s', '1d': 'Günlük (D)', '1w': 'Haftalık (W)', '1M': 'Aylık (M)',
};

export default function MtfPanel(p: { mrcInst: IndicatorInstance | undefined; currentTf: string; bars: Bar[]; htf: Record<string, Bar[]> }) {
  if (!p.mrcInst || !p.mrcInst.visible || p.mrcInst.params.mtf === false) return null;
  const isCustom = p.mrcInst.params.mtfMode === 'Custom (G/H)';
  const [tf1, tf2] = isCustom ? ['1d', '1w'] : getAutoMtfTfs(p.currentTf);

  const rows: [string, string, Bar[]][] = [
    [`${TF_NAMES[p.currentTf] ?? p.currentTf} (Aktif)`, p.currentTf, p.bars],
  ];
  if (tf1 !== p.currentTf && p.htf[tf1]?.length) {
    rows.push([TF_NAMES[tf1] ?? tf1, tf1, p.htf[tf1]]);
  }
  if (tf2 !== p.currentTf && tf2 !== tf1 && p.htf[tf2]?.length) {
    rows.push([TF_NAMES[tf2] ?? tf2, tf2, p.htf[tf2]]);
  }

  return (
    <div className="mtf-box">
      <div className="mtf-title">Mean Reversion Channel · MTF Analizi</div>
      <table>
        <thead>
          <tr><th>Periyot</th><th>Kapanış</th><th>Ort. Uzaklık</th><th>S2 (Dış)</th><th>S1 (İç)</th><th>Mean</th><th>R1 (İç)</th><th>R2 (Dış)</th><th>Durum</th></tr>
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
