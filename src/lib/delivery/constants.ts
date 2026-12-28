/** Delivery Partner reference lists (structure only — no demo records). */
export { DELIVERY_STAGES } from '../delivery-actions';

export const DECLINE_REASONS = ['Too far', 'Vehicle unsuitable', "Can't meet the time", 'Not available', 'Other'] as const;
export const ISSUE_REASONS = ['Damaged item', 'Wrong item', 'Delay', 'Customer unreachable', 'Address problem', 'Other'] as const;
export { vehicles as VEHICLES } from './registration';
export const CARRY = ['Small parcels', 'Boxes', 'Heavy machinery', 'Fragile items'] as const;
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export type DocStatus = 'Not uploaded' | 'Uploaded' | 'Under review' | 'Verified' | 'Rejected' | 'Expired';
export type DocDef = { key: string; title: string; required: boolean; sides?: ['Front', 'Back']; fields?: { key: string; label: string; type?: string }[] };
export const DOCS: DocDef[] = [
  { key: 'gov', title: 'Government ID (Aadhaar or Voter ID)', required: true, sides: ['Front', 'Back'] },
  { key: 'dl', title: 'Driving licence', required: true, sides: ['Front', 'Back'], fields: [{ key: 'dlNo', label: 'Licence number' }, { key: 'dlExpiry', label: 'Expiry date', type: 'date' }] },
  { key: 'rc', title: 'Vehicle RC book', required: true },
  { key: 'ins', title: 'Vehicle insurance', required: true, fields: [{ key: 'insNo', label: 'Policy number' }, { key: 'insExpiry', label: 'Expiry date', type: 'date' }] },
  { key: 'police', title: 'Police verification certificate (optional)', required: false },
];
/** Days until a date (negative when already past), or null without a date. */
export const daysUntil = (date?: string) => date ? Math.ceil((new Date(date).getTime() - Date.now()) / 864e5) : null;
export const expiringSoon = (date?: string) => { const d = daysUntil(date); return d !== null && d <= 30; };

export const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
export const nowTime = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
