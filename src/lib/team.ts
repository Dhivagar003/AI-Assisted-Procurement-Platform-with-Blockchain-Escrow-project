import { useSyncExternalStore } from 'react';
import { read, subscribe } from './local/store';
import { teamCan, type TeamAction, type TeamRole } from './team-rules';

const snapshot = () => read().team;
const serverSnapshot = () => null;

/** The signed-in manager's team (tenant = the business that owns the data). */
export function useTeam(): { tenantId: string | null; role: TeamRole; ownerName: string; can: (a: TeamAction) => boolean } {
  const t = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const role = (t?.team_role ?? 'owner') as TeamRole;
  return { tenantId: t?.tenant_id ?? null, role, ownerName: t?.owner_name ?? '', can: a => teamCan(role, a) };
}

/** Business id whose requests and invoices this account works on (its own id when it owns the business). */
export const tenantIdOf = (userId: string) => read().team?.tenant_id ?? userId;
