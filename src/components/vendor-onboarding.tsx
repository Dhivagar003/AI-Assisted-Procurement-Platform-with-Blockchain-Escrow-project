import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Lock, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { businessCategories, findApp, takePendingApp } from '@/lib/business-type';
import { catalogFor, filterCategories } from '@/lib/catalog';
import { CatalogSearch, useDebounced } from './catalog-search';
import { completeVendorSetup } from '@/lib/sourcing-actions';
import type { Profile } from '@/lib/types';
import { useConfirm } from './portal/confirm';

/** One-time vendor setup. Shows the workspace once the vendor has chosen a business type and categories. */
export function VendorOnboardingGate({ profile, children }: { profile: Profile; children: ReactNode }) {
  if (profile.business_type) return <>{children}</>;
  return <VendorOnboarding />;
}

function VendorOnboarding() {
  const [type, setType] = useState<string | null>(null);
  useEffect(() => { const pending = takePendingApp(); if (pending) setType(pending); }, []);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const queries = useQueryClient();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const all = type ? catalogFor(type) : [];
  const cats = useMemo(() => filterCategories(all, dq).map(r => ({ slug: r.category.slug, name: r.category.name, count: r.category.items.length, matches: r.matches.map(m => m.name) })), [all, dq]);
  const toggle = (c: string) => setPicked(p => p.includes(c) ? p.filter(x => x !== c) : [...p, c]);
  async function save() {
    if (!type) return;
    const ok = await confirm({ title: 'Save permanently?', description: `${findApp(type)?.name} · ${picked.length} categor${picked.length === 1 ? 'y' : 'ies'}. You cannot change your business type later.`, confirmLabel: 'Save and open workspace' });
    if (!ok) return;
    setBusy(true);
    try { await completeVendorSetup({ data: { business_type: type, categories: picked } }); await queries.invalidateQueries(); toast.success('Your workspace is ready. Switch on the items you have in stock.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(false); }
  }
  return <div className="min-h-dvh bg-role-wash"><main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-[var(--page-pad)] pt-[calc(clamp(1.5rem,6vw,3rem)+var(--safe-top))] pb-[calc(3rem+var(--safe-bottom))] focus:outline-none">
    <span className="role-badge">Vendor · Step {type ? 2 : 1} of 2</span>
    <h1 className="mt-3 text-fluid-title font-extrabold tracking-tight">{type ? 'What do you sell?' : 'Choose your business'}</h1>
    <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4" />This choice is permanent and can't be changed later.</p>
    {!type ? <div className="mt-8 space-y-6">{businessCategories.map(g => <section key={g.slug}>
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">{g.title}</h2>
      <div className="grid gap-2 sm:grid-cols-3">{g.options.map(o => <button type="button" key={o.slug} onClick={() => { setType(o.slug); setPicked([]); setQ(''); }} className="rounded-xl border border-border bg-card p-4 text-left font-medium transition hover:-translate-y-0.5 hover:border-primary">{o.name}</button>)}</div>
    </section>)}</div> : <div className="mt-8">
      <button type="button" onClick={() => setType(null)} className="mb-4 flex items-center gap-1 text-sm text-primary"><ArrowLeft className="h-4 w-4" />{findApp(type)?.name} · change</button>
      {all.length === 0 ? <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">The catalog for {findApp(type)?.name} could not be loaded. Go back and choose your business again.</p> :
        <>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center"><CatalogSearch value={q} onChange={setQ} placeholder="Search categories or items" />
          <div className="flex gap-2"><Button variant="outline" size="sm" disabled={!cats.length} onClick={() => setPicked(p => [...new Set([...p, ...cats.map(c => c.slug)])])}>Select all shown</Button><Button variant="ghost" size="sm" disabled={!picked.length} onClick={() => setPicked([])}>Clear</Button></div></div>
        {cats.length === 0 && <div className="flex items-center justify-between rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground"><span>No categories match “{dq.trim()}”</span><Button size="sm" variant="outline" onClick={() => setQ('')}>Clear</Button></div>}
        <div className="grid gap-2 sm:grid-cols-2">{cats.map(c => { const on = picked.includes(c.slug); return <button type="button" key={c.slug} aria-pressed={on} onClick={() => toggle(c.slug)} className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition ${on ? 'border-primary bg-secondary' : 'border-border bg-card hover:border-primary'}`}><span><span className="block font-medium">{c.name}</span><span className="text-xs text-muted-foreground">{c.count} items</span>{dq.trim() && c.matches.length > 0 && <span className="mt-1 block text-xs text-primary">Matches: {c.matches.slice(0, 3).join(', ')}{c.matches.length > 3 ? ` +${c.matches.length - 3} more` : ''}</span>}</span>{on && <Check className="h-4 w-4 shrink-0 text-primary" />}</button>; })}</div>
        {picked.length > 0 && <p className="mt-3 text-xs text-muted-foreground">{picked.length} selected</p>}</>}
      <div className="form-actionbar mt-8 max-sm:pb-[calc(0.75rem+var(--safe-bottom))]"><Button size="lg" className="w-full" disabled={!picked.length || busy} aria-busy={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and open workspace'}</Button></div>
    </div>}
  </main></div>;
}
