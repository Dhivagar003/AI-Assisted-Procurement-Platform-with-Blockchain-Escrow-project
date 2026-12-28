import { useEffect, useId, type KeyboardEvent } from 'react';
import { Loader2, Mic, MicOff, Send, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSpeech, VOICE_LANG_LABEL, type VoiceLang, type VoiceState } from '@/lib/speech';

const COPY: Record<VoiceLang, Partial<Record<VoiceState, string>> & { mic: string; stop: string }> = {
  en: {
    mic: 'Speak', stop: 'Stop',
    listening: 'Listening… speak now.',
    thinking: 'Thinking…',
    not_understood: "Sorry, I couldn't understand that. Try again, or type it instead.",
    denied: 'Microphone permission is blocked. Allow it from the lock icon next to the web address, or type instead.',
    unsupported: "Voice input isn't available in this browser. Type your message instead.",
    error: 'Voice input stopped. Try again, or type instead.',
  },
  ta: {
    mic: 'பேசவும்', stop: 'நிறுத்து',
    listening: 'கேட்கிறேன்… இப்போது பேசுங்கள்.',
    thinking: 'யோசிக்கிறேன்…',
    not_understood: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் பேசுங்கள் அல்லது தட்டச்சு செய்யுங்கள்.',
    denied: 'மைக்ரோஃபோன் அனுமதி தடுக்கப்பட்டுள்ளது. முகவரிக்கு அருகிலுள்ள பூட்டு ஐகானில் அனுமதிக்கவும், அல்லது தட்டச்சு செய்யவும்.',
    unsupported: 'இந்த உலாவியில் குரல் உள்ளீடு இல்லை. தட்டச்சு செய்யுங்கள்.',
    error: 'குரல் உள்ளீடு நின்றது. மீண்டும் முயலவும் அல்லது தட்டச்சு செய்யவும்.',
  },
};

/**
 * Text box + microphone (English or Tamil). Speech fills the box; with `autoSubmit` it is sent right away.
 * States: listening, thinking (while `busy`), could not understand, microphone permission denied, unsupported (typed fallback).
 */
export function VoiceTextInput({ value, onChange, onSubmit, lang, onLangChange, busy = false, placeholder, label, submitLabel = 'Send', rows = 2, autoSubmit = false, disabled = false }: {
  value: string; onChange: (v: string) => void; onSubmit: (text: string) => void; lang: VoiceLang; onLangChange: (l: VoiceLang) => void;
  busy?: boolean; placeholder?: string; label: string; submitLabel?: string; rows?: number; autoSubmit?: boolean; disabled?: boolean;
}) {
  const id = useId();
  const speech = useSpeech({ lang, onFinal: text => { onChange(text); if (autoSubmit) onSubmit(text); } });
  const state: VoiceState = busy ? 'thinking' : speech.state;
  const t = COPY[lang];
  const listening = speech.state === 'listening';
  useEffect(() => { if (speech.supported === false && speech.state === 'idle') speech.setState('unsupported'); }, [speech.supported]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => { const v = value.trim(); if (v && !busy) onSubmit(v); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && rows <= 2) { e.preventDefault(); send(); } };
  const msg = state === 'idle' ? null : t[state];
  const bad = state === 'denied' || state === 'not_understood' || state === 'error' || state === 'unsupported';
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label className="text-sm font-medium" htmlFor={id}>{label}</label>
      <div role="group" aria-label="Voice language" className="flex rounded-full border border-border p-0.5 text-xs">
        {(['en', 'ta'] as const).map(l => <button key={l} type="button" aria-pressed={lang === l} onClick={() => { onLangChange(l); speech.reset(); }}
          className={`rounded-full px-2.5 py-1 font-semibold ${lang === l ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{VOICE_LANG_LABEL[l]}</button>)}
      </div>
    </div>
    <div className="flex items-end gap-2">
      <textarea id={id} rows={rows} value={listening && speech.interim ? speech.interim : value} disabled={disabled} lang={lang === 'ta' ? 'ta' : 'en'}
        onChange={e => { onChange(e.target.value); if (bad) speech.reset(); }} onKeyDown={onKey} placeholder={placeholder} className="input-premium min-h-11 flex-1 resize-none py-2.5 text-sm" />
      <Button type="button" size="icon" variant={listening ? 'destructive' : 'outline'} disabled={disabled || busy || speech.supported === false}
        aria-label={listening ? t.stop : `${t.mic} (${VOICE_LANG_LABEL[lang]})`} aria-pressed={listening} className={listening ? 'mic-live' : ''}
        onClick={() => (listening ? speech.stop() : speech.start())}>
        {listening ? <Square /> : speech.state === 'denied' || speech.supported === false ? <MicOff /> : <Mic />}
      </Button>
      <Button type="button" size="icon" disabled={disabled || busy || !value.trim()} onClick={send} aria-label={submitLabel}>{busy ? <Loader2 className="animate-spin" /> : <Send />}</Button>
    </div>
    <p aria-live="polite" className={`min-h-4 text-xs ${bad ? 'text-destructive' : 'text-muted-foreground'}`}>
      {state === 'listening' && <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-destructive align-middle" />}{msg}
    </p>
  </div>;
}
