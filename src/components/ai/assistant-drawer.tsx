import { useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Sparkles, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/portal/confirm';
import { useLocalList } from '@/lib/delivery/ui-state';
import { getUser } from '@/lib/local/auth';
import type { LoginRole } from '@/lib/business-rules';
import type { VoiceLang } from '@/lib/speech';
import { askAssistant, ASSISTANT_PROMPTS, getAiSettings, type ChatTurn } from '@/services/llm-service';
import { FlowMessage, useSvc } from '@/components/trust/kit';
import { useFlow } from '@/lib/flow';
import { VoiceTextInput } from './voice-input';

type Turn = ChatTurn & { id: string; at: string };
const chatKey = (uid: string) => `ai.chat.${uid}`;
const T = {
  en: { title: 'AI assistant', intro: 'Ask about requests, quotes, invoices, deliveries, codes or security. I only explain and draft — you decide.', prompts: 'Try asking', label: 'Your question', placeholder: 'Type or tap the mic…', clear: 'Clear chat', typing: 'Assistant is typing' },
  ta: { title: 'AI உதவியாளர்', intro: 'கோரிக்கைகள், விலைப்புள்ளிகள், விலைப்பட்டியல்கள், டெலிவரி, குறியீடுகள், பாதுகாப்பு பற்றிக் கேளுங்கள். நான் விளக்கி வரைவு மட்டுமே செய்வேன் — முடிவு உங்களுடையது.', prompts: 'இப்படிக் கேளுங்கள்', label: 'உங்கள் கேள்வி', placeholder: 'தட்டச்சு செய்யவும் அல்லது மைக்கைத் தட்டவும்…', clear: 'அரட்டையை அழி', typing: 'உதவியாளர் தட்டச்சு செய்கிறார்' },
};

/** Floating assistant button and side drawer chat, for every role. */
export function AssistantDrawer({ role }: { role: LoginRole }) {
  const [open, setOpen] = useState(false);
  const uid = getUser()?.id ?? 'guest';
  const [turns, setTurns] = useLocalList<Turn>(chatKey(uid));
  const settings = useSvc(['ai-settings'], getAiSettings);
  const [lang, setLang] = useState<VoiceLang>('en');
  useEffect(() => { if (settings.data?.language) setLang(settings.data.language); }, [settings.data?.language]);
  const [text, setText] = useState('');
  const flow = useFlow<{ reply: string; source: string }>();
  const confirm = useConfirm();
  const end = useRef<HTMLDivElement>(null);
  const t = T[lang];
  const enabled = settings.data?.features.assistant ?? true;
  useEffect(() => { if (open) requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' })); }, [open, turns.length, flow.state.status]);

  const ask = async (question: string, history: Turn[]) => {
    const r = await flow.run(() => askAssistant(role, history, { lang }));
    if (r?.status === 'success') setTurns(list => [...list, { id: crypto.randomUUID(), from: 'ai', text: r.data.reply, at: new Date().toISOString() }]);
    return question;
  };
  const send = (q: string) => {
    const question = q.trim(); if (!question || flow.state.status === 'loading') return;
    const mine: Turn = { id: crypto.randomUUID(), from: 'you', text: question, at: new Date().toISOString() };
    const history = [...turns, mine];
    setTurns(history); setText('');
    void ask(question, history);
  };
  const retry = () => { const last = [...turns].reverse().find(x => x.from === 'you'); if (last) void ask(last.text, turns); };
  const clear = async () => {
    if (!turns.length) return;
    if (!(await confirm({ title: lang === 'ta' ? 'அரட்டையை அழிக்கவா?' : 'Clear this chat?', description: lang === 'ta' ? 'இந்தச் சாதனத்திலிருந்து எல்லா செய்திகளும் நீக்கப்படும்.' : 'Every message in this chat is removed from this device.', confirmLabel: t.clear, destructive: true }))) return;
    setTurns([]); flow.reset(); toast.success(lang === 'ta' ? 'அரட்டை அழிக்கப்பட்டது.' : 'Chat cleared.');
  };
  const prompts = ASSISTANT_PROMPTS[role]?.[lang] ?? [];

  return <>
    <button type="button" className="assistant-fab no-print" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label="Open AI assistant">
      <Sparkles className="h-4 w-4" /><span className="max-sm:sr-only">Ask AI</span>
    </button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <div className="flex items-start gap-3 border-b border-border p-4 pr-12">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Bot className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><SheetTitle className="flex flex-wrap items-center gap-2">{t.title}</SheetTitle>
            <SheetDescription className="text-xs">Answers are suggestions; nothing happens without your click.</SheetDescription></div>
          <Button size="sm" variant="ghost" onClick={() => void clear()} disabled={!turns.length} aria-label={t.clear}><Trash2 /><span className="max-sm:sr-only">{t.clear}</span></Button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" aria-live="polite">
          {!enabled && <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">The assistant is switched off in AI settings. Turn it on in AI activity → Settings.</p>}
          {turns.length === 0 && <div className="space-y-3">
            <p className="rounded-lg bg-secondary/60 p-3 text-sm">{t.intro}</p>
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{t.prompts}</p>
            <div className="flex flex-col gap-2">{prompts.map(p => <button key={p} type="button" disabled={!enabled} onClick={() => send(p)} className="rounded-lg border border-border bg-card px-3 py-2 text-left text-sm hover:border-primary disabled:opacity-50">{p}</button>)}</div>
          </div>}
          {turns.map(m => <Message key={m.id} turn={m} />)}
          {flow.state.status === 'loading' && <div role="status" aria-label={t.typing} className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary"><Bot className="h-4 w-4 text-primary" /></span>
            <span className="flex items-center gap-1 rounded-2xl bg-secondary px-3 py-2.5"><span className="typing-dot" /><span className="typing-dot [animation-delay:.15s]" /><span className="typing-dot [animation-delay:.3s]" /></span></div>}
          <FlowMessage state={flow.state} onRetry={retry} />
          <div ref={end} />
        </div>
        <div className="space-y-2 border-t border-border p-4 pb-[calc(1rem+var(--safe-bottom,0px))]">
          <VoiceTextInput label={t.label} value={text} onChange={setText} onSubmit={send} lang={lang} onLangChange={setLang} busy={flow.state.status === 'loading'} placeholder={t.placeholder} autoSubmit disabled={!enabled} />
        </div>
      </SheetContent>
    </Sheet>
  </>;
}

function Message({ turn }: { turn: Turn }) {
  const [copied, setCopied] = useState(false);
  const mine = turn.from === 'you';
  const copy = () => { void navigator.clipboard?.writeText(turn.text).then(() => { setCopied(true); toast.success('Copied'); setTimeout(() => setCopied(false), 1500); }, () => toast.error('Copy is not available here.')); };
  return <div className={`flex items-start gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${mine ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}>{mine ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4 text-primary" />}</span>
    <div className={`max-w-[85%] space-y-1 ${mine ? 'items-end text-right' : ''}`}>
      <p className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-left text-sm ${mine ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'}`}>{turn.text}</p>
      {!mine && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={copy} aria-label="Copy reply">{copied ? <Check className="text-success" /> : <Copy />}Copy</Button>}
    </div>
  </div>;
}

