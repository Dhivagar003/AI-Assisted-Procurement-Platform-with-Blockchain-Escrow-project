/**
 * Team accounts: who in a business may do what. Pure, so every rule is tested.
 * The database enforces the same table in public.team_can(); this copy only decides which buttons to show.
 *
 *   owner / admin  everything, including inviting and removing colleagues and releasing escrow
 *   buyer          create requests, pick vendors, approve and pay invoices, confirm delivery, rate, raise disputes
 *   viewer         read only
 */
export type TeamRole = 'owner' | 'admin' | 'buyer' | 'viewer';
export type InviteRole = Exclude<TeamRole, 'owner'>;
export type TeamAction = 'request' | 'select' | 'approve' | 'pay' | 'deliver' | 'rate' | 'dispute' | 'release' | 'team';

export const INVITE_ROLES: readonly InviteRole[] = ['admin', 'buyer', 'viewer'];
const BUYER_ACTIONS: readonly TeamAction[] = ['request', 'select', 'approve', 'pay', 'deliver', 'rate', 'dispute'];

/** No team row means the account owns its business. */
export function teamCan(role: TeamRole | null | undefined, action: TeamAction): boolean {
  const r = role ?? 'owner';
  if (r === 'owner' || r === 'admin') return true;
  if (r === 'buyer') return BUYER_ACTIONS.includes(action);
  return false;
}

export const teamRoleLabel: Record<TeamRole, string> = { owner: 'Owner', admin: 'Admin', buyer: 'Buyer', viewer: 'Viewer' };
export const teamRoleHelp: Record<TeamRole, string> = {
  owner: 'Owns the business account. Full access.',
  admin: 'Full access, including team management and releasing escrow.',
  buyer: 'Creates requests, picks vendors, approves and pays invoices.',
  viewer: 'Can see requests, invoices and deliveries. Cannot change anything.',
};

/** Plain message for a blocked action. */
export const notAllowed = (role: TeamRole | null | undefined) => `Your team role (${teamRoleLabel[role ?? 'owner']}) cannot do this. Ask your team admin.`;
