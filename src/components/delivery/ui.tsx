import type { ReactNode } from 'react';
import { Check, MapPin, Navigation, Upload, AlertTriangle, PauseCircle } from 'lucide-react';
import { ImageSourceButtons, readAsDataUrl } from '@/components/media/image-source';
import { DELIVERY_STAGES, type DocStatus } from '@/lib/delivery/constants';
import type { StageEvent } from '@/lib/types';
import { useT } from '@/lib/i18n';

export function LiveBadge({ label = 'Live' }: { label?: string }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-success" /></span>{label}</span>;
}

export function Panel({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-border bg-card p-5 ${className}`}>{(title || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>}{children}</section>;
}

/** Stylised mock map. `me` is the partner's live dot; `pins` are vendors or partners; `route` draws pickup→drop. */
export function MockMap({ pins = [], me = true, route = false, height = 'h-64', meLabel = 'You' }: { pins?: [number, number, string][]; me?: boolean; route?: boolean; height?: string; meLabel?: string }) {
  return <div className={`relative ${height} overflow-hidden rounded-md border border-border bg-secondary/40`} aria-label="Map preview" role="img">
    <div className="absolute inset-0 opacity-60" style={{ backgroundImage: 'linear-gradient(var(--color-border) 1px, transparent 1px), linear-gradient(90deg, var(--color-border) 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
    <div className="absolute left-0 right-0 top-1/3 h-3 bg-background/80" /><div className="absolute bottom-0 top-0 left-[58%] w-3 bg-background/80" />
    {route && <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M18 78 C 35 60, 45 70, 55 45 S 75 25, 84 20" fill="none" stroke="var(--color-primary)" strokeWidth="1.2" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" /></svg>}
    {route && <><Pin x={18} y={78} label="Pickup" /><Pin x={84} y={20} label="Drop" /></>}
    {pins.map(([x, y, l]) => <Pin key={l + x} x={x} y={y} label={l} />)}
    {me && <div className="absolute flex flex-col items-center" style={{ left: route ? '48%' : '50%', top: route ? '55%' : '50%', transform: 'translate(-50%,-50%)' }}><span className="relative flex h-5 w-5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/40" /><span className="relative inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-background bg-primary"><Navigation className="h-2.5 w-2.5 text-primary-foreground" /></span></span><span className="mt-1 rounded bg-background/90 px-1.5 text-[10px] font-semibold">{meLabel}</span></div>}
    <div className="absolute right-2 top-2"><LiveBadge /></div>
  </div>;
}
function Pin({ x, y, label }: { x: number; y: number; label: string }) {
  return <div className="absolute flex flex-col items-center" style={{ left: `${x}%`, top: `${y}%`, transform: 'translate(-50%,-100%)' }}><span className="mb-0.5 whitespace-nowrap rounded bg-background/90 px-1.5 text-[10px] font-medium">{label}</span><MapPin className="h-5 w-5 fill-accent text-accent-foreground" /></div>;
}

export function StageTracker({ stage, history = [], paused }: { stage: number; history?: StageEvent[]; paused?: string | null }) {
  const { t } = useT();
  return <div className="space-y-4">
    {paused && <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"><PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><div><p className="font-semibold">Paused — issue reported</p><p className="text-muted-foreground">{paused}</p></div></div>}
    <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6">{DELIVERY_STAGES.map((s, i) => <li key={s} className="flex flex-col items-center text-center"><span className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold ${i < stage ? 'border-primary bg-primary text-primary-foreground' : i === stage ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>{i < stage ? <Check className="h-4 w-4" /> : i + 1}</span><span className={`mt-1.5 text-xs ${i <= stage ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>{t(`stage.${s}`)}</span></li>)}</ol>
    {history.length > 0 && <div><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Status history</p><ul className="space-y-1.5 text-sm">{[...history].reverse().map((h, i) => <li key={i} className="flex justify-between gap-3 border-b border-border pb-1.5 last:border-0"><span>{h.label}{h.note ? <span className="text-muted-foreground"> — {h.note}</span> : null}</span><span className="shrink-0 text-muted-foreground">{h.at}</span></li>)}</ul></div>}
  </div>;
}

const docTone: Record<DocStatus, string> = { 'Not uploaded': 'bg-muted text-muted-foreground', Uploaded: 'bg-secondary text-primary', 'Under review': 'bg-warning/15 text-warning', Verified: 'bg-success/10 text-success', Rejected: 'bg-destructive/10 text-destructive', Expired: 'bg-destructive/10 text-destructive' };
export function DocBadge({ status }: { status: DocStatus }) { return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${docTone[status]}`}>{status}</span>; }
export function ExpiryWarning() { return <span className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning"><AlertTriangle className="h-3 w-3" />Expiring soon</span>; }

/** Upload area with image preview and two sources: Upload and Camera. Calls back with a data URL (kept in the browser only). */
export function FileDrop({ label, value, onChange, compact }: { label: string; value?: string | undefined; onChange: (url: string) => void; compact?: boolean }) {
  const pick = async (files: File[]) => { const f = files[0]; if (f) onChange(await readAsDataUrl(f)); };
  return <div className="space-y-2 rounded-md border border-dashed border-border bg-secondary/30 p-2">
    <div className={`relative flex w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-md text-sm text-muted-foreground ${compact ? 'h-20' : 'h-28'}`}>
      {value ? <img src={value} alt={label} loading="lazy" decoding="async" width={240} height={160} className="absolute inset-0 h-full w-full object-cover" /> : <><Upload className="h-5 w-5" /><span>{label}</span></>}
      {value && <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1.5 text-[10px] font-semibold text-foreground">{label}</span>}
    </div>
    <ImageSourceButtons onFiles={files => void pick(files)} uploadLabel={value ? 'Replace' : 'Upload'} />
  </div>;
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} data-bounce className={`lift rounded-full border px-3 py-1.5 text-sm transition ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:border-primary'}`}>{children}</button>;
}

export function TextIn({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span><input {...p} className="input-premium py-2" /></label>;
}
