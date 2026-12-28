import { useEffect, useState, type ComponentType } from 'react';
import { MoreHorizontal, WifiOff, X, Keyboard } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SHORTCUT_LIST } from '@/lib/shortcuts';

export type ShellNavItem = { key: string; label: string; short?: string | undefined; Icon: ComponentType<{ className?: string }>; badge?: number | undefined };

/** First link on every page: jumps keyboard and screen-reader users past the navigation. */
export function SkipLink({ target = 'main-content' }: { target?: string }) {
  return <a href={`#${target}`} className="skip-link" onClick={e => { e.preventDefault(); const el = document.getElementById(target); el?.focus(); el?.scrollIntoView({ block: 'start' }); }}>Skip to main content</a>;
}

/** Phone bottom navigation: the role's main sections plus "More". */
export function BottomNav({ items, current, moreActive, moreOpen, onGo, onMore }: {
  items: ShellNavItem[]; current: string; moreActive: boolean; moreOpen: boolean; onGo: (key: string) => void; onMore: () => void;
}) {
  const cell = (active: boolean) => `relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-tight transition-colors duration-200 ${active ? 'text-primary' : 'text-muted-foreground'}`;
  return <nav aria-label="Main sections" className="bottom-nav no-print fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
    <ul className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-1">
      {items.map(n => { const active = n.key === current; return <li key={n.key}>
        <button type="button" onClick={() => onGo(n.key)} aria-current={active ? 'page' : undefined} className={cell(active)}>
          <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-[background-color,transform] duration-300 ease-[var(--ease-spring)] ${active ? 'scale-100 bg-secondary' : 'scale-90'}`}><n.Icon className="h-5 w-5" /></span>
          <span className="max-w-full truncate">{n.short ?? n.label}</span>
          {!!n.badge && <span className="absolute right-2 top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] font-bold text-primary-foreground" aria-label={`${n.badge} new`}>{n.badge > 9 ? '9+' : n.badge}</span>}
        </button></li>; })}
      <li><button type="button" onClick={onMore} aria-haspopup="dialog" aria-expanded={moreOpen} aria-current={moreActive ? 'page' : undefined} className={cell(moreActive)}>
        <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-[background-color,transform] duration-300 ease-[var(--ease-spring)] ${moreActive ? 'scale-100 bg-secondary' : 'scale-90'}`}><MoreHorizontal className="h-5 w-5" /></span><span>More</span>
      </button></li>
    </ul>
  </nav>;
}

/** Global offline notice. Announced politely; dismissible; comes back on the next disconnect. */
export function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); if (navigator.onLine) setHidden(false); };
    update();
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return <div role="status" aria-live="polite" className="no-print">
    {!online && !hidden && <div className="flex items-center gap-2 border-b border-warning/40 bg-warning/15 px-4 py-2 text-sm">
      <WifiOff className="h-4 w-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">You are offline. Your changes and form drafts are kept on this device.</span>
      <button type="button" aria-label="Dismiss offline notice" onClick={() => setHidden(true)} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-warning/20"><X className="h-4 w-4" /></button>
    </div>}
  </div>;
}

export function Kbd({ children }: { children: string }) {
  return <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">{children}</kbd>;
}

/** "?" help: every keyboard shortcut. Focus returns to whatever opened it. */
export function ShortcutsDialog({ open, onOpenChange, manager }: { open: boolean; onOpenChange: (o: boolean) => void; manager: boolean }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle className="flex items-center gap-2"><Keyboard className="h-5 w-5 text-primary" />Keyboard shortcuts</DialogTitle>
      <DialogDescription>Shortcuts work anywhere except while you are typing in a field.</DialogDescription>
      <ul className="divide-y divide-border text-sm">
        {SHORTCUT_LIST.filter(s => manager || !s.managerOnly).map(s => <li key={s.label} className="flex items-center justify-between gap-3 py-2.5">
          <span>{s.label}</span>
          <span className="flex shrink-0 items-center gap-1">{s.keys.map((k, i) => <span key={k} className="flex items-center gap-1">{i > 0 && <span className="text-xs text-muted-foreground">{s.keys[0] === 'g' ? 'then' : '+'}</span>}<Kbd>{k}</Kbd></span>)}</span>
        </li>)}
      </ul>
    </DialogContent>
  </Dialog>;
}
