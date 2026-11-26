import { useMemo, useState } from 'react';
import type { SymbolInfo } from '../api';

interface Props {
  symbols: SymbolInfo[];
  current: string;
  favorites: string[];
  recent: string[];
  onSelect: (s: string) => void;
  onToggleFav: (s: string) => void;
  open: boolean;
  onClose: () => void;
}

const norm = (s: string) => s.toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export default function Sidebar(p: Props) {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'fav' | 'all' | 'recent'>('fav');
  const byCode = useMemo(() => new Map(p.symbols.map((s) => [s.symbol, s])), [p.symbols]);

  const list = useMemo(() => {
    if (q.trim()) {
      const n = norm(q.trim());
      const starts = p.symbols.filter((s) => s.symbol.startsWith(n));
      const rest = p.symbols.filter((s) => !s.symbol.startsWith(n) && (s.symbol.includes(n) || norm(s.name).includes(n)));
      const out = [...starts, ...rest].slice(0, 200);
      if (!byCode.has(n) && /^[A-Z0-9]{3,8}$/.test(n)) out.unshift({ symbol: n, name: 'Elle gir', type: '' });
      return out;
    }
    const codes = tab === 'fav' ? p.favorites : tab === 'recent' ? p.recent : p.symbols.map((s) => s.symbol);
    return codes.map((c) => byCode.get(c) ?? { symbol: c, name: '', type: '' });
  }, [q, tab, p.symbols, p.favorites, p.recent, byCode]);

  return (
    <aside className={`sidebar ${p.open ? 'open' : ''}`}>
      <div className="side-head">
        <input placeholder="Hisse ara (THYAO, Aselsan…)" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) { p.onSelect(list[0].symbol); setQ(''); } }} />
        <button className="only-mobile" onClick={p.onClose}>✕</button>
      </div>
      {!q && (
        <div className="tabs">
          <button className={tab === 'fav' ? 'on' : ''} onClick={() => setTab('fav')}>★ Favoriler</button>
          <button className={tab === 'recent' ? 'on' : ''} onClick={() => setTab('recent')}>Son</button>
          <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>Tümü ({p.symbols.length})</button>
        </div>
      )}
      <ul className="sym-list">
        {list.map((s) => (
          <li key={s.symbol} className={s.symbol === p.current ? 'active' : ''} onClick={() => { p.onSelect(s.symbol); setQ(''); }}>
            <div>
              <b>{s.symbol}</b>
              <small>{s.name}</small>
            </div>
            <button className={`star ${p.favorites.includes(s.symbol) ? 'on' : ''}`}
              onClick={(e) => { e.stopPropagation(); p.onToggleFav(s.symbol); }}>★</button>
          </li>
        ))}
        {!list.length && <li className="muted">Liste boş</li>}
      </ul>
    </aside>
  );
}
