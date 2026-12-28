import { useEffect, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';

/** Debounces a value (default 150 ms). */
export function useDebounced<T>(value: T, ms = 150) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Search field with icon and clear button. Escape clears; Enter calls onEnter. */
export function CatalogSearch({ value, onChange, placeholder = 'Search items', autoFocus, onEnter, label = 'Search catalog' }: {
  value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; onEnter?: () => void; label?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); }
    if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); }
  };
  return <div className="relative w-full">
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    <input type="search" aria-label={label} autoFocus={autoFocus} className="input-premium py-2 pl-9 pr-9" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} onKeyDown={onKey} />
    {value && <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
  </div>;
}

/** Wraps matched query words in <mark>. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const w = query.toLowerCase().trim().split(/\s+/).filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!w.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${w.join('|')})`, 'gi'));
  return <>{parts.map((p, i) => i % 2 ? <mark key={i} className="rounded bg-primary/20 px-0.5 text-foreground">{p}</mark> : p)}</>;
}
