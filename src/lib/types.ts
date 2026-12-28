import type { BusinessRole } from './business-rules';

export type Profile = {
  id: string;
  username: string;
  display_name: string;
  business_name: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  business_type?: string | null | undefined;
  /** Catalog category slugs a vendor supplies (set once at vendor onboarding). */
  supply_categories?: string[] | undefined;
  address?: string | undefined;
  business_details?: string | undefined;
  gstin?: string | undefined;
  photo?: string | undefined;
  logo?: string | undefined;
  banner?: string | undefined;
  /** Delivery partner live status, mirrored from the partner's own screen. */
  online?: boolean | undefined;
  live_at?: string | null | undefined;
  vehicle?: string | undefined;
  partner_approved?: boolean | undefined;
  /** Average buyer rating (vendors) or vendor rating (delivery partners), computed on the server. */
  vendor_rating?: number | null | undefined;
  partner_rating?: number | null | undefined;
  created_at: string;
};

export type RequestItem = {
  name: string; category: string; quantity: number; unit: string; specs?: string | undefined;
  /** Custom line: the item is not in the catalog (added by hand or from a photo). Optional so older requests keep working. */
  is_custom?: boolean | undefined;
  /** Reference photos as compressed data URLs (max 3). */
  photos?: string[] | undefined;
  /** Name of a new category the manager typed (not in the catalog). */
  custom_category?: string | undefined;
  /** The manager doesn't know the exact item; vendors may suggest options. */
  open_to_suggestions?: boolean | undefined;
  /** Free-text note for this line. */
  note?: string | undefined;
};

export type SourcingRequest = {
  id: string;
  manager_id: string;
  title: string;
  contact_name: string;
  company_name: string;
  phone: string;
  country: string;
  language: string;
  category: string;
  quantity: number;
  notes: string;
  delivery_address: string;
  latitude: number | null;
  longitude: number | null;
  items?: RequestItem[] | undefined;
  business_type?: string | null | undefined;
  required_by?: string | null | undefined;
  urgency?: 'normal' | 'urgent' | undefined;
  status?: 'open' | 'vendor_selected' | undefined;
  selected_vendor_id?: string | null | undefined;
  /** Sealed quotes: vendors commit before `deadline`, then reveal within `reveal_window_min` minutes. */
  sealed?: { deadline: string; reveal_window_min: number } | undefined;
  created_at: string;
};

export type VendorResponse = {
  id: string;
  request_id: string;
  vendor_id: string;
  status: 'accepted' | 'rejected';
  /** Accept: reason tag keys. */
  reasons?: string[] | undefined;
  message?: string | undefined;
  brands?: string[] | undefined;
  delivery_eta?: string | undefined;
  free_delivery_above?: number | null | undefined;
  price_range?: string | undefined;
  /** Reject: one reason key plus optional note. */
  reject_reason?: string | undefined;
  note?: string | undefined;
  /** Accept: vendor suggestions for lines marked open to suggestions. */
  alternatives?: { item: string; suggestion: string }[] | undefined;
  created_at: string;
};

export type InvoiceLine = { name: string; quantity: number; unit: string; unit_price: number };

export type InventoryItem = {
  id: string;
  vendor_id: string;
  category: string;
  item: string;
  in_stock: boolean;
  quantity: number;
  unit_price: number;
  brands: string[];
  updated_at: string;
};

export type InvoiceStatus = 'pending' | 'approved' | 'rejected' | 'dispatched' | 'delivered';

export type BusinessInvoice = {
  id: string;
  request_id: string;
  vendor_id: string;
  manager_id: string;
  item: string;
  quantity: number;
  unit_price: number;
  delivery_charge: number;
  delivery_partner: string;
  currency: 'INR';
  status: InvoiceStatus;
  payment_method: 'cod' | 'online' | null;
  payment_status: 'unpaid' | 'paid';
  lines?: InvoiceLine[] | undefined;
  gst_percent?: number | undefined;
  note?: string | undefined;
  delivery_estimate?: string | undefined;
  rating?: number | null | undefined;
  /** SHA-256(request_id | vendor_id | salt | total_in_paise). Only this goes on the ledger. */
  price_commitment?: string | undefined;
  /** Random salt kept with the vendor's and manager's invoice record so either can re-check the price. */
  price_salt?: string | undefined;
  created_at: string;
};

export type PurchaseOrder = {
  id: string;
  buyer_id: string;
  vendor_id: string;
  item: string;
  quantity: number;
  notes: string;
  status: 'requested' | 'accepted' | 'dispatched' | 'completed' | 'declined';
  created_at: string;
};

export type BusinessMessage = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  read?: boolean | undefined;
  created_at: string;
};

export type NotificationType = 'request' | 'accepted' | 'invoice' | 'delivery' | 'message' | 'system';
export type AppNotification = {
  id: string; user_id: string; type: NotificationType; title: string; body: string;
  /** Where the notification leads, e.g. { to: '/manager/requests', search: { id } }. */
  link?: { to: string; search?: Record<string, string> } | undefined;
  read: boolean; created_at: string;
};
export type ActivityEntry = { id: string; user_id: string; action: string; detail: string; created_at: string };
export type SupportTicket = { id: string; user_id: string; kind: 'contact' | 'problem'; subject: string; body: string; created_at: string };

export type JobOfferStatus = 'pending' | 'accepted' | 'declined' | 'countered' | 'closed';
export type JobOffer = { partner_id: string; status: JobOfferStatus; note?: string | undefined; counter_fee?: number | undefined; distance_km: number | null; sent_at: string; responded_at?: string | undefined };
export type StageEvent = { label: string; at: string; note?: string | undefined };
export type PackageSize = 'Small' | 'Medium' | 'Large';
export type DeliveryJob = {
  id: string; code: string; invoice_id: string; request_id: string; vendor_id: string; manager_id: string;
  pickup_address: string; pickup_lat: number | null; pickup_lng: number | null;
  drop_address: string; drop_lat: number | null; drop_lng: number | null;
  items: string[]; size: PackageSize; weight_kg: number; required_by: string; fee: number;
  status: 'open' | 'assigned' | 'completed' | 'cancelled';
  offers: JobOffer[]; partner_id: string | null; agreed_fee: number | null;
  /** Generated when a partner is assigned. Vendor sees the pickup code, manager sees the delivery code. */
  pickup_code: string | null; delivery_code: string | null;
  pickup_ok: boolean; delivery_ok: boolean; pickup_photo: string; drop_photo: string;
  stage: number; paused: string | null; history: StageEvent[];
  partner_rating?: number | null | undefined; partner_feedback?: string | undefined;
  assigned_at?: string | undefined; completed_at?: string | undefined;
  created_at: string;
};

export type Partner = {
  id: string;
  username: string;
  display_name: string;
  business_name: string;
  role: BusinessRole;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  business_type?: string | null | undefined;
  supply_categories?: string[] | undefined;
  photo?: string | undefined;
  address?: string | undefined;
};

export type VendorLocation = {
  id: string;
  business_name: string;
  display_name: string;
  latitude: number | null;
  longitude: number | null;
  business_type?: string | null | undefined;
  supply_categories?: string[] | undefined;
};

/** `password` is only present on accounts saved before hashing; it is replaced by `password_hash` on the next sign-in. */
export type Account = { id: string; email: string; password?: string | undefined; password_hash?: { salt: string; hash: string; iterations: number } | undefined; role: BusinessRole };
export type SessionUser = { id: string; email: string; role: BusinessRole };
