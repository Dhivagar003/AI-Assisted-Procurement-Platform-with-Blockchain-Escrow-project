import { DOCS } from './constants';

export type PartnerProfile = {
  step: number; submitted: boolean; approved: boolean;
  location: 'idle' | 'asking' | 'on' | 'denied'; lat: number | null; lng: number | null;
  name: string; dob: string; phone: string; email: string; emailVerified: boolean; emName: string; emPhone: string; photo: string; selfie: string;
  vehicle: string; reg: string; make: string; colour: string; capacity: string; vehiclePhoto: string; carry: string[];
  docs: Record<string, string>;
  holder: string; bank: string; acct: string; acct2: string; ifsc: string; upi: string;
  days: string[]; start: string; end: string; online: boolean; agree: boolean;
};
export const emptyProfile: PartnerProfile = {
  step: 0, submitted: false, approved: false, location: 'idle', lat: null, lng: null,
  name: '', dob: '', phone: '', email: '', emailVerified: false, emName: '', emPhone: '', photo: '', selfie: '',
  vehicle: '', reg: '', make: '', colour: '', capacity: '', vehiclePhoto: '', carry: [], docs: {},
  holder: '', bank: '', acct: '', acct2: '', ifsc: '', upi: '', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], start: '09:00', end: '19:00', online: true, agree: false,
};
export const profileKey = (userId: string) => `storeverse.delivery.${userId}`;

/** A proof counts as uploaded once every side (or its single image) has a file. */
export const docUploaded = (p: PartnerProfile, key: string) => {
  const d = DOCS.find(x => x.key === key)!;
  return (d.sides ?? ['File']).every(s => !!p.docs[`${key}.${s}`]);
};
export const requiredDocProgress = (p: PartnerProfile) => {
  const req = DOCS.filter(d => d.required);
  return { done: req.filter(d => docUploaded(p, d.key)).length, total: req.length };
};

