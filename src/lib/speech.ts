/**
 * Voice input with the browser speech recognition API (English and Tamil), typed fallback when it is missing.
 * Frontend only: the browser does the recognition; nothing is sent by this app.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceLang = 'en' | 'ta';
export const SPEECH_LANG: Record<VoiceLang, string> = { en: 'en-IN', ta: 'ta-IN' };
export const VOICE_LANG_LABEL: Record<VoiceLang, string> = { en: 'English', ta: 'தமிழ்' };

/** idle → listening → (thinking, set by the screen) | not_understood | denied | unsupported | error */
export type VoiceState = 'idle' | 'listening' | 'thinking' | 'not_understood' | 'denied' | 'unsupported' | 'error';

/** Maps a SpeechRecognition error code to a screen state. Pure, so it is tested. */
export function speechErrorState(code: string): VoiceState {
  if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') return 'denied';
  if (code === 'no-speech' || code === 'nomatch' || code === 'aborted') return 'not_understood';
  if (code === 'language-not-supported') return 'unsupported';
  return 'error';
}

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: RecognitionEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}


export function useSpeech({ lang, onFinal }: { lang: VoiceLang; onFinal: (text: string) => void }) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<VoiceState>('idle');
  const [interim, setInterim] = useState('');
  const rec = useRef<Recognition | null>(null);
  const got = useRef(false);
  const final = useRef(onFinal);
  final.current = onFinal;
  useEffect(() => { setSupported(!!recognitionCtor()); return () => rec.current?.abort(); }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) { setState('unsupported'); return; }
    rec.current?.abort();
    const r = new Ctor();
    r.lang = SPEECH_LANG[lang]; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    got.current = false; setInterim('');
    r.onresult = e => {
      let text = '', done = false;
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]!; text += x[0].transcript; if (x.isFinal) done = true; }
      setInterim(text);
      if (done && text.trim()) { got.current = true; setState('idle'); final.current(text.trim()); }
    };
    r.onerror = e => { got.current = true; setState(speechErrorState(e.error)); };
    r.onend = () => { setState(s => (s === 'listening' && !got.current ? 'not_understood' : s)); rec.current = null; };
    rec.current = r;
    setState('listening');
    try { r.start(); } catch { setState('error'); }
  }, [lang]);

  const stop = useCallback(() => { rec.current?.stop(); }, []);
  const reset = useCallback(() => { setState('idle'); setInterim(''); }, []);
  return { supported, state, setState, interim, start, stop, reset };
}
