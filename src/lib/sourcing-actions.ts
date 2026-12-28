// Manager / vendor sourcing actions.
// Reads come from the cloud cache (rows this account may see); every change is a server workflow
// function that checks the role and the current state, writes the activity log and notifies people.
import { z } from 'zod';
import type { BusinessInvoice, VendorLocation } from './types';
import { invoiceSum } from './response-rules';
import { commitPrice } from '@/services/blockchain-service';
import { requestSchema } from './sourcing-rules';
import { read } from './local/store';
import { call, pause, profileOf, requireUser, snap } from './local/helpers';
import { catalogFor } from './catalog';
import { directoryFor } from './business-actions';

const byNewest = <T extends { created_at: string }>(rows: T[]) => rows.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));

export async function sourcingWorkspace() {
  await pause();
  const user = requireUser();
  const db = read();
  const profile = profileOf(user.id);
  if (!profile) throw new Error('Account details are missing.');
  const vendors: VendorLocation[] = user.role === 'manager'
    ? db.accounts.filter(a => a.role === 'vendor').flatMap(a => { const p = profileOf(a.id); return p ? [{ id: a.id, business_name: p.business_name || p.display_name, display_name: p.display_name, latitude: p.latitude, longitude: p.longitude, business_type: p.business_type ?? null, supply_categories: p.supply_categories ?? [] }] : []; })
    : [];
  // Team members work on their business owner's requests and invoices.
  const tenant = user.role === 'manager' ? (db.team?.tenant_id ?? user.id) : user.id;
  return snap({
    profile,
    role: user.role,
    tenant_id: tenant,
    team_role: (db.team?.team_role ?? 'owner') as 'owner' | 'admin' | 'buyer' | 'viewer',
    requests: byNewest(db.requests.filter(r => user.role === 'vendor' || r.manager_id === tenant)),
    responses: db.responses.filter(r => r.vendor_id === user.id || db.requests.some(q => q.id === r.request_id && q.manager_id === tenant)),
    invoices: byNewest(db.invoices),
    vendors,
    partners: directoryFor(user.id),
    messages: byNewest(db.messages.filter(m => m.sender_id === user.id || m.recipient_id === user.id)),
    inventory: db.inventory.filter(r => user.role === 'manager' || r.vendor_id === user.id),
  });
}

export const broadcastRequest = async ({ data }: { data: unknown }) => {
  await pause();
  const input = requestSchema.parse(data);
  const user = requireUser();
  if (user.role !== 'manager') throw new Error('Request could not be sent. Check your details and manager access.');
  const id = await call<string>('broadcast_request', { p: input }, ['requests', 'activity', 'audit']);
  return { success: true, id };
};

const responseSchema = z.object({
  request_id: z.string().uuid(), status: z.enum(['accepted', 'rejected']),
  reasons: z.array(z.string().max(40)).max(10).optional(), message: z.string().trim().max(500).optional(),
  brands: z.array(z.string().trim().min(1).max(60)).max(20).optional(), delivery_eta: z.string().trim().max(60).optional(),
  free_delivery_above: z.number().min(0).max(100000000).nullable().optional(), price_range: z.string().max(80).optional(),
  reject_reason: z.string().max(40).optional(), note: z.string().trim().max(500).optional(),
  alternatives: z.array(z.object({ item: z.string().trim().min(1).max(200), suggestion: z.string().trim().min(1).max(300) })).max(100).optional(),
});

export const respondToRequest = async ({ data }: { data: unknown }) => {
  await pause();
  const input = responseSchema.parse(data);
  if (input.status === 'accepted' && input.reasons && !input.reasons.length) throw new Error('Pick at least one reason.');
  if (input.status === 'rejected' && input.reject_reason === undefined && input.reasons) throw new Error('Pick a reason.');
  requireUser();
  await call('respond_to_request', { p: input }, ['responses', 'activity', 'audit']);
  return { success: true };
};

/** Manager picks exactly one accepted vendor for a request. */
export const selectVendor = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ request_id: z.string().uuid(), vendor_id: z.string().uuid() }).parse(data);
  requireUser();
  await call('select_vendor', { p_request: input.request_id, p_vendor: input.vendor_id }, ['requests', 'activity', 'audit']);
  return { success: true };
};

const lineSchema = z.object({ name: z.string().min(1).max(200), quantity: z.number().positive(), unit: z.string().max(20), unit_price: z.number().min(0).max(100000000) });

export const issueInvoice = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({
    p_request_id: z.string().uuid(), lines: z.array(lineSchema).min(1).max(100), delivery_charge: z.number().min(0).max(100000000),
    gst_percent: z.number().min(0).max(100), note: z.string().trim().max(1000).default(''), delivery_estimate: z.string().trim().min(1).max(80),
  }).parse(data);
  const user = requireUser();
  // Price commitment: hash of the total with a random salt; the ledger only ever sees the hash.
  const preview = { lines: input.lines, delivery_charge: input.delivery_charge, gst_percent: input.gst_percent, quantity: 0, unit_price: 0 } as unknown as BusinessInvoice;
  const committed = await commitPrice(input.p_request_id, user.id, invoiceSum(preview));
  await call('issue_invoice', { p: { ...input, price_commitment: committed.commitment, price_salt: committed.salt } }, ['invoices', 'activity', 'audit']);
  return { success: true };
};

export const rateVendor = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ invoice_id: z.string().uuid(), rating: z.number().int().min(1).max(5) }).parse(data);
  await call('rate_vendor', { p_invoice: input.invoice_id, p_rating: input.rating }, ['invoices', 'activity', 'audit']);
  return { success: true };
};

export const saveInventoryItem = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({
    id: z.string().uuid().optional(), category: z.string().trim().min(1).max(150), item: z.string().trim().min(1).max(200),
    in_stock: z.boolean(), quantity: z.number().int().min(0).max(1000000), unit_price: z.number().min(0).max(100000000),
    brands: z.array(z.string().trim().min(1).max(60)).max(20),
  }).parse(data);
  const user = requireUser();
  if (user.role !== 'vendor') throw new Error('Only vendors manage a catalog.');
  const { supabase } = await import('@/integrations/supabase/client');
  const { refresh } = await import('./local/store');
  const row = { category: input.category, item: input.item, in_stock: input.in_stock, quantity: input.quantity, unit_price: input.unit_price, brands: input.brands, updated_at: new Date().toISOString() };
  if (input.id) {
    const { error } = await supabase.from('inventory').update(row).eq('id', input.id).eq('vendor_id', user.id);
    if (error) throw new Error('Item could not be saved.');
  } else {
    if (read().inventory.some(r => r.vendor_id === user.id && r.item.toLowerCase() === input.item.toLowerCase())) throw new Error('This item is already in your catalog.');
    const { error } = await supabase.from('inventory').insert({ ...row, vendor_id: user.id });
    if (error) throw new Error(/duplicate/i.test(error.message) ? 'This item is already in your catalog.' : 'Item could not be saved.');
    await supabase.from('activity').insert({ user_id: user.id, action: 'Added a catalog item', detail: input.item });
  }
  await refresh(['inventory', 'activity']);
  return { success: true };
};

export const progressInvoice = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ p_invoice_id: z.string().uuid(), p_action: z.enum(['approve', 'reject', 'dispatch', 'deliver']), p_payment_method: z.enum(['cod', 'online']).optional() }).parse(data);
  await call('decide_invoice', { p_invoice: input.p_invoice_id, p_action: input.p_action, p_payment_method: input.p_payment_method ?? null }, ['invoices', 'escrow', 'activity', 'audit']);
  return { success: true };
};

export const saveBusinessLocation = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).parse(data);
  await call('save_profile', { p: input }, ['profiles', 'activity']);
  return { success: true };
};

/**
 * One-time vendor setup: business type and the catalog categories they sell.
 * Adds one catalog row per item in those categories (out of stock, no price) so the vendor
 * only has to switch on what they have.
 */
export const completeVendorSetup = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ business_type: z.string().min(1).max(60), categories: z.array(z.string().min(1).max(80)).min(1).max(50) }).parse(data);
  const user = requireUser();
  if (user.role !== 'vendor') throw new Error('Only vendors choose what they supply.');
  const items = catalogFor(input.business_type).filter(c => input.categories.includes(c.slug)).flatMap(c => c.items.map(i => ({ category: c.name, item: i.name })));
  await call('choose_business', { p_slug: input.business_type, p_categories: input.categories, p_items: items }, ['profiles', 'inventory', 'activity']);
  return { success: true };
};

/** Update many catalog rows at once (bulk stock update). */
export const bulkUpdateInventory = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ ids: z.array(z.string()).min(1).max(1000), in_stock: z.boolean().optional(), quantity: z.number().int().min(0).max(1000000).optional(), price_change_percent: z.number().min(-90).max(500).optional() }).parse(data);
  const user = requireUser();
  if (user.role !== 'vendor') throw new Error('Only vendors manage a catalog.');
  const { supabase } = await import('@/integrations/supabase/client');
  const { refresh } = await import('./local/store');
  const now = new Date().toISOString();
  const rows = read().inventory.filter(r => r.vendor_id === user.id && input.ids.includes(r.id)).map(r => {
    const n = { ...r };
    if (input.quantity !== undefined) { n.quantity = input.quantity; n.in_stock = input.quantity > 0; }
    if (input.in_stock !== undefined) { n.in_stock = input.in_stock; if (!input.in_stock) n.quantity = 0; else if (n.quantity === 0) n.quantity = 1; }
    if (input.price_change_percent !== undefined) n.unit_price = Math.max(0, Math.round(n.unit_price * (1 + input.price_change_percent / 100) * 100) / 100);
    return { id: n.id, vendor_id: user.id, category: n.category, item: n.item, in_stock: n.in_stock, quantity: n.quantity, unit_price: n.unit_price, brands: n.brands, updated_at: now };
  });
  if (rows.length) { const { error } = await supabase.from('inventory').upsert(rows); if (error) throw new Error('Stock could not be updated.'); }
  await supabase.from('activity').insert({ user_id: user.id, action: 'Bulk stock update', detail: `${input.ids.length} items` });
  await refresh(['inventory', 'activity']);
  return { success: true };
};
