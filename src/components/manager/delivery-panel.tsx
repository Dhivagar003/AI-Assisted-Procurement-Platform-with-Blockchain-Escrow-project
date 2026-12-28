import { KeyRound, Truck, Bike } from 'lucide-react';
import { DELIVERY_STAGES, type JobView } from '@/lib/delivery-actions';
import { LiveMap, type LiveMapPin } from '@/components/live-map';
import { StageTracker } from '@/components/delivery/ui';
import { inr } from '@/components/portal/format';
import { PrivateImage } from '@/components/storage/private-file';
import { useT } from '@/lib/i18n';

/** Manager's view of the delivery for one order: partner, stage, delivery code and live map. */
export function DeliveryPanel({ job }: { job: JobView | undefined }) {
  const { t } = useT();
  if (!job) return <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground"><Truck className="h-5 w-5 text-primary" />Waiting for the vendor to create a delivery job and assign a delivery partner.</div>;
  const pins: LiveMapPin[] = [];
  if (job.pickup_lat != null && job.pickup_lng != null) pins.push({ id: 'pickup', latitude: job.pickup_lat, longitude: job.pickup_lng, label: `Pickup · ${job.vendor_name}`, kind: 'pickup' });
  if (job.drop_lat != null && job.drop_lng != null) pins.push({ id: 'drop', latitude: job.drop_lat, longitude: job.drop_lng, label: 'Drop · you', kind: 'drop' });
  if (job.partner_position && job.status === 'assigned') pins.push({ id: 'partner', ...job.partner_position, label: job.partner_name ?? 'Partner', kind: 'partner', live: job.partner_position.live });
  const route = job.pickup_lat != null && job.pickup_lng != null && job.drop_lat != null && job.drop_lng != null ? { from: { latitude: job.pickup_lat, longitude: job.pickup_lng }, to: { latitude: job.drop_lat, longitude: job.drop_lng } } : null;
  return <section className="space-y-4 rounded-xl border border-border bg-card p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 font-bold"><Bike className="h-4 w-4 text-primary" />Delivery · {job.code}</h3>
        <p className="text-sm text-muted-foreground">{job.status === 'open' ? 'The vendor is choosing a delivery partner.' : `${job.partner_name} · ${job.status === 'completed' ? 'Delivered' : DELIVERY_STAGES[job.stage] ?? 'Assigned'}`}{job.agreed_fee ? ` · Fee ${inr(job.agreed_fee)} (paid by vendor)` : ''}</p></div>
      {job.delivery_code && job.status === 'assigned' && <div className="rounded-xl border-2 border-dashed border-primary/50 bg-secondary px-4 py-2 text-center">
        <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-widest text-secondary-foreground"><KeyRound className="h-3.5 w-3.5" />{t('delivery.code')}</p>
        <p className="font-mono text-3xl font-extrabold tracking-[0.35em] text-primary">{job.delivery_code}</p>
        <p className="text-[11px] text-muted-foreground">{t('delivery.codeHint')}</p>
      </div>}
    </div>
    {job.status !== 'open' && <StageTracker stage={job.status === 'completed' ? DELIVERY_STAGES.length - 1 : job.stage} history={job.history.map(h => ({ ...h, at: new Date(h.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) }))} paused={job.paused} />}
    <LiveMap pins={pins} route={route} height="h-64" />
    {(job.pickup_photo || job.drop_photo) && <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">{t('delivery.proof')}</p>
      <div className="grid grid-cols-2 gap-3">{([['Pickup', job.pickup_photo], ['Drop-off', job.drop_photo]] as const).map(([l, path]) => <figure key={l}>
        <PrivateImage bucket="pod-photos" path={path || null} alt={`${l} photo`} className="h-36 w-full rounded-lg" />
        <figcaption className="mt-1 text-xs text-muted-foreground">{l} · private link, expires in 5 minutes</figcaption></figure>)}</div>
    </div>}
  </section>;
}
