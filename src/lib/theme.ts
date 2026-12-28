/**
 * Role colour theme and appearance (frontend only).
 * One class on <html> (theme-manager / theme-vendor / theme-delivery) sets every accent token in styles.css.
 * Signed-in accounts use their own role. Before sign-in, the role picked on the home page is remembered
 * so the login page opens already themed. Log out returns to the neutral brand colour.
 */
import type { LoginRole } from './business-rules';
import type { SessionUser } from './types';
import { readSettings } from './portal-actions';

const PICKED_KEY = 'storeverse.theme.role';
const ROLE_CLASSES = ['theme-manager', 'theme-vendor', 'theme-delivery', 'theme-auditor'] as const;

export function pickedRole(): LoginRole | null {
  try { const v = localStorage.getItem(PICKED_KEY); return v === 'manager' || v === 'vendor' || v === 'delivery' || v === 'auditor' ? v : null; } catch { return null; }
}
/** Lock the theme to a role chosen on the home page (or clear it). */
export function pickRole(role: LoginRole | null) {
  try { if (role) localStorage.setItem(PICKED_KEY, role); else localStorage.removeItem(PICKED_KEY); } catch { /* blocked */ }
  setRoleClass(role);
}

export function setRoleClass(role: string | null) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  ROLE_CLASSES.forEach(c => el.classList.remove(c));
  if (role === 'manager' || role === 'vendor' || role === 'delivery' || role === 'auditor') el.classList.add(`theme-${role}`);
}

let mediaOff: (() => void) | null = null;
/** Apply role colours, light/dark mode and text size for the current account. */
export function applyTheme(user: SessionUser | null) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  setRoleClass(user?.role ?? pickedRole());
  const s = user ? readSettings(user.id) : null;
  const theme = s?.theme ?? 'light';
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const setDark = () => el.classList.toggle('dark', theme === 'dark' || (theme === 'system' && !!media?.matches));
  setDark();
  mediaOff?.(); mediaOff = null;
  if (theme === 'system' && media) { media.addEventListener('change', setDark); mediaOff = () => media.removeEventListener('change', setDark); }
  el.dataset['textSize'] = s?.textSize ?? 'md';
}
