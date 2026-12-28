import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Laptop, LogOut, Moon, ShieldCheck, Sun, Trash2, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { portalQuery } from '@/lib/portal-query';
import { defaultSettings, saveSettings, type PortalSettings } from '@/lib/portal-actions';
import { useStepUp } from '@/components/security/step-up';
import { saveProfile } from '@/lib/business-actions';
import { changeEmail, changePassword, signOut, signOutEverywhere } from '@/lib/local/auth';
import { pickRole } from '@/lib/theme';
import { roleTitle } from '@/lib/portal-links';
import type { LoginRole } from '@/lib/business-rules';
import { useConfirm } from '../confirm';
import { ListSkeleton, PageTitle, Panel } from '../format';

const sel = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function SettingsPage({ role, defaultViews }: { role: LoginRole; defaultViews: { value: string; label: string }[] }) {
  const { data } = useQuery(portalQuery);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const stepUp = useStepUp();
  if (!data) return <ListSkeleton />;
  const s = data.settings;
  const set = async (patch: Partial<PortalSettings>, msg = 'Settings saved.') => { await saveSettings({ data: patch }); toast.success(msg); };

  async function logoutAll() {
    if (!await confirm({ title: 'Log out of all devices?', description: 'You will be logged out on every device.', confirmLabel: 'Log out everywhere', destructive: true })) return;
    await signOutEverywhere(); pickRole(null); await navigate({ to: '/', replace: true });
  }
  async function deleteAccount() {
    if (!await confirm({ title: 'Delete your account?', description: 'Your sign-in, profile and saved settings are removed for good. Invoices, ledger and audit records other businesses rely on stay. Accounts with open invoices, held payments or deliveries cannot be deleted yet.', confirmLabel: 'Delete account', destructive: true })) return;
    if (!(await stepUp('Delete account'))) return;
    const { deleteMyAccountFn } = await import('@/lib/api/account.functions');
    const r = await deleteMyAccountFn({ data: { confirm: 'DELETE' } });
    if (!r.ok) { toast.error(r.message); return; }
    await signOut(); pickRole(null); toast.success('Your account was deleted.'); await navigate({ to: '/', replace: true });
  }

  return <div>
    <PageTitle title="Settings" subtitle={`${roleTitle[role]} account · ${data.user.email}`} />
    <Tabs defaultValue="account">
      <TabsList className="mb-5 flex h-auto flex-wrap justify-start">
        {['Account', 'Notifications', 'Security', 'Appearance', 'Preferences', 'Danger zone'].map(t => <TabsTrigger key={t} value={t.toLowerCase().replace(' ', '-')}>{t}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="account"><AccountTab email={data.user.email} phone={data.profile.phone} name={data.profile.display_name} settings={s} onSave={set} /></TabsContent>
      <TabsContent value="notifications">
        <Panel title="Notify me about">
          <ul className="divide-y divide-border">{([['request', 'New requests'], ['accepted', 'Accepted quotes and selections'], ['invoice', 'Invoices'], ['delivery', 'Delivery updates'], ['message', 'Messages']] as const).map(([k, l]) =>
            <li key={k} className="flex items-center justify-between py-3 text-sm">{l}<Switch checked={s.notify[k]} onCheckedChange={v => set({ notify: { ...s.notify, [k]: v } })} aria-label={l} /></li>)}</ul>
        </Panel>
        <Panel title="Quiet hours" className="mt-4" action={<Switch checked={s.quietHours.on} onCheckedChange={on => set({ quietHours: { ...s.quietHours, on } })} aria-label="Quiet hours" />}>
          <p className="mb-3 text-sm text-muted-foreground">Notifications still collect in the bell, but no sound or banner during these hours.</p>
          <div className="grid max-w-sm grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>From</Label><Input type="time" value={s.quietHours.start} disabled={!s.quietHours.on} onChange={e => set({ quietHours: { ...s.quietHours, start: e.target.value } })} /></div>
            <div className="space-y-1.5"><Label>To</Label><Input type="time" value={s.quietHours.end} disabled={!s.quietHours.on} onChange={e => set({ quietHours: { ...s.quietHours, end: e.target.value } })} /></div>
          </div>
        </Panel>
      </TabsContent>
      <TabsContent value="security"><SecurityTab sessions={data.sessions} /></TabsContent>
      <TabsContent value="appearance">
        <Panel title="Theme">
          <div className="grid gap-3 sm:grid-cols-3">{([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Laptop]] as const).map(([v, l, Icon]) =>
            <button type="button" key={v} onClick={() => set({ theme: v })} aria-pressed={s.theme === v} className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${s.theme === v ? 'border-primary bg-secondary ring-2 ring-primary/30' : 'border-border hover:border-primary/50'}`}><Icon className="h-5 w-5 text-primary" /><span className="font-medium">{l}</span></button>)}</div>
          <p className="mt-3 text-xs text-muted-foreground">Your {roleTitle[role]} colour stays the same in light and dark mode.</p>
        </Panel>
        <Panel title="Text size" className="mt-4">
          <div className="flex flex-wrap gap-2">{([['sm', 'Small'], ['md', 'Default'], ['lg', 'Large']] as const).map(([v, l]) => <Button key={v} variant={s.textSize === v ? 'default' : 'outline'} onClick={() => set({ textSize: v })}>{l}</Button>)}</div>
        </Panel>
      </TabsContent>
      <TabsContent value="preferences">
        <Panel title="Preferences">
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Currency</Label><select className={sel} value={s.currency} onChange={e => set({ currency: e.target.value as PortalSettings['currency'] })}><option value="INR">Indian rupee (₹)</option><option value="USD">US dollar ($)</option><option value="EUR">Euro (€)</option></select></div>
            <div className="space-y-1.5"><Label>Date format</Label><select className={sel} value={s.dateFormat} onChange={e => set({ dateFormat: e.target.value as PortalSettings['dateFormat'] })}>{(['DD MMM YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'] as const).map(d => <option key={d}>{d}</option>)}</select></div>
            <div className="space-y-1.5 sm:col-span-2"><Label>Default view after sign-in</Label><select className={sel} value={s.defaultView} onChange={e => set({ defaultView: e.target.value })}>{defaultViews.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}</select></div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Amounts are recorded in rupees; the currency choice is a display preference for now.</p>
        </Panel>
      </TabsContent>
      <TabsContent value="danger-zone">
        <Panel title="Danger zone" className="border-destructive/40">
          <ul className="divide-y divide-border">
            <Row icon={LogOut} title="Log out of all devices" body="Ends your sessions on every phone and computer." action={<Button variant="outline" onClick={logoutAll}>Log out everywhere</Button>} />
            <Row icon={UserX} title="Delete account" body="Removes your sign-in, profile and settings. Not possible while invoices, payment holds or deliveries are open." action={<Button variant="destructive" onClick={deleteAccount}><Trash2 />Delete account</Button>} />
          </ul>
        </Panel>
      </TabsContent>
    </Tabs>
  </div>;
}

function Row({ icon: Icon, title, body, action }: { icon: typeof LogOut; title: string; body: string; action: React.ReactNode }) {
  return <li className="flex flex-wrap items-center gap-4 py-4"><Icon className="h-5 w-5 text-destructive" /><div className="min-w-0 flex-1"><p className="font-medium">{title}</p><p className="text-sm text-muted-foreground">{body}</p></div>{action}</li>;
}

function AccountTab({ email, phone, name, settings, onSave }: { email: string; phone: string; name: string; settings: PortalSettings; onSave: (p: Partial<PortalSettings>) => Promise<void> }) {
  const [e, setE] = useState(email), [ph, setPh] = useState(phone), [n, setN] = useState(name);
  useEffect(() => { setE(email); setPh(phone); setN(name); }, [email, phone, name]);
  async function saveDetails() {
    try {
      if (e !== email) changeEmail(e);
      await saveProfile({ data: { display_name: n, phone: ph } });
      toast.success('Account details saved.');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save.'); }
  }
  return <div className="space-y-4">
    <Panel title="Account details">
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label>Full name</Label><Input value={n} onChange={x => setN(x.target.value)} maxLength={100} /></div>
        <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={e} onChange={x => setE(x.target.value)} /></div>
        <div className="space-y-1.5"><Label>Phone</Label><Input value={ph} inputMode="tel" onChange={x => setPh(x.target.value)} /></div>
      </div>
      <Button className="mt-4" onClick={saveDetails}>Save details</Button>
    </Panel>
    <Panel title="Language and region">
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label>Language</Label><select className={sel} value={settings.language} onChange={x => onSave({ language: x.target.value })}>{['English', 'தமிழ் (Tamil)', 'हिन्दी (Hindi)', 'తెలుగు (Telugu)', 'ಕನ್ನಡ (Kannada)'].map(l => <option key={l}>{l}</option>)}</select></div>
        <div className="space-y-1.5"><Label>Time zone</Label><select className={sel} value={settings.timezone} onChange={x => onSave({ timezone: x.target.value })}>{['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'].map(t => <option key={t}>{t}</option>)}</select></div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Tamil (தமிழ்) covers escrow checkout, invoice and delivery statuses and the manager menu; AI answers follow your language. Other screens and languages stay in English for now.</p>
    </Panel>
  </div>;
}

function SecurityTab({ sessions }: { sessions: { id: string; email: string; role: string; current: boolean }[] }) {
  const [cur, setCur] = useState(''), [next, setNext] = useState(''), [again, setAgain] = useState('');
  async function submit() {
    if (next !== again) { toast.error('New passwords do not match.'); return; }
    try { await changePassword(cur, next); toast.success('Password changed.'); setCur(''); setNext(''); setAgain(''); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not change password.'); }
  }
  return <div className="space-y-4">
    <Panel title="Change password">
      <div className="grid max-w-md gap-3">
        <div className="space-y-1.5"><Label>Current password</Label><Input type="password" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" /></div>
        <div className="space-y-1.5"><Label>New password</Label><Input type="password" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" minLength={8} /></div>
        <div className="space-y-1.5"><Label>Confirm new password</Label><Input type="password" value={again} onChange={e => setAgain(e.target.value)} autoComplete="new-password" /></div>
      </div>
      <Button className="mt-4" disabled={!cur || next.length < 8} onClick={submit}>Change password</Button>
    </Panel>
    <Panel title="Active sessions">
      <ul className="divide-y divide-border">{sessions.map(x => <li key={x.id} className="flex items-center gap-3 py-3 text-sm"><Laptop className="h-4 w-4 text-muted-foreground" /><span className="flex-1">{x.current ? 'This device' : 'Signed in'} · {x.email} <span className="text-muted-foreground">({x.role === 'delivery' ? 'Delivery Partner' : x.role[0]!.toUpperCase() + x.role.slice(1)})</span></span>{x.current && <span className="role-badge">This window</span>}</li>)}</ul>
    </Panel>
    <Panel title="Two-step verification">
      <p className="flex items-start gap-2 text-sm text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 text-primary" />Set up an authenticator app and backup codes in the Security section. Payments, invoice approvals and other money actions then ask for a code.</p>
    </Panel>
  </div>;
}

