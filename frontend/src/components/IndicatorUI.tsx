import { useState } from 'react';
import { allDefinitions, getDefinition, loadCustom } from '../indicators/registry';
import { SOURCES } from '../indicators/ta';
import type { CustomIndicatorSource, IndicatorInstance, Template } from '../types';

export function IndicatorPicker(p: { onAdd: (defId: string) => void; onClose: () => void; onCustom: () => void }) {
  const [q, setQ] = useState('');
  const defs = allDefinitions().filter((d) => (d.name + d.shortName).toLowerCase().includes(q.toLowerCase()));
  const cats = [...new Set(defs.map((d) => d.category))];
  return (
    <div className="modal-bg" onClick={p.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>İndikatörler</h3>
          <button onClick={p.onClose}>✕</button>
        </div>
        <input autoFocus placeholder="Ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="ind-list">
          {cats.map((c) => (
            <div key={c}>
              <h4>{c}</h4>
              {defs.filter((d) => d.category === c).map((d) => (
                <button key={d.id} className="ind-item" onClick={() => p.onAdd(d.id)}>
                  <b>{d.shortName}</b> <span>{d.name}</span>
                  {d.description && <small>{d.description}</small>}
                </button>
              ))}
            </div>
          ))}
        </div>
        <button className="primary" onClick={p.onCustom}>+ Özel indikatör yaz / yükle</button>
      </div>
    </div>
  );
}

export function SettingsPanel(p: {
  inst: IndicatorInstance;
  onChange: (inst: IndicatorInstance) => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  const def = getDefinition(p.inst.defId);
  if (!def) return null;
  const set = (patch: Partial<IndicatorInstance>) => p.onChange({ ...p.inst, ...patch });
  const reset = () => {
    const params: IndicatorInstance['params'] = {};
    def.params.forEach((x) => (params[x.key] = x.default));
    set({ params });
  };
  return (
    <aside className="settings">
      <div className="modal-head">
        <h3>{def.shortName} ayarları</h3>
        <button onClick={p.onClose}>✕</button>
      </div>
      <section>
        <h4>Girdiler</h4>
        {def.params.map((ps) => {
          const v = p.inst.params[ps.key] ?? ps.default;
          const upd = (val: number | string | boolean) => set({ params: { ...p.inst.params, [ps.key]: val } });
          return (
            <label key={ps.key} className="row">
              <span>{ps.label}</span>
              {ps.type === 'number' && (
                <input type="number" value={Number(v)} min={ps.min} max={ps.max} step={ps.step ?? 1}
                  onChange={(e) => e.target.value !== '' && upd(Number(e.target.value))} />
              )}
              {ps.type === 'boolean' && <input type="checkbox" checked={Boolean(v)} onChange={(e) => upd(e.target.checked)} />}
              {(ps.type === 'select' || ps.type === 'source') && (
                <select value={String(v)} onChange={(e) => upd(e.target.value)}>
                  {(ps.type === 'source' ? [...SOURCES] : ps.options ?? []).map((o) => <option key={o}>{o}</option>)}
                </select>
              )}
            </label>
          );
        })}
      </section>
      <section>
        <h4>Stil</h4>
        {def.plots.map((pl) => {
          const s = p.inst.styles[pl.key] ?? { color: pl.color, lineWidth: pl.lineWidth ?? 1, visible: true };
          const upd = (patch: Partial<typeof s>) => set({ styles: { ...p.inst.styles, [pl.key]: { ...s, ...patch } } });
          return (
            <div key={pl.key} className="row">
              <input type="checkbox" checked={s.visible} onChange={(e) => upd({ visible: e.target.checked })} />
              <span>{pl.label}</span>
              <input type="color" value={toHex(s.color)} onChange={(e) => upd({ color: e.target.value })} />
              {pl.type !== 'histogram' && (
                <select value={s.lineWidth} onChange={(e) => upd({ lineWidth: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
                </select>
              )}
            </div>
          );
        })}
        {def.fills?.map((f) => (
          <div key={f.key} className="row">
            <span>{f.label}</span>
            <input type="color" value={toHex(p.inst.fills[f.key] ?? f.color)}
              onChange={(e) => set({ fills: { ...p.inst.fills, [f.key]: hexToRgba(e.target.value, 0.12) } })} />
          </div>
        ))}
      </section>
      <div className="row">
        <button onClick={reset}>Varsayılana dön</button>
        <button className="danger" onClick={p.onRemove}>Kaldır</button>
      </div>
    </aside>
  );
}

const TEMPLATE_EXAMPLE = `// 'ta' kütüphanesi hazır: ta.sma, ta.ema, ta.rma, ta.wma, ta.stdev, ta.rsi, ta.atr,
// ta.supersmoother, ta.highest, ta.lowest, ta.tr, ta.close(bars), ta.hlc3(bars), ta.nz ...
return {
  id: 'hull',
  name: 'Hull Moving Average',
  shortName: 'HMA',
  overlay: true,
  params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 55 }],
  plots: [{ key: 'hma', label: 'HMA', type: 'line', color: '#00bcd4', lineWidth: 2 }],
  compute(bars, p) {
    const src = ta.close(bars);
    const n = p.length;
    const raw = ta.sub(ta.mul(ta.wma(src, Math.floor(n / 2)), 2), ta.wma(src, n));
    return { hma: ta.wma(raw, Math.round(Math.sqrt(n))) };
  },
};`;

export function CustomIndicatorEditor(p: { list: CustomIndicatorSource[]; onSave: (l: CustomIndicatorSource[]) => void; onClose: () => void }) {
  const [code, setCode] = useState(TEMPLATE_EXAMPLE);
  const [msg, setMsg] = useState('');
  const save = () => {
    try {
      const def = loadCustom({ id: 'tmp', code });
      p.onSave([...p.list.filter((x) => x.id !== def.id), { id: def.id, code }]);
      setMsg(`✓ "${def.name}" eklendi. İndikatör listesinde "Kullanıcı" altında.`);
    } catch (e) {
      setMsg('Hata: ' + (e as Error).message);
    }
  };
  return (
    <div className="modal-bg" onClick={p.onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>Özel indikatör</h3><button onClick={p.onClose}>✕</button></div>
        <p className="muted">Pine Script kodunu bu formata uyarlayın. Kod yerelde çalışır ve Mac/iPhone arasında senkronlanır.</p>
        <textarea spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        <div className="row">
          <button className="primary" onClick={save}>Kaydet ve yükle</button>
          <span>{msg}</span>
        </div>
        {p.list.length > 0 && (
          <div>
            <h4>Yüklü özel indikatörler</h4>
            {p.list.map((c) => (
              <div key={c.id} className="row">
                <code>{c.id}</code>
                <button onClick={() => setCode(c.code)}>Düzenle</button>
                <button className="danger" onClick={() => p.onSave(p.list.filter((x) => x.id !== c.id))}>Sil</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function TemplatesDialog(p: { templates: Template[]; current: IndicatorInstance[]; onSave: (t: Template[]) => void; onApply: (t: Template) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  return (
    <div className="modal-bg" onClick={p.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>İndikatör şablonları</h3><button onClick={p.onClose}>✕</button></div>
        <div className="row">
          <input placeholder="Şablon adı" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="primary" disabled={!name.trim()} onClick={() => {
            p.onSave([...p.templates.filter((t) => t.name !== name.trim()), { name: name.trim(), indicators: p.current }]);
            setName('');
          }}>Mevcut düzeni kaydet</button>
        </div>
        {p.templates.map((t) => (
          <div key={t.name} className="row">
            <b>{t.name}</b>
            <small className="muted">{t.indicators.map((i) => getDefinition(i.defId)?.shortName ?? i.defId).join(', ')}</small>
            <span className="spacer" />
            <button onClick={() => p.onApply(t)}>Uygula</button>
            <button className="danger" onClick={() => p.onSave(p.templates.filter((x) => x.name !== t.name))}>Sil</button>
          </div>
        ))}
        {!p.templates.length && <p className="muted">Henüz şablon yok.</p>}
      </div>
    </div>
  );
}

function toHex(c: string): string {
  if (c.startsWith('#')) return c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c.slice(0, 7);
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return '#ffffff';
  return '#' + m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('');
}
function hexToRgba(h: string, a: number) {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function LiveDataModal(p: {
  status: { realtime: boolean; username: string | null; mode: string };
  onSave: (payload: { session_id?: string; session_sign?: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [sessionId, setSessionId] = useState('');
  const [sessionSign, setSessionSign] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (clear = false) => {
    setBusy(true);
    setMsg('Kontrol ediliyor…');
    try {
      await p.onSave(clear ? { session_id: '', session_sign: '' } : { session_id: sessionId, session_sign: sessionSign });
      setMsg(clear ? 'Ücretsiz (15dk gecikmeli) moda geçildi.' : '✓ Gerçek zamanlı TradingView oturumu bağlandı!');
      if (!clear) { setSessionId(''); setSessionSign(''); }
    } catch (e) {
      setMsg('Hata: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-bg" onClick={p.onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>⚡ TradingView BIST Canlı Veri Bağlantısı</h3>
          <button onClick={p.onClose}>✕</button>
        </div>
        <div className="row">
          <span>Aktif Veri Akışı:</span>
          <b className={p.status.realtime ? 'up' : ''}>
            {p.status.mode}{p.status.username ? ` (${p.status.username})` : ''}
          </b>
        </div>
        <p className="muted" style={{ margin: '4px 0', lineHeight: 1.45 }}>
          Sistem yalnızca <b>TradingView BIST</b> veri akışını kullanır (Yahoo Finance devre dışıdır).
          Varsayılan ücretsiz modda Borsa İstanbul kuralları gereği veriler <b>15 dakika gecikmeli</b> gelir.
          TradingView hesabınıza aylık <b>$2 Borsa İstanbul (BIST) gerçek zamanlı veri paketi</b> ekleyip
          tarayıcı çerezlerinizdeki <code>sessionid</code> değerini aşağıya girerseniz veriler <b>0 sn gecikmeyle (anlık)</b> akar:
        </p>
        <label className="row">
          <span>TradingView <code>sessionid</code></span>
          <input
            style={{ width: 260 }}
            placeholder="tarayıcı çerezindeki sessionid değeri"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
          />
        </label>
        <label className="row">
          <span><code>sessionid_sign</code> (opsiyonel)</span>
          <input
            style={{ width: 260 }}
            placeholder="varsa sessionid_sign çerezi"
            value={sessionSign}
            onChange={(e) => setSessionSign(e.target.value)}
          />
        </label>
        <div className="row">
          <button className="primary" disabled={busy || !sessionId.trim()} onClick={() => submit(false)}>
            Canlı Oturumu Bağla
          </button>
          {p.status.realtime && (
            <button className="danger" disabled={busy} onClick={() => submit(true)}>
              Oturumu Kaldır (15dk Moda Dön)
            </button>
          )}
          <span>{msg}</span>
        </div>
      </div>
    </div>
  );
}
