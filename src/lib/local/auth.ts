/**
 * Accounts and sign-in, backed by Supabase authentication.
 *
 * - Sign-up sends { role, username, display_name, business_name } as metadata; a database trigger
 *   creates the profile and the role. The role is always read back from `user_roles` on the server.
 * - Sign-in goes through the server guard (`passwordSignIn`), which enforces the lockout, then the
 *   browser stores the session. When two-step verification is on, the account counts as signed in
 *   only after the authenticator code raises the session to aal2.
 * - `getUser()` stays synchronous for screens and route guards; `authReady()` resolves once the
 *   stored session has been checked on page load.
 */
import { deliveryDemo, initialVehicle } from '../delivery/registration';
import { supabase } from '@/integrations/supabase/client';
import { signupRoles, normalizeUsername, validUsername, type BusinessRole } from '../business-rules';
import { clearSessionTimes, markSessionStart } from '../session-timeout';
import type { SessionUser } from '../types';
import { clearCache, hydrate, read, update } from './store';

export type AuthEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'USER_UPDATED';
type Listener = (event: AuthEvent, user: SessionUser | null) => void;
const listeners = new Set<Listener>();

let current: SessionUser | null = null;
const emit = (event: AuthEvent) => listeners.forEach(l => l(event, current));

async function roleFor(userId: string): Promise<BusinessRole | null> {
  const { data } = await supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle();
  return (data?.role as BusinessRole | undefined) ?? null;
}

/** True when the account has an authenticator but this session has not passed the code step yet. */
export async function needsSecondStep(): Promise<boolean> {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return !!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

async function adopt(session: { user: { id: string; email?: string | undefined; user_metadata?: Record<string,unknown> } } | null, event: AuthEvent | null) {
  if (!session) {
    if (current) { const id = current.id; current = null; clearSessionTimes(id); clearCache(); if (event) emit('SIGNED_OUT'); }
    return;
  }
  if (await needsSecondStep()) return; // finished by completeSignIn() after the code step
  const role = await roleFor(session.user.id);
  if (!role) return;
  const next: SessionUser = { id: session.user.id, email: session.user.email ?? '', role };
  const changed = current?.id !== next.id;
  current = next;
  if (changed) { markSessionStart(next.id); await hydrate({ id: next.id, email: next.email });
    // Only copy vehicle fields after role lookup and MFA. Metadata cannot grant approval.
    if (deliveryDemo && role === 'delivery' && current?.id === next.id) {
      const key = 'storeverse.delivery.' + next.id;
      const saved = read().kv[key];
      const vehicle = initialVehicle(session.user.user_metadata, saved);
      if (vehicle) update(db => { db.kv[key] = { ...(typeof saved === 'object' ? saved : {}), ...vehicle }; });
    }
    if (event) emit('SIGNED_IN'); }
  else if (event === 'USER_UPDATED') emit('USER_UPDATED');
}

let readyPromise: Promise<void> | null = null;
/** Check the stored session once (browser only). */
export function authReady(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const { data } = await supabase.auth.getSession();
    // A session left half-way through two-step sign-in is dropped.
    if (data.session && await needsSecondStep()) { await supabase.auth.signOut(); return; }
    await adopt(data.session, null);
    supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED' && event !== 'MFA_CHALLENGE_VERIFIED') return;
      // Run outside the auth callback (the client must not be awaited inside it).
      setTimeout(() => { void adopt(session, event === 'SIGNED_OUT' ? 'SIGNED_OUT' : event === 'USER_UPDATED' ? 'USER_UPDATED' : 'SIGNED_IN'); }, 0);
    });
  })();
  return readyPromise;
}

export function getUser(): SessionUser | null { return current; }

/** The signed-in account if it has this role (one account per browser). */
export function rememberedAccount(role: BusinessRole): SessionUser | null {
  return current && current.role === role ? current : null;
}
export function switchToRememberedAccount(userId: string) {
  if (current?.id !== userId) throw new Error('Please sign in again.');
  emit('SIGNED_IN');
}

export function onAuthChange(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export type PasswordCheck =
  | { status: 'ok'; user: SessionUser; needsCode: boolean }
  | { status: 'locked'; until: number }
  | { status: 'wrong'; attempts_left: number }
  | { status: 'unconfirmed' }
  | { status: 'error'; message: string };

/**
 * Check an email and password on the server (lockout enforced there). On success the session is stored
 * in this browser, but the account is not "signed in" for the app until `completeSignIn()` runs.
 */
export async function checkPassword(email: string, password: string): Promise<PasswordCheck> {
  const { passwordSignIn } = await import('../api/auth.functions');
  const r = await passwordSignIn({ data: { email: email.trim().toLowerCase(), password } });
  if (r.status !== 'ok') return r;
  const { error } = await supabase.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
  if (error) return { status: 'error', message: error.message };
  const needsCode = await needsSecondStep();
  return { status: 'ok', user: { id: r.user_id, email: email.trim().toLowerCase(), role: (r.role ?? 'manager') as BusinessRole }, needsCode };
}

/** Every check passed (password and, when on, the authenticator code): open the workspace. */
export async function completeSignIn(): Promise<SessionUser> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Please sign in again.');
  if (await needsSecondStep()) throw new Error('Enter the code from your authenticator app.');
  await adopt(data.session, 'SIGNED_IN');
  if (!current) throw new Error('This account has no role yet. Contact Storeverse support.');
  return current;
}

/** Drop a half-finished sign-in (Back on the code screen). */
export async function cancelSignIn() { if (!current) await supabase.auth.signOut(); }

/** Display name for the account signed in on this browser. */
export function accountLabel(user: SessionUser): string {
  const p = read().profiles.find(x => x.id === user.id);
  return p?.business_name || p?.display_name || p?.username || user.email;
}

/** Log out. */
export async function signOut() {
  const uid = current?.id;
  if (uid) clearSessionTimes(uid);
  await supabase.auth.signOut();
  current = null;
  clearCache();
  emit('SIGNED_OUT');
}

/** Log out on every device. */
export async function signOutEverywhere() {
  await supabase.auth.signOut({ scope: 'global' });
  current = null;
  clearCache();
  emit('SIGNED_OUT');
}

export type SignUpInput = { email: string; password: string; username: string; display_name: string; business_name: string; role: BusinessRole; phone?: string; vehicle?: string; reg?: string };
export type SignUpResult = { user: SessionUser | null; needsConfirmation: boolean; email: string };

export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const email = input.email.trim().toLowerCase();
  const username = normalizeUsername(input.username);
  if (!validUsername(username)) throw new Error('Use 3–30 letters, numbers or underscores for your username.');
  if (!(signupRoles as readonly string[]).includes(input.role)) throw new Error('Choose an account type.');
  if (input.password.length < 8) throw new Error('Password must be at least 8 characters.');
  const { data: free } = await supabase.rpc('username_available', { p_username: username });
  if (free === false) throw new Error('That username is already taken. Choose another and try again.');
  const { data, error } = await supabase.auth.signUp({
    email, password: input.password,
    options: {
      emailRedirectTo: `${window.location.origin}/login?role=${input.role}`,
      data: { role: input.role, username, display_name: input.display_name.trim(), business_name: input.business_name.trim(), phone: input.phone?.trim() ?? '', ...(input.role === 'delivery' && input.vehicle ? { vehicle: input.vehicle, reg: input.reg ?? '' } : {}) },
    },
  });
  if (error) throw new Error(/registered|exists/i.test(error.message) ? 'An account with this email already exists.' : error.message);
  if (data.session) {
    await adopt(data.session, 'SIGNED_IN');
    return { user: current, needsConfirmation: false, email };
  }
  return { user: null, needsConfirmation: true, email };
}

/** Change the password; the current password is checked by the server. */
export async function changePassword(currentPassword: string, next: string) {
  if (next.length < 8) throw new Error('New password must be at least 8 characters.');
  const { error } = await supabase.auth.updateUser({ password: next, current_password: currentPassword });
  if (error) throw new Error(/current|invalid|incorrect/i.test(error.message) ? 'Current password is not correct.' : error.message);
}

/** Change the email; a confirmation link is sent to the new address. */
export async function changeEmail(email: string) {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('Enter a valid email address.');
  const { error } = await supabase.auth.updateUser({ email: clean }, { emailRedirectTo: window.location.origin });
  if (error) throw new Error(error.message);
}

export async function sendPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/reset-password` });
  if (error) throw new Error(error.message);
}

export const homeFor = (role: BusinessRole) => (role === 'manager' ? '/manager' : role === 'vendor' ? '/sourcing' : role === 'delivery' ? '/delivery' : role === 'auditor' ? '/auditor' : role === 'admin' ? '/admin/support' : '/') as '/manager' | '/sourcing' | '/delivery' | '/auditor' | '/admin/support' | '/';

/** Test helper: set the signed-in account without the server. */
export function __setTestUser(user: SessionUser | null) { current = user; }
