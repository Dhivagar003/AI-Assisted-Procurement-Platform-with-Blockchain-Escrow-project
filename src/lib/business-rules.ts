/** 'user' is kept only for the legacy workspace data; it is never offered at sign-in or sign-up. */
export const businessRoles = ['user', 'manager', 'vendor', 'delivery', 'auditor', 'admin'] as const;
export type BusinessRole = typeof businessRoles[number];
/** Roles with a sign-in page. The Ledger auditor and Storeverse support admins sign in but cannot self-register. */
export const loginRoles = ['manager', 'vendor', 'delivery', 'auditor', 'admin'] as const;
/** Roles anyone can create an account for. */
export const signupRoles = ['manager', 'vendor', 'delivery'] as const;
export type SignupRole = typeof signupRoles[number];
export const toSignupRole = (v: unknown): SignupRole => (signupRoles as readonly unknown[]).includes(v) ? v as SignupRole : 'manager';
export type LoginRole = typeof loginRoles[number];
export const toLoginRole = (v: unknown): LoginRole => (loginRoles as readonly unknown[]).includes(v) ? v as LoginRole : 'manager';
export const roleLabels: Record<BusinessRole, string> = { user: 'Business', manager: 'Manager', vendor: 'Vendor', delivery: 'Delivery Partner', auditor: 'Ledger auditor', admin: 'Support admin' };
export const normalizeUsername = (value: string) => value.trim().toLowerCase();
export const validUsername = (value: string) => /^[a-z0-9_]{3,30}$/.test(normalizeUsername(value));
export function availableStatuses(status: string, isVendor: boolean): string[] {
  if (isVendor && status === 'requested') return ['accepted', 'declined'];
  if (isVendor && status === 'accepted') return ['dispatched'];
  if (!isVendor && status === 'dispatched') return ['completed'];
  return [];
}