import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, MapPin, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { saveProfile } from '@/lib/business-actions';
import { portalQuery } from '@/lib/portal-query';
import { roleTitle } from '@/lib/portal-links';
import type { LoginRole } from '@/lib/business-rules';
import { Skeleton } from '@/components/ui/skeleton';
import { ListSkeleton, PageTitle, Panel } from '../format';
import { LiveMap } from '@/components/live-map';

// The crop tool is only needed when someone edits a picture, so it loads on demand.
const ImagePickerLazy = lazy(() => import('../image-crop').then(m => ({ default: m.ImagePicker })));
function ImagePicker(props: ComponentProps<typeof ImagePickerLazy>) {
  return <Suspense fallback={<Skeleton aria-label="Loading image picker" className={`aspect-square rounded-xl ${props.className ?? ''}`} />}><ImagePickerLazy {...props} /></Suspense>;
}

type Form = { display_name: string; phone: string; business_name: string; business_details: string; gstin: string; address: string; photo: string; logo: string; banner: string; latitude: number | null; longitude: number | null };

/** Shared profile page. Role and business type are shown locked. */
export function ProfilePage({ role, businessTypeName }: { role: LoginRole; businessTypeName?: string | null | undefined }) {
  const { data } = useQuery(portalQuery);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data || f) return;
    const p = data.profile;
    setF({ display_name: p.display_name, phone: p.phone, business_name: p.business_name, business_details: p.business_details ?? '', gstin: p.gstin ?? '', address: p.address ?? '', photo: p.photo ?? '', logo: p.logo ?? '', banner: p.banner ?? '', latitude: p.latitude, longitude: p.longitude });
  }, [data, f]);
  if (!data || !f) return <ListSkeleton />;
  const business = role !== 'delivery';
  const up = (p: Partial<Form>) => setF({ ...f, ...p });
  async function save() {
    if (!f) return;
    if (!f.display_name.trim()) { toast.error('Enter your name.'); return; }
    setBusy(true);
    try { await saveProfile({ data: { ...f } }); toast.success('Profile saved.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(false); }
  }
  function locate() {
    if (!navigator.geolocation) { toast.error('This browser cannot share location.'); return; }
    navigator.geolocation.getCurrentPosition(p => { up({ latitude: p.coords.latitude, longitude: p.coords.longitude }); toast.success('Location captured. Save to keep it.'); }, () => toast.error('Location permission was not granted.'), { timeout: 15000 });
  }
  return <div className="space-y-5">
    <PageTitle title="My profile" subtitle="How others see you across Storeverse." action={<Button onClick={save} disabled={busy}><Save />{busy ? 'Saving…' : 'Save changes'}</Button>} />
    {business && <div className="relative">
      <ImagePicker label="Upload banner" aspect={4} outWidth={1200} value={f.banner} onChange={banner => up({ banner })} className="w-full" />
    </div>}
    <Panel title="Personal details">
      <div className="flex flex-col gap-6 sm:flex-row">
        <div className="w-28 shrink-0"><ImagePicker label="Add photo" round value={f.photo} onChange={photo => up({ photo })} className="w-28" /><p className="mt-2 text-center text-xs text-muted-foreground">Photo</p></div>
        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <Field label="Full name"><Input value={f.display_name} onChange={e => up({ display_name: e.target.value })} maxLength={100} /></Field>
          <Field label="Phone"><Input value={f.phone} inputMode="tel" onChange={e => up({ phone: e.target.value })} maxLength={30} placeholder="98765 43210" /></Field>
          <Field label="Email"><Input value={data.user.email} disabled /><span className="mt-1 block text-xs text-muted-foreground">Change it in Settings › Account.</span></Field>
          <Field label="Username"><Input value={`@${data.profile.username}`} disabled /></Field>
          <Locked label="Role" value={roleTitle[role]} />
          {business && <Locked label="Business type" value={businessTypeName || 'Not chosen yet'} />}
        </div>
      </div>
    </Panel>
    {business && <Panel title="Business details">
      <div className="flex flex-col gap-6 sm:flex-row">
        <div className="w-28 shrink-0"><ImagePicker label="Add logo" value={f.logo} onChange={logo => up({ logo })} className="w-28" /><p className="mt-2 text-center text-xs text-muted-foreground">Logo</p></div>
        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <Field label="Business name"><Input value={f.business_name} onChange={e => up({ business_name: e.target.value })} maxLength={150} /></Field>
          <Field label="GSTIN (optional)"><Input value={f.gstin} onChange={e => up({ gstin: e.target.value.toUpperCase() })} maxLength={30} /></Field>
          <div className="sm:col-span-2"><Field label="About the business"><Textarea value={f.business_details} onChange={e => up({ business_details: e.target.value })} maxLength={1000} rows={3} /></Field></div>
        </div>
      </div>
    </Panel>}
    <Panel title={business ? 'Address and location' : 'Address'} action={<Button variant="outline" size="sm" onClick={locate}><MapPin />{f.latitude != null ? 'Update location' : 'Use my location'}</Button>}>
      <Field label="Address"><Textarea value={f.address} onChange={e => up({ address: e.target.value })} maxLength={500} rows={2} placeholder="Street, area, city, PIN" /></Field>
      <p className="mt-3 text-sm text-muted-foreground">{f.latitude != null && f.longitude != null ? `Saved location: ${f.latitude.toFixed(5)}, ${f.longitude.toFixed(5)}` : role === 'vendor' ? 'Add your shop location. Delivery jobs use it as the pickup point and distances to managers and partners are measured from it.' : 'Add a location so distances can be measured.'}</p>
      {f.latitude != null && f.longitude != null && <LiveMap className="mt-3" height="h-56" pins={[{ id: 'me', latitude: f.latitude, longitude: f.longitude, label: f.business_name || f.display_name || 'You', kind: role === 'vendor' ? 'vendor' : 'me' }]} />}
    </Panel>
  </div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>; }
function Locked({ label, value }: { label: string; value: string }) {
  return <div className="space-y-1.5"><Label>{label}</Label><div className="flex h-9 items-center justify-between rounded-md border border-border bg-muted/50 px-3 text-sm"><span className="font-medium">{value}</span><span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />Locked</span></div></div>;
}
