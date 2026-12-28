import { z } from 'zod';
export const requestSchema = z.object({ title: z.string().trim().min(1).max(200), contact_name: z.string().trim().min(1).max(100), company_name: z.string().trim().min(1).max(150), phone: z.string().trim().min(1).max(30), country: z.string().trim().min(1).max(100), language: z.string().trim().min(1).max(100), category: z.string().trim().min(1).max(100), quantity: z.number().int().positive(), notes: z.string().max(4000), delivery_address: z.string().trim().min(1).max(1000), latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(), items: z.array(z.object({ name: z.string().min(1).max(200), category: z.string().max(150), quantity: z.number().positive(), unit: z.string().max(20), specs: z.string().max(300).optional(), is_custom: z.boolean().optional(), photos: z.array(z.string().startsWith('data:image/').max(3_000_000)).max(3).optional(), custom_category: z.string().trim().max(60).optional(), open_to_suggestions: z.boolean().optional(), note: z.string().max(300).optional() })).max(100).optional(), business_type: z.string().max(60).nullable().optional(), required_by: z.string().max(30).nullable().optional(), urgency: z.enum(['normal', 'urgent']).optional(), sealed: z.object({ deadline: z.string().datetime(), reveal_window_min: z.number().int().min(1).max(1440) }).optional() });
export const invoiceTotal = (quantity: number, unitPrice: number, deliveryCharge: number) => Math.round((quantity * unitPrice + deliveryCharge) * 100) / 100;
export function invoiceActions(status: string, role: string, owner: boolean) {
  if (!owner) return [];
  if (role === 'manager' && status === 'pending') return ['approve', 'reject'];
  if (role === 'vendor' && status === 'approved') return ['dispatch'];
  if (role === 'manager' && status === 'dispatched') return ['deliver'];
  return [];
}
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = (v: number) => v * Math.PI / 180;
  const h = Math.sin(rad(b.latitude-a.latitude)/2)**2 + Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
}