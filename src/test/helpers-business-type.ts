import { read } from '@/lib/local/store';
/** Same storage key the business type picker uses (see src/lib/business-type.ts). */
export const businessTypeKey = (email: string) => `storeverse.businessType.${read().accounts.find(a => a.email === email)!.id}`;
