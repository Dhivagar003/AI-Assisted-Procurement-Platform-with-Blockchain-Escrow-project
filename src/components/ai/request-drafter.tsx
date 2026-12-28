import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useFlow } from '@/lib/flow';
import type { VoiceLang } from '@/lib/speech';
import { draftRequest, getAiSettings, type DraftLine, type RequestDraft } from '@/services/llm-service';
import { AiApprovalGate } from './approval-gate';
import { VoiceTextInput } from './voice-input';
import { FlowMessage, useSvc } from '@/components/trust/kit';

/**
 * "Ask AI to draft this request": type or speak (English or Tamil) → draft lines from the business's catalog →
 * the manager approves, edits quantities or rejects. Nothing is added to the request without approval.
 */
export function RequestDrafter({ businessType, onAdd }: { businessType: string | null; onAdd: (lines: DraftLine[], draft: RequestDraft) => void }) {
  const settings = useSvc(['ai-settings'], getAiSettings);
  const [lang, setLang] = useState<VoiceLang>('en');
  useEffect(() => { if (settings.data?.language) setLang(settings.data.language); }, [settings.data?.language]);
  const [text, setText] = useState('');
  const flow = useFlow<RequestDraft>();
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [edited, setEdited] = useState(false);
  const draft = flow.state.status === 'needs_approval' ? flow.state.data : undefined;
  useEffect(() => { setLines(draft?.lines ?? []); setEdited(false); }, [draft]);
  if (settings.data && !settings.data.features.request_draft) return null;

  const ask = (t: string) => { if (t.trim()) void flow.run(() => draftRequest(t, businessType ?? '', lang)); };
  const qty = (k: number, v: number) => { setLines(ls => ls.map((l, i) => i === k ? { ...l, quantity: Math.max(1, Math.round(v) || 1) } : l)); setEdited(true); };
  return <section aria-label="Ask AI to draft this request" className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
    <div className="flex flex-wrap items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><h2 className="font-semibold">Ask AI to draft this request</h2></div>
    <p className="text-sm text-muted-foreground">Type or say what you need, for example “2 laser welders and 1 carat scale, urgent”. You check the draft before anything is added.</p>
    <VoiceTextInput label="What do you need?" value={text} onChange={setText} onSubmit={ask} lang={lang} onLangChange={setLang} busy={flow.state.status === 'loading'}
      submitLabel="Draft request" placeholder={lang === 'ta' ? 'உதா: இரண்டு வெல்டர் மற்றும் ஒரு தராசு' : 'e.g. 2 laser welders and 1 carat scale'} rows={2} />
    <FlowMessage state={flow.state} onRetry={() => ask(text)} />
    {draft && <AiApprovalGate feature="request_draft" summary={`Drafted ${lines.length} item${lines.length === 1 ? '' : 's'}: ${lines.map(l => `${l.quantity} × ${l.item}`).join(', ')}`}
      detail={text.slice(0, 200)} approveLabel="Add to request" approveDecision={edited ? 'edited' : 'approved'} quiet
      onApprove={() => { onAdd(lines, draft); flow.reset(); setText(''); }} onReject={() => flow.reset()}>
      <p className="text-xs text-muted-foreground">Understood: {draft.understood} · <span className="font-medium">{draft.source}</span></p>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">{lines.map((l, k) => <li key={l.item_slug} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
        <span className="min-w-0 flex-1"><b className="font-medium">{l.item}</b><span className="block text-xs text-muted-foreground">{l.category}</span></span>
        <label className="flex items-center gap-2 text-xs">Qty<input type="number" inputMode="numeric" min={1} className="input-premium w-20 py-1.5" value={l.quantity} onChange={e => qty(k, Number(e.target.value))} aria-label={`Quantity for ${l.item}`} /></label>
      </li>)}</ul>
      {draft.urgency === 'urgent' && <p className="text-xs font-semibold text-destructive">Marked urgent</p>}
    </AiApprovalGate>}
  </section>;
}
