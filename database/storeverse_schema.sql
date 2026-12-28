-- ============================================================
-- Storeverse full database script (Supabase / PostgreSQL)
-- Run once on a NEW, empty Supabase project:
--   Supabase SQL editor -> paste -> Run
--   or: psql "$DATABASE_URL" -f database/storeverse_schema.sql
-- Generated from drizzle/migrations in order by scripts/generate-schema.ts. Do not edit by hand.
-- ============================================================

-- ---------- 0000_storeverse_core_schema.sql ----------
-- ============================================================
-- Storeverse core schema: roles, profiles, sourcing workflow,
-- delivery, messaging, notifications, audit chain, escrow,
-- sealed quotes, AI decision chain, per-user saved state.
-- ============================================================

create type public.app_role as enum ('manager', 'vendor', 'delivery', 'auditor', 'admin');

create or replace function public.iso(t timestamptz) returns text
language sql immutable set search_path = public as
$$ select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

create or replace function public.sha256_hex(s text) returns text
language sql immutable set search_path = public as
$$ select encode(sha256(convert_to(s, 'UTF8')), 'hex') $$;

create or replace function public.km_between(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
language sql immutable set search_path = public as $$
  select case when lat1 is null or lng1 is null or lat2 is null or lng2 is null then null else
    6371 * 2 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
  end
$$;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Read own role" on public.user_roles for select to authenticated using (user_id = auth.uid());

create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create or replace function public.role_of(_user_id uuid) returns public.app_role
language sql stable security definer set search_path = public as
$$ select role from public.user_roles where user_id = _user_id limit 1 $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name text not null default '' check (char_length(display_name) <= 100),
  business_name text not null default '' check (char_length(business_name) <= 150),
  phone text not null default '' check (char_length(phone) <= 30),
  latitude float8 check (latitude between -90 and 90),
  longitude float8 check (longitude between -180 and 180),
  business_type text,
  supply_categories text[] not null default '{}',
  address text not null default '' check (char_length(address) <= 500),
  business_details text not null default '' check (char_length(business_details) <= 1000),
  gstin text not null default '' check (char_length(gstin) <= 30),
  photo text not null default '',
  logo text not null default '',
  banner text not null default '',
  online boolean not null default false,
  live_at timestamptz,
  vehicle text not null default '' check (char_length(vehicle) <= 40),
  partner_approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.profiles to authenticated;
grant update (display_name, business_name, phone, latitude, longitude, address, business_details, gstin, photo, logo, banner) on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "Read own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "Update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create or replace function public.my_business_type() returns text
language sql stable security definer set search_path = public as
$$ select business_type from public.profiles where id = auth.uid() $$;

create or replace function public.name_of(_id uuid) returns text
language sql stable security definer set search_path = public as
$$ select coalesce(nullif(business_name, ''), nullif(display_name, ''), username, 'Someone') from public.profiles where id = _id $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r text := meta->>'role';
  base text := lower(regexp_replace(coalesce(nullif(meta->>'username', ''), split_part(new.email, '@', 1), 'user'), '[^a-z0-9_]', '', 'gi'));
  uname text;
begin
  if r is null or r not in ('manager', 'vendor', 'delivery') then r := 'manager'; end if;
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  uname := base;
  while exists (select 1 from public.profiles where username = uname) loop
    uname := base || '_' || substr(md5(random()::text), 1, 4);
  end loop;
  insert into public.profiles (id, username, display_name, business_name, phone)
  values (new.id, uname, left(coalesce(nullif(meta->>'display_name', ''), uname), 100), left(coalesce(meta->>'business_name', ''), 150), left(coalesce(meta->>'phone', ''), 30));
  insert into public.user_roles (user_id, role) values (new.id, r::public.app_role);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as
$$ select not exists (select 1 from public.profiles where username = lower(trim(p_username))) $$;
grant execute on function public.username_available(text) to anon, authenticated;

create table public.user_kv (
  user_id uuid not null,
  key text not null check (char_length(key) <= 200),
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
grant select, insert, update, delete on public.user_kv to authenticated;
grant all on public.user_kv to service_role;
alter table public.user_kv enable row level security;
create policy "Own saved state" on public.user_kv for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  manager_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  contact_name text not null default '',
  company_name text not null default '',
  phone text not null default '',
  country text not null default '',
  language text not null default '',
  category text not null default '',
  quantity numeric not null default 1,
  notes text not null default '',
  delivery_address text not null default '',
  latitude float8,
  longitude float8,
  items jsonb not null default '[]',
  business_type text,
  required_by text,
  urgency text not null default 'normal' check (urgency in ('normal', 'urgent')),
  status text not null default 'open' check (status in ('open', 'vendor_selected')),
  selected_vendor_id uuid,
  sealed jsonb,
  created_at timestamptz not null default now()
);
create index on public.requests (manager_id, created_at desc);
create index on public.requests (business_type, created_at desc);
grant select on public.requests to authenticated;
grant all on public.requests to service_role;
alter table public.requests enable row level security;
create policy "Manager reads own requests" on public.requests for select to authenticated using (manager_id = auth.uid());
create policy "Vendor reads requests of own trade" on public.requests for select to authenticated
  using (public.has_role(auth.uid(), 'vendor') and (business_type is null or business_type = public.my_business_type()));

create table public.vendor_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  vendor_id uuid not null,
  status text not null check (status in ('accepted', 'rejected')),
  reasons text[],
  message text,
  brands text[],
  delivery_eta text,
  free_delivery_above numeric,
  price_range text,
  reject_reason text,
  note text,
  alternatives jsonb,
  created_at timestamptz not null default now(),
  unique (request_id, vendor_id)
);
create index on public.vendor_responses (vendor_id);
grant select on public.vendor_responses to authenticated;
grant all on public.vendor_responses to service_role;
alter table public.vendor_responses enable row level security;
create policy "Vendor reads own responses" on public.vendor_responses for select to authenticated using (vendor_id = auth.uid());
create policy "Manager reads responses to own requests" on public.vendor_responses for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id and r.manager_id = auth.uid()));

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  vendor_id uuid not null,
  manager_id uuid not null,
  item text not null default '',
  quantity numeric not null default 0,
  unit_price numeric not null default 0,
  delivery_charge numeric not null default 0,
  delivery_partner text not null default 'Vendor delivery',
  currency text not null default 'INR',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'dispatched', 'delivered')),
  payment_method text check (payment_method in ('cod', 'online')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  lines jsonb not null default '[]',
  gst_percent numeric not null default 0,
  note text not null default '',
  delivery_estimate text not null default '',
  rating int check (rating between 1 and 5),
  price_commitment text,
  price_salt text,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.invoices (vendor_id, created_at desc);
create index on public.invoices (manager_id, created_at desc);
create index on public.invoices (request_id);
grant select on public.invoices to authenticated;
grant all on public.invoices to service_role;
alter table public.invoices enable row level security;
create policy "Parties read invoice" on public.invoices for select to authenticated using (vendor_id = auth.uid() or manager_id = auth.uid());

create table public.escrow (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  manager_id uuid not null,
  vendor_id uuid not null,
  amount numeric not null default 0,
  state text not null default 'held' check (state in ('held', 'released', 'disputed', 'refunded')),
  reason text,
  disputed_at timestamptz,
  updated_at timestamptz not null default now()
);
grant select on public.escrow to authenticated;
grant all on public.escrow to service_role;
alter table public.escrow enable row level security;
create policy "Parties read escrow" on public.escrow for select to authenticated using (vendor_id = auth.uid() or manager_id = auth.uid());

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null default auth.uid(),
  category text not null check (char_length(category) between 1 and 150),
  item text not null check (char_length(item) between 1 and 200),
  in_stock boolean not null default false,
  quantity int not null default 0 check (quantity between 0 and 1000000),
  unit_price numeric not null default 0 check (unit_price >= 0),
  brands text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create unique index inventory_vendor_item on public.inventory (vendor_id, lower(item));
grant select, insert, update, delete on public.inventory to authenticated;
grant all on public.inventory to service_role;
alter table public.inventory enable row level security;
create policy "Vendor manages own catalog" on public.inventory for all to authenticated
  using (vendor_id = auth.uid()) with check (vendor_id = auth.uid() and public.has_role(auth.uid(), 'vendor'));
create policy "Managers read catalogs of their trade" on public.inventory for select to authenticated
  using (public.has_role(auth.uid(), 'manager') and (public.my_business_type() is null or exists (select 1 from public.profiles p where p.id = vendor_id and (p.business_type is null or p.business_type = public.my_business_type()))));

create sequence public.job_code_seq start 1001;
create table public.delivery_jobs (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  request_id uuid not null,
  vendor_id uuid not null,
  manager_id uuid not null,
  pickup_address text not null,
  pickup_lat float8, pickup_lng float8,
  drop_address text not null,
  drop_lat float8, drop_lng float8,
  items text[] not null default '{}',
  size text not null default 'Small' check (size in ('Small', 'Medium', 'Large')),
  weight_kg numeric not null default 1,
  required_by text not null default '',
  fee numeric not null default 0,
  status text not null default 'open' check (status in ('open', 'assigned', 'completed', 'cancelled')),
  partner_id uuid,
  agreed_fee numeric,
  pickup_ok boolean not null default false,
  delivery_ok boolean not null default false,
  pickup_photo text not null default '',
  drop_photo text not null default '',
  stage int not null default -1 check (stage between -1 and 5),
  paused text,
  paused_at timestamptz,
  history jsonb not null default '[]',
  partner_rating int check (partner_rating between 1 and 5),
  partner_feedback text,
  assigned_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.delivery_jobs (vendor_id); create index on public.delivery_jobs (manager_id); create index on public.delivery_jobs (partner_id); create index on public.delivery_jobs (invoice_id);

create table public.job_offers (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.delivery_jobs(id) on delete cascade,
  partner_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'countered', 'closed')),
  note text,
  counter_fee numeric,
  distance_km numeric,
  sent_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (job_id, partner_id)
);
create index on public.job_offers (partner_id);

create or replace function public.can_see_job(_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.delivery_jobs j where j.id = _job and (j.vendor_id = auth.uid() or j.manager_id = auth.uid() or j.partner_id = auth.uid()))
      or exists (select 1 from public.job_offers o where o.job_id = _job and o.partner_id = auth.uid())
$$;

grant select on public.delivery_jobs to authenticated;
grant all on public.delivery_jobs to service_role;
alter table public.delivery_jobs enable row level security;
create policy "Related people read job" on public.delivery_jobs for select to authenticated using (public.can_see_job(id));

grant select on public.job_offers to authenticated;
grant all on public.job_offers to service_role;
alter table public.job_offers enable row level security;
create policy "Partner reads own offer" on public.job_offers for select to authenticated using (partner_id = auth.uid());
create policy "Vendor reads offers of own job" on public.job_offers for select to authenticated
  using (exists (select 1 from public.delivery_jobs j where j.id = job_id and j.vendor_id = auth.uid()));

create table public.job_codes (
  job_id uuid not null references public.delivery_jobs(id) on delete cascade,
  kind text not null check (kind in ('pickup', 'delivery')),
  code text not null,
  attempts int not null default 0,
  locked_until timestamptz,
  primary key (job_id, kind)
);
grant select on public.job_codes to authenticated;
grant all on public.job_codes to service_role;
alter table public.job_codes enable row level security;
create policy "Vendor reads pickup code" on public.job_codes for select to authenticated
  using (kind = 'pickup' and exists (select 1 from public.delivery_jobs j where j.id = job_id and j.vendor_id = auth.uid()));
create policy "Manager reads delivery code" on public.job_codes for select to authenticated
  using (kind = 'delivery' and exists (select 1 from public.delivery_jobs j where j.id = job_id and j.manager_id = auth.uid()));

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.messages (sender_id, created_at); create index on public.messages (recipient_id, created_at);
grant select on public.messages to authenticated;
grant all on public.messages to service_role;
alter table public.messages enable row level security;
create policy "Read own messages" on public.messages for select to authenticated using (sender_id = auth.uid() or recipient_id = auth.uid());

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  type text not null check (type in ('request', 'accepted', 'invoice', 'delivery', 'message', 'system')),
  title text not null,
  body text not null default '',
  link jsonb,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
grant select, delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
alter table public.notifications enable row level security;
create policy "Read own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "Delete own notifications" on public.notifications for delete to authenticated using (user_id = auth.uid());

create or replace function public.notify_user(_uid uuid, _type text, _title text, _body text, _link jsonb) returns void
language sql security definer set search_path = public as
$$ insert into public.notifications (user_id, type, title, body, link) values (_uid, _type, left(_title, 200), left(_body, 500), _link) $$;
revoke execute on function public.notify_user(uuid, text, text, text, jsonb) from public, anon, authenticated;

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  action text not null check (char_length(action) between 1 and 120),
  detail text not null default '' check (char_length(detail) <= 500),
  created_at timestamptz not null default now()
);
create index on public.activity (user_id, created_at desc);
grant select, insert on public.activity to authenticated;
grant all on public.activity to service_role;
alter table public.activity enable row level security;
create policy "Read own activity" on public.activity for select to authenticated using (user_id = auth.uid());
create policy "Write own activity" on public.activity for insert to authenticated with check (user_id = auth.uid());

create or replace function public.log_activity(_uid uuid, _action text, _detail text) returns void
language sql security definer set search_path = public as
$$ insert into public.activity (user_id, action, detail) values (_uid, left(_action, 120), left(coalesce(_detail, ''), 500)) $$;
revoke execute on function public.log_activity(uuid, text, text) from public, anon, authenticated;

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('contact', 'problem')),
  subject text not null check (char_length(subject) between 3 and 150),
  body text not null check (char_length(body) between 10 and 4000),
  created_at timestamptz not null default now()
);
grant select, insert on public.support_tickets to authenticated;
grant all on public.support_tickets to service_role;
alter table public.support_tickets enable row level security;
create policy "Own tickets read" on public.support_tickets for select to authenticated using (user_id = auth.uid());
create policy "Own tickets write" on public.support_tickets for insert to authenticated with check (user_id = auth.uid());

create table public.audit_log (
  seq bigint primary key,
  id uuid not null default gen_random_uuid() unique,
  who_id text not null,
  action text not null,
  detail text not null default '',
  at_iso text not null,
  prev_hash text not null,
  hash text not null,
  created_at timestamptz not null default now()
);
grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create policy "Read own audit rows" on public.audit_log for select to authenticated using (who_id = auth.uid()::text);

create or replace function public.audit_seal() returns trigger
language plpgsql security definer set search_path = public as $$
declare last_seq bigint; last_hash text;
begin
  perform pg_advisory_xact_lock(hashtext('audit_log_chain'));
  select seq, hash into last_seq, last_hash from public.audit_log order by seq desc limit 1;
  new.seq := coalesce(last_seq, 0) + 1;
  new.prev_hash := coalesce(last_hash, repeat('0', 64));
  if new.at_iso is null or new.at_iso = '' then new.at_iso := public.iso(now()); end if;
  new.hash := public.sha256_hex(new.seq || '|' || new.who_id || '|' || new.action || '|' || new.detail || '|' || new.at_iso || '|' || new.prev_hash);
  return new;
end $$;
create trigger audit_seal before insert on public.audit_log for each row execute function public.audit_seal();

create or replace function public.audit_append_only() returns trigger
language plpgsql set search_path = public as $$
begin raise exception 'The audit log is append-only'; end $$;
create trigger audit_no_update before update or delete on public.audit_log for each row execute function public.audit_append_only();

create or replace function public.write_audit(_who text, _action text, _detail text, _at timestamptz default now()) returns void
language sql security definer set search_path = public as
$$ insert into public.audit_log (who_id, action, detail, at_iso, prev_hash, hash, seq) values (_who, _action, coalesce(_detail, ''), public.iso(_at), '', '', 0) $$;
revoke execute on function public.write_audit(text, text, text, timestamptz) from public, anon, authenticated;

create or replace function public.activity_to_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.write_audit(new.user_id::text, new.action, new.detail, new.created_at); return new; end $$;
create trigger activity_to_audit after insert on public.activity for each row execute function public.activity_to_audit();

create or replace function public.verify_audit_chain() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare r record; prev text := repeat('0', 64);
begin
  for r in select * from public.audit_log order by seq loop
    if r.prev_hash <> prev or r.hash <> public.sha256_hex(r.seq || '|' || r.who_id || '|' || r.action || '|' || r.detail || '|' || r.at_iso || '|' || r.prev_hash) then
      return r.seq;
    end if;
    prev := r.hash;
  end loop;
  return null;
end $$;
revoke execute on function public.verify_audit_chain() from public, anon, authenticated;

create table public.login_guard (
  email_hash text primary key,
  fails int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
grant all on public.login_guard to service_role;
alter table public.login_guard enable row level security;

create table public.login_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  email_hash text not null,
  ip_hash text,
  ok boolean not null,
  locked boolean not null default false,
  user_agent text not null default '',
  at timestamptz not null default now()
);
create index on public.login_events (email_hash, at desc); create index on public.login_events (user_id, at desc);
grant select on public.login_events to authenticated;
grant all on public.login_events to service_role;
alter table public.login_events enable row level security;
create policy "Read own sign-ins" on public.login_events for select to authenticated using (user_id = auth.uid());

create table public.mfa_backup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.mfa_backup_codes (user_id);
grant select on public.mfa_backup_codes to authenticated;
grant all on public.mfa_backup_codes to service_role;
alter table public.mfa_backup_codes enable row level security;
create policy "Read own backup code status" on public.mfa_backup_codes for select to authenticated using (user_id = auth.uid());

create or replace function public.create_backup_codes(p_hashes text[]) returns int
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  if array_length(p_hashes, 1) is null or array_length(p_hashes, 1) > 20 then raise exception 'Invalid backup codes.'; end if;
  delete from public.mfa_backup_codes where user_id = auth.uid();
  insert into public.mfa_backup_codes (user_id, code_hash) select auth.uid(), h from unnest(p_hashes) h where h ~ '^[0-9a-f]{64}$';
  perform public.log_activity(auth.uid(), 'Turned on two-step verification', 'Backup codes created');
  return array_length(p_hashes, 1);
end $$;

create table public.sealed_quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  vendor_id uuid not null,
  commitment text not null check (commitment ~ '^[0-9a-f]{64}$'),
  committed_at timestamptz not null default now(),
  revealed jsonb,
  unique (request_id, vendor_id)
);
grant select on public.sealed_quotes to authenticated;
grant all on public.sealed_quotes to service_role;
alter table public.sealed_quotes enable row level security;
create policy "Vendor reads own sealed quote" on public.sealed_quotes for select to authenticated using (vendor_id = auth.uid());
create policy "Manager reads sealed quotes of own request" on public.sealed_quotes for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id and r.manager_id = auth.uid()));

create table public.ai_decisions (
  seq bigint primary key,
  id uuid not null default gen_random_uuid() unique,
  actor uuid not null,
  feature text not null,
  decision text not null check (decision in ('approved', 'edited', 'rejected')),
  summary text not null default '',
  detail text not null default '',
  input_hash text not null,
  output_hash text not null,
  at_iso text not null,
  prev_hash text not null,
  hash text not null,
  audit_id uuid not null,
  created_at timestamptz not null default now()
);
grant select on public.ai_decisions to authenticated;
grant all on public.ai_decisions to service_role;
alter table public.ai_decisions enable row level security;
create policy "Read own AI decisions" on public.ai_decisions for select to authenticated using (actor = auth.uid());

create or replace function public.record_ai_decision(p_feature text, p_decision text, p_summary text, p_detail text, p_input_hash text, p_output_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare last_seq bigint; last_hash text; s bigint; prev text; at_text text := public.iso(now()); h text; aid uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); label text;
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  if p_decision not in ('approved', 'edited', 'rejected') then raise exception 'Invalid decision.'; end if;
  if p_input_hash !~ '^[0-9a-f]{64}$' or p_output_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid hash.'; end if;
  perform pg_advisory_xact_lock(hashtext('ai_decisions_chain'));
  select seq, hash into last_seq, last_hash from public.ai_decisions order by seq desc limit 1;
  s := coalesce(last_seq, 0) + 1; prev := coalesce(last_hash, repeat('0', 64));
  h := public.sha256_hex(s || '|' || auth.uid() || '|' || p_feature || '|' || p_decision || '|' || p_input_hash || '|' || p_output_hash || '|' || at_text || '|' || prev);
  insert into public.ai_decisions (seq, id, actor, feature, decision, summary, detail, input_hash, output_hash, at_iso, prev_hash, hash, audit_id)
  values (s, rid, auth.uid(), left(p_feature, 40), p_decision, left(coalesce(p_summary, ''), 200), left(coalesce(p_detail, ''), 300), p_input_hash, p_output_hash, at_text, prev, h, aid);
  label := initcap(p_decision) || ' an AI suggestion';
  insert into public.activity (id, user_id, action, detail) values (aid, auth.uid(), label,
    left(p_feature || ': ' || left(coalesce(p_summary, ''), 120) || ' · input ' || left(p_input_hash, 12) || ' · output ' || left(p_output_hash, 12) || ' · prev ' || left(prev, 12), 500));
  return jsonb_build_object('id', rid, 'seq', s, 'hash', h, 'prev_hash', prev, 'at', at_text, 'audit_id', aid);
end $$;

alter publication supabase_realtime add table public.requests, public.vendor_responses, public.invoices, public.escrow, public.inventory,
  public.delivery_jobs, public.job_offers, public.job_codes, public.messages, public.notifications, public.activity, public.sealed_quotes, public.user_kv;

-- ---------- 0001_storeverse_workflow_functions.sql ----------
-- ============================================================
-- Workflow functions. Every status change goes through these.
-- Each checks the caller (auth.uid()) and role on the server.
-- ============================================================

create or replace function public.jtext_array(j jsonb) returns text[]
language sql immutable set search_path = public as
$$ select case when jsonb_typeof(j) = 'array' then array(select jsonb_array_elements_text(j)) else null end $$;

-- Step-up: when the account has a verified authenticator, money actions need an aal2 session.
create or replace function public.require_aal2() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
     and coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'Confirm this action with your authenticator app first.';
  end if;
end $$;

-- People directory: safe columns only. Locations of delivery partners are shown to vendors and to people sharing a job with them.
create or replace function public.directory()
returns table (
  id uuid, role public.app_role, username text, display_name text, business_name text, phone text,
  latitude float8, longitude float8, business_type text, supply_categories text[], address text, gstin text,
  photo text, logo text, online boolean, live_at timestamptz, vehicle text, partner_approved boolean,
  created_at timestamptz, vendor_rating numeric, partner_rating numeric
)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); my_role public.app_role := public.role_of(auth.uid());
begin
  if me is null or my_role = 'auditor' then return; end if;
  return query
  select p.id, ur.role, p.username, p.display_name, p.business_name,
    case when p.id = me or exists (
      select 1 from public.delivery_jobs j where j.status in ('assigned', 'completed') and ((j.partner_id = p.id and (j.vendor_id = me or j.manager_id = me)) or (j.partner_id = me and (j.vendor_id = p.id or j.manager_id = p.id)) or (j.vendor_id = p.id and j.manager_id = me) or (j.manager_id = p.id and j.vendor_id = me))
    ) or exists (select 1 from public.invoices i where (i.vendor_id = p.id and i.manager_id = me) or (i.manager_id = p.id and i.vendor_id = me)) then p.phone else '' end,
    case when ur.role <> 'delivery' or p.id = me or my_role = 'vendor' or exists (select 1 from public.delivery_jobs j where j.partner_id = p.id and j.status = 'assigned' and (j.manager_id = me or j.vendor_id = me)) then p.latitude end,
    case when ur.role <> 'delivery' or p.id = me or my_role = 'vendor' or exists (select 1 from public.delivery_jobs j where j.partner_id = p.id and j.status = 'assigned' and (j.manager_id = me or j.vendor_id = me)) then p.longitude end,
    p.business_type, p.supply_categories, case when ur.role = 'delivery' and p.id <> me then '' else p.address end,
    case when p.id = me then p.gstin else '' end,
    p.photo, p.logo, p.online, p.live_at, p.vehicle, p.partner_approved, p.created_at,
    (select round(avg(i.rating)::numeric, 1) from public.invoices i where i.vendor_id = p.id and i.rating is not null),
    (select round(avg(j.partner_rating)::numeric, 1) from public.delivery_jobs j where j.partner_id = p.id and j.partner_rating is not null)
  from public.profiles p join public.user_roles ur on ur.user_id = p.id
  where ur.role <> 'auditor';
end $$;

-- ---------- business type (chosen once) ----------
create or replace function public.choose_business(p_slug text, p_categories text[] default '{}', p_items jsonb default '[]')
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r public.app_role := public.role_of(auth.uid()); cur text;
begin
  if uid is null then raise exception 'Please sign in again.'; end if;
  if p_slug !~ '^[a-z-]{2,60}$' then raise exception 'Choose a valid business.'; end if;
  select business_type into cur from public.profiles where id = uid for update;
  if cur is not null then raise exception 'Your business is already set and cannot be changed.'; end if;
  if r = 'manager' then
    update public.profiles set business_type = p_slug, updated_at = now() where id = uid;
    perform public.log_activity(uid, 'Chose business', p_slug);
  elsif r = 'vendor' then
    if coalesce(array_length(p_categories, 1), 0) = 0 or array_length(p_categories, 1) > 50 then raise exception 'Choose at least one category.'; end if;
    update public.profiles set business_type = p_slug, supply_categories = p_categories, updated_at = now() where id = uid;
    insert into public.inventory (vendor_id, category, item)
      select uid, left(x->>'category', 150), left(x->>'item', 200) from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
      where coalesce(x->>'item', '') <> '' and coalesce(x->>'category', '') <> ''
      on conflict do nothing;
    perform public.log_activity(uid, 'Set up business', p_slug || ' · ' || array_length(p_categories, 1) || ' categories');
  else
    raise exception 'Only managers and vendors choose a business.';
  end if;
end $$;

-- ---------- requests ----------
create or replace function public.broadcast_request(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rid uuid; bt text; v record; t text := trim(coalesce(p->>'title', ''));
begin
  if uid is null or not public.has_role(uid, 'manager') then raise exception 'Request could not be sent. Check your details and manager access.'; end if;
  if char_length(t) < 1 or char_length(t) > 200 then raise exception 'Add a title for the request.'; end if;
  if jsonb_typeof(coalesce(p->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) > 100 then raise exception 'Too many items.'; end if;
  bt := coalesce(nullif(p->>'business_type', ''), public.my_business_type());
  insert into public.requests (manager_id, title, contact_name, company_name, phone, country, language, category, quantity, notes, delivery_address,
    latitude, longitude, items, business_type, required_by, urgency, sealed)
  values (uid, t, left(coalesce(p->>'contact_name', ''), 100), left(coalesce(p->>'company_name', ''), 150), left(coalesce(p->>'phone', ''), 30),
    left(coalesce(p->>'country', ''), 100), left(coalesce(p->>'language', ''), 100), left(coalesce(p->>'category', ''), 100),
    greatest(1, coalesce((p->>'quantity')::numeric, 1)), left(coalesce(p->>'notes', ''), 4000), left(coalesce(p->>'delivery_address', ''), 1000),
    (p->>'latitude')::float8, (p->>'longitude')::float8, coalesce(p->'items', '[]'::jsonb), bt, nullif(p->>'required_by', ''),
    case when p->>'urgency' = 'urgent' then 'urgent' else 'normal' end,
    case when jsonb_typeof(p->'sealed') = 'object' then p->'sealed' else null end)
  returning id into rid;
  perform public.log_activity(uid, 'Sent a request', t);
  for v in select ur.user_id from public.user_roles ur join public.profiles pr on pr.id = ur.user_id
           where ur.role = 'vendor' and (bt is null or pr.business_type is null or pr.business_type = bt) loop
    perform public.notify_user(v.user_id, 'request', 'New request', coalesce(nullif(p->>'company_name', ''), public.name_of(uid)) || ': ' || t, '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  end loop;
  return rid;
end $$;

create or replace function public.request_recipient_count(p_request uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.user_roles ur join public.profiles pr on pr.id = ur.user_id, public.requests r
  where r.id = p_request and r.manager_id = auth.uid() and ur.role = 'vendor' and (r.business_type is null or pr.business_type is null or pr.business_type = r.business_type)
$$;

create or replace function public.respond_to_request(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; st text := p->>'status';
begin
  select * into req from public.requests where id = (p->>'request_id')::uuid;
  if uid is null or not public.has_role(uid, 'vendor') or req.id is null or (req.business_type is not null and req.business_type is distinct from public.my_business_type())
     or exists (select 1 from public.vendor_responses where request_id = req.id and vendor_id = uid) then
    raise exception 'Response could not be saved. You may have already responded.';
  end if;
  if req.status = 'vendor_selected' then raise exception 'This request is closed.'; end if;
  if st not in ('accepted', 'rejected') then raise exception 'Choose accept or reject.'; end if;
  insert into public.vendor_responses (request_id, vendor_id, status, reasons, message, brands, delivery_eta, free_delivery_above, price_range, reject_reason, note, alternatives)
  values (req.id, uid, st, public.jtext_array(p->'reasons'), left(p->>'message', 500), public.jtext_array(p->'brands'), left(p->>'delivery_eta', 60),
    (p->>'free_delivery_above')::numeric, left(p->>'price_range', 80), left(p->>'reject_reason', 40), left(p->>'note', 500),
    case when jsonb_typeof(p->'alternatives') = 'array' then p->'alternatives' else null end);
  perform public.log_activity(uid, case when st = 'accepted' then 'Accepted a request' else 'Rejected a request' end, req.title);
  if st = 'accepted' then
    perform public.notify_user(req.manager_id, 'accepted', 'Vendor accepted', public.name_of(uid) || ' accepted “' || req.title || '”',
      jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', req.id)));
  end if;
end $$;

create or replace function public.select_vendor(p_request uuid, p_vendor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; v record;
begin
  select * into req from public.requests where id = p_request for update;
  if uid is null or req.id is null or req.manager_id <> uid
     or not exists (select 1 from public.vendor_responses where request_id = p_request and vendor_id = p_vendor and status = 'accepted') then
    raise exception 'Vendor could not be selected.';
  end if;
  if req.status = 'vendor_selected' then raise exception 'A vendor is already selected for this request.'; end if;
  update public.requests set status = 'vendor_selected', selected_vendor_id = p_vendor where id = p_request;
  perform public.log_activity(uid, 'Selected a vendor', public.name_of(p_vendor) || ' for ' || req.title);
  perform public.notify_user(p_vendor, 'accepted', 'You''ve been selected', coalesce(nullif(req.company_name, ''), public.name_of(uid)) || ' chose you for “' || req.title || '”. Send your invoice.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  for v in select vendor_id from public.vendor_responses where request_id = p_request and status = 'accepted' and vendor_id <> p_vendor loop
    perform public.notify_user(v.vendor_id, 'request', 'Request closed', 'The manager chose another vendor for “' || req.title || '”.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  end loop;
end $$;

-- ---------- invoices ----------
create or replace function public.invoice_total(i public.invoices) returns numeric
language sql immutable set search_path = public as $$
  select case when jsonb_array_length(i.lines) > 0 then
    round(round(sub, 2) + round(round(sub, 2) * coalesce(i.gst_percent, 0) / 100, 2) + round(coalesce(i.delivery_charge, 0), 2), 2)
  else round(i.quantity * i.unit_price + i.delivery_charge, 2) end
  from (select coalesce(sum((l->>'quantity')::numeric * (l->>'unit_price')::numeric), 0) as sub from jsonb_array_elements(i.lines) l) s
$$;

create or replace function public.issue_invoice(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; qty numeric; sub numeric; iid uuid; n int;
begin
  select * into req from public.requests where id = (p->>'p_request_id')::uuid;
  if uid is null or not public.has_role(uid, 'vendor') or req.id is null or req.selected_vendor_id is distinct from uid
     or exists (select 1 from public.invoices where request_id = req.id and vendor_id = uid and status <> 'rejected') then
    raise exception 'Invoice could not be sent. Only the selected vendor can invoice, once.';
  end if;
  n := jsonb_array_length(coalesce(p->'lines', '[]'::jsonb));
  if n < 1 or n > 100 then raise exception 'Add at least one line.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'lines') l where coalesce((l->>'quantity')::numeric, 0) <= 0 or coalesce((l->>'unit_price')::numeric, -1) < 0 or coalesce(l->>'name', '') = '') then
    raise exception 'Check each line has a name, a quantity and a price.';
  end if;
  select coalesce(sum((l->>'quantity')::numeric), 0), coalesce(sum((l->>'quantity')::numeric * (l->>'unit_price')::numeric), 0) into qty, sub from jsonb_array_elements(p->'lines') l;
  insert into public.invoices (request_id, vendor_id, manager_id, item, quantity, unit_price, delivery_charge, lines, gst_percent, note, delivery_estimate, price_commitment, price_salt)
  values (req.id, uid, req.manager_id, req.title, qty, case when qty > 0 then sub / qty else 0 end, greatest(0, coalesce((p->>'delivery_charge')::numeric, 0)),
    p->'lines', least(100, greatest(0, coalesce((p->>'gst_percent')::numeric, 0))), left(coalesce(p->>'note', ''), 1000), left(coalesce(p->>'delivery_estimate', ''), 80),
    case when p->>'price_commitment' ~ '^[0-9a-f]{64}$' then p->>'price_commitment' end, case when p->>'price_salt' ~ '^[0-9a-f]{32}$' then p->>'price_salt' end)
  returning id into iid;
  perform public.log_activity(uid, 'Sent an invoice', req.title);
  perform public.notify_user(req.manager_id, 'invoice', 'New invoice', public.name_of(uid) || ' sent an invoice for “' || req.title || '”',
    jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', req.id)));
  return iid;
end $$;

-- Lines and prices are fixed once sent, so the price commitment stays meaningful.
create or replace function public.invoice_lock_prices() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.lines is distinct from old.lines or new.delivery_charge is distinct from old.delivery_charge or new.gst_percent is distinct from old.gst_percent
     or new.price_commitment is distinct from old.price_commitment or new.price_salt is distinct from old.price_salt then
    raise exception 'Invoice prices cannot change after they are sent.';
  end if;
  return new;
end $$;
create trigger invoice_lock_prices before update on public.invoices for each row execute function public.invoice_lock_prices();

create or replace function public.decide_invoice(p_invoice uuid, p_action text, p_payment_method text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices; is_mgr boolean; is_vnd boolean;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice action is not available. Refresh and try again.'; end if;
  is_mgr := uid = i.manager_id and public.has_role(uid, 'manager');
  is_vnd := uid = i.vendor_id and public.has_role(uid, 'vendor');
  if is_mgr and i.status = 'pending' and p_action = 'approve' then
    perform public.require_aal2();
    if coalesce(p_payment_method, 'cod') <> 'cod' then raise exception 'Only cash on delivery is available right now.'; end if;
    if exists (select 1 from public.invoices x where x.request_id = i.request_id and x.status in ('approved', 'dispatched', 'delivered')) then
      raise exception 'Another invoice is already approved for this request.';
    end if;
    update public.invoices set status = 'approved', payment_method = 'cod', approved_at = now() where id = i.id;
    insert into public.escrow (invoice_id, manager_id, vendor_id, amount, state) values (i.id, i.manager_id, i.vendor_id, public.invoice_total(i), 'held')
      on conflict (invoice_id) do update set state = 'held', amount = excluded.amount, updated_at = now();
    perform public.log_activity(uid, 'Approved an invoice', i.item);
    perform public.notify_user(i.vendor_id, 'invoice', 'Invoice approved', public.name_of(uid) || ' approved your invoice for “' || i.item || '”. Create a delivery job.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  elsif is_mgr and i.status = 'pending' and p_action = 'reject' then
    update public.invoices set status = 'rejected' where id = i.id;
    perform public.log_activity(uid, 'Rejected an invoice', i.item);
    perform public.notify_user(i.vendor_id, 'invoice', 'Invoice rejected', public.name_of(uid) || ' rejected your invoice for “' || i.item || '”. You can send a new one.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  elsif is_vnd and i.status = 'approved' and p_action = 'dispatch' and i.payment_method = 'cod' then
    update public.invoices set status = 'dispatched' where id = i.id;
    perform public.log_activity(uid, 'Dispatched an order', i.item);
  elsif is_mgr and i.status = 'dispatched' and p_action = 'deliver' then
    update public.invoices set status = 'delivered', payment_status = case when payment_method = 'cod' then 'paid' else payment_status end where id = i.id;
    perform public.log_activity(uid, 'Confirmed delivery', i.item);
  else
    raise exception 'Invoice action is not available. Refresh and try again.';
  end if;
end $$;

create or replace function public.rate_vendor(p_invoice uuid, p_rating int) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  if i.id is null or i.manager_id <> uid or i.status <> 'delivered' then raise exception 'You can rate a vendor after delivery.'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  update public.invoices set rating = p_rating where id = i.id;
  perform public.log_activity(uid, 'Rated a vendor', public.name_of(i.vendor_id) || ' · ' || p_rating || '/5');
  perform public.notify_user(i.vendor_id, 'invoice', 'New review', public.name_of(uid) || ' rated you ' || p_rating || '/5 for “' || i.item || '”', '{"to":"/sourcing","search":{"section":"reviews"}}'::jsonb);
end $$;

-- ---------- escrow ----------
create or replace function public.release_escrow(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; i public.invoices; delivered boolean;
begin
  select * into e from public.escrow where invoice_id = p_invoice for update;
  select * into i from public.invoices where id = p_invoice;
  if e.invoice_id is null or e.manager_id <> uid then raise exception 'Invoice not found.'; end if;
  perform public.require_aal2();
  delivered := i.status = 'delivered' or exists (select 1 from public.delivery_jobs j where j.invoice_id = p_invoice and j.delivery_ok);
  if e.state <> 'held' or not delivered then raise exception 'Release unlocks after the delivery code is accepted.'; end if;
  update public.escrow set state = 'released', updated_at = now() where invoice_id = p_invoice;
  perform public.log_activity(uid, 'Released held payment', '₹' || e.amount);
  perform public.notify_user(e.vendor_id, 'invoice', 'Payment released', public.name_of(uid) || ' released the held payment for “' || i.item || '”.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

create or replace function public.dispute_escrow(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; i public.invoices;
begin
  select * into e from public.escrow where invoice_id = p_invoice for update;
  select * into i from public.invoices where id = p_invoice;
  if e.invoice_id is null or e.manager_id <> uid then raise exception 'Invoice not found.'; end if;
  if e.state <> 'held' then raise exception 'A dispute can only be raised while the payment is held.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say what went wrong.'; end if;
  update public.escrow set state = 'disputed', reason = left(trim(p_reason), 300), disputed_at = now(), updated_at = now() where invoice_id = p_invoice;
  perform public.log_activity(uid, 'Raised a payment dispute', left(trim(p_reason), 160));
  perform public.notify_user(e.vendor_id, 'invoice', 'Payment disputed', public.name_of(uid) || ' raised a dispute for “' || i.item || '”. An automated review has started.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

-- ---------- delivery ----------
create or replace function public.create_delivery_job(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices; vp public.profiles; req public.requests; jid uuid; c text;
begin
  select * into i from public.invoices where id = (p->>'invoice_id')::uuid;
  if uid is null or not public.has_role(uid, 'vendor') or i.id is null or i.vendor_id <> uid or i.status <> 'approved' then
    raise exception 'You can create a delivery job after the manager approves your invoice.';
  end if;
  perform public.require_aal2();
  if exists (select 1 from public.delivery_jobs where invoice_id = i.id and status <> 'cancelled') then raise exception 'A delivery job already exists for this order.'; end if;
  if char_length(trim(coalesce(p->>'pickup_address', ''))) < 5 or char_length(trim(coalesce(p->>'drop_address', ''))) < 5 then raise exception 'Add the pickup and drop addresses.'; end if;
  if coalesce((p->>'fee')::numeric, 0) <= 0 then raise exception 'Enter the delivery fee.'; end if;
  select * into vp from public.profiles where id = uid;
  select * into req from public.requests where id = i.request_id;
  c := 'DJ-' || nextval('public.job_code_seq');
  insert into public.delivery_jobs (code, invoice_id, request_id, vendor_id, manager_id, pickup_address, pickup_lat, pickup_lng, drop_address, drop_lat, drop_lng,
    items, size, weight_kg, required_by, fee)
  values (c, i.id, i.request_id, uid, i.manager_id, left(trim(p->>'pickup_address'), 500), vp.latitude, vp.longitude, left(trim(p->>'drop_address'), 500), req.latitude, req.longitude,
    coalesce(public.jtext_array(p->'items'), '{}'), case when p->>'size' in ('Small', 'Medium', 'Large') then p->>'size' else 'Small' end,
    greatest(0.1, coalesce((p->>'weight_kg')::numeric, 1)), left(coalesce(p->>'required_by', ''), 40), (p->>'fee')::numeric)
  returning id into jid;
  perform public.log_activity(uid, 'Created a delivery job', c || ' · ' || i.item);
  return jid;
end $$;

create or replace function public.send_job_offers(p_job uuid, p_partners uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; pid uuid; pp public.profiles; n int := 0;
begin
  select * into j from public.delivery_jobs where id = p_job;
  if j.id is null or j.vendor_id <> uid or j.status <> 'open' then raise exception 'This job can no longer be offered.'; end if;
  if coalesce(array_length(p_partners, 1), 0) = 0 or array_length(p_partners, 1) > 20 then raise exception 'Choose up to 20 partners.'; end if;
  foreach pid in array p_partners loop
    if not public.has_role(pid, 'delivery') then continue; end if;
    select * into pp from public.profiles where id = pid;
    insert into public.job_offers (job_id, partner_id, distance_km)
      values (j.id, pid, round(public.km_between(j.pickup_lat, j.pickup_lng, pp.latitude, pp.longitude)::numeric, 1))
      on conflict (job_id, partner_id) do nothing;
    if found then
      n := n + 1;
      perform public.notify_user(pid, 'delivery', 'New delivery job', public.name_of(uid) || ' · ' || j.pickup_address || ' → ' || j.drop_address || ' · ₹' || j.fee, '{"to":"/delivery","search":{"section":"jobs"}}'::jsonb);
    end if;
  end loop;
  perform public.log_activity(uid, 'Sent job to partners', j.code || ' · ' || n || ' partner(s)');
end $$;

create or replace function public.respond_to_job(p_job uuid, p_action text, p_note text default null, p_counter_fee numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; o public.job_offers; verb text;
begin
  select * into j from public.delivery_jobs where id = p_job;
  select * into o from public.job_offers where job_id = p_job and partner_id = uid for update;
  if j.id is null or o.id is null or j.status <> 'open' or o.status <> 'pending' then raise exception 'This job is no longer available.'; end if;
  if p_action not in ('accept', 'decline', 'counter') then raise exception 'Choose accept, decline or counter.'; end if;
  if p_action = 'counter' and coalesce(p_counter_fee, 0) <= 0 then raise exception 'Enter your fee.'; end if;
  update public.job_offers set status = case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'countered' end,
    note = left(p_note, 300), counter_fee = case when p_action = 'counter' then p_counter_fee end, responded_at = now() where id = o.id;
  verb := case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'sent a counter-offer of ₹' || p_counter_fee end;
  perform public.log_activity(uid, case p_action when 'accept' then 'Accepted a job' when 'decline' then 'Declined a job' else 'Sent a counter-offer' end, j.code);
  perform public.notify_user(j.vendor_id, 'delivery', 'Partner ' || verb, public.name_of(uid) || ' ' || verb || ' for ' || j.code || coalesce(' — ' || nullif(trim(p_note), ''), ''), '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

create or replace function public.four_digit_code() returns text
language sql volatile set search_path = public as
$$ select (1000 + floor(random() * 9000))::int::text $$;

create or replace function public.assign_job(p_job uuid, p_partner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; o public.job_offers; fee numeric; dcode text := public.four_digit_code(); v record;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
  select * into o from public.job_offers where job_id = p_job and partner_id = p_partner;
  if j.id is null or j.vendor_id <> uid or j.status <> 'open' then raise exception 'This job can no longer be assigned.'; end if;
  if o.id is null or o.status not in ('accepted', 'countered') then raise exception 'Choose a partner who accepted or sent a counter-offer.'; end if;
  perform public.require_aal2();
  fee := case when o.status = 'countered' then coalesce(o.counter_fee, j.fee) else j.fee end;
  update public.delivery_jobs set partner_id = p_partner, agreed_fee = fee, status = 'assigned', assigned_at = now(), stage = 0,
    history = jsonb_build_array(jsonb_build_object('label', 'Job assigned', 'at', public.iso(now()))) where id = j.id;
  insert into public.job_codes (job_id, kind, code) values (j.id, 'pickup', public.four_digit_code()), (j.id, 'delivery', dcode)
    on conflict (job_id, kind) do update set code = excluded.code, attempts = 0, locked_until = null;
  update public.job_offers set status = 'closed' where job_id = j.id and partner_id <> p_partner and status <> 'declined';
  update public.job_offers set status = 'accepted' where id = o.id;
  perform public.log_activity(uid, 'Assigned a delivery partner', public.name_of(p_partner) || ' · ' || j.code);
  perform public.notify_user(p_partner, 'delivery', 'Job assigned to you', j.code || ': head to ' || j.pickup_address || '. Agreed fee ₹' || fee || '.', '{"to":"/delivery","search":{"section":"active"}}'::jsonb);
  for v in select partner_id from public.job_offers where job_id = j.id and status = 'closed' loop
    perform public.notify_user(v.partner_id, 'delivery', 'Job closed', j.code || ' was given to another partner.', '{"to":"/delivery","search":{"section":"jobs"}}'::jsonb);
  end loop;
  perform public.notify_user(j.manager_id, 'delivery', 'Delivery partner assigned', public.name_of(p_partner) || ' will deliver your order. Your delivery code is ' || dcode || '.',
    jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', j.request_id)));
end $$;

-- Handover code check, bound to the partner's last shared position (200 m). Results: ok, wrong_code, locked, too_far, no_location.
create or replace function public.confirm_job_code(p_job uuid, p_kind text, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; c public.job_codes; me public.profiles; plat float8; plng float8; d float8;
begin
  select * into j from public.delivery_jobs where id = p_job;
  if j.id is null or j.partner_id is distinct from uid or j.status <> 'assigned' then raise exception 'This job is not assigned to you.'; end if;
  select * into c from public.job_codes where job_id = p_job and kind = p_kind for update;
  if c.job_id is null then raise exception 'This job has no handover code yet.'; end if;
  if c.locked_until is not null and c.locked_until > now() then return 'locked'; end if;
  plat := case when p_kind = 'pickup' then j.pickup_lat else j.drop_lat end;
  plng := case when p_kind = 'pickup' then j.pickup_lng else j.drop_lng end;
  if plat is not null then
    select * into me from public.profiles where id = uid;
    if me.latitude is null or me.live_at is null or me.live_at < now() - interval '10 minutes' then return 'no_location'; end if;
    d := public.km_between(plat, plng, me.latitude, me.longitude) * 1000;
    if d > 200 then return 'too_far'; end if;
  end if;
  if p_code is null or p_code !~ '^\d{4}$' or p_code <> c.code then
    update public.job_codes set attempts = attempts + 1, locked_until = case when attempts + 1 >= 5 then now() + interval '15 minutes' end where job_id = p_job and kind = p_kind;
    perform public.log_activity(uid, 'Wrong handover code', j.code || ' · ' || p_kind);
    return case when c.attempts + 1 >= 5 then 'locked' else 'wrong_code' end;
  end if;
  update public.job_codes set attempts = 0, locked_until = null where job_id = p_job and kind = p_kind;
  update public.delivery_jobs set
    pickup_ok = case when p_kind = 'pickup' then true else pickup_ok end,
    delivery_ok = case when p_kind = 'delivery' then true else delivery_ok end,
    history = history || jsonb_build_array(jsonb_build_object('label', case when p_kind = 'pickup' then 'Pickup code confirmed' else 'Delivery code confirmed' end, 'at', public.iso(now())))
  where id = p_job;
  return 'ok';
end $$;

create or replace function public.set_job_photo(p_job uuid, p_kind text, p_photo text) returns void
language plpgsql security definer set search_path = public as $$
declare j public.delivery_jobs;
begin
  select * into j from public.delivery_jobs where id = p_job;
  if j.id is null or j.partner_id is distinct from auth.uid() then raise exception 'This job is not assigned to you.'; end if;
  if char_length(coalesce(p_photo, '')) > 3000000 then raise exception 'That photo is too large.'; end if;
  if p_kind = 'pickup' then update public.delivery_jobs set pickup_photo = coalesce(p_photo, '') where id = p_job;
  elsif p_kind = 'drop' then update public.delivery_jobs set drop_photo = coalesce(p_photo, '') where id = p_job;
  else raise exception 'Unknown photo.'; end if;
end $$;

create or replace function public.advance_job(p_job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; stages text[] := array['Job assigned', 'Reached pickup', 'Picked up', 'In transit', 'Reached drop', 'Delivered']; nxt text; body text;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
  if j.id is null or j.partner_id is distinct from uid or j.status <> 'assigned' then raise exception 'This job is not active.'; end if;
  if j.paused is not null then raise exception 'Resume the job first.'; end if;
  if j.stage >= 5 then raise exception 'This job is already delivered.'; end if;
  nxt := stages[j.stage + 2];
  if nxt = 'Picked up' and (not j.pickup_ok or j.pickup_photo = '') then raise exception 'Confirm the pickup code and add a photo first.'; end if;
  if nxt = 'Delivered' and (not j.delivery_ok or j.drop_photo = '') then raise exception 'Confirm the delivery code and add a photo first.'; end if;
  update public.delivery_jobs set stage = stage + 1, history = history || jsonb_build_array(jsonb_build_object('label', nxt, 'at', public.iso(now()))),
    status = case when nxt = 'Delivered' then 'completed' else status end, completed_at = case when nxt = 'Delivered' then now() else completed_at end
  where id = p_job;
  if nxt = 'Picked up' then update public.invoices set status = 'dispatched' where id = j.invoice_id and status = 'approved'; end if;
  if nxt = 'Delivered' then
    update public.invoices set status = 'delivered', payment_status = case when payment_method = 'cod' then 'paid' else payment_status end where id = j.invoice_id;
  end if;
  perform public.log_activity(uid, 'Marked ' || lower(nxt), j.code);
  body := j.code || ': ' || nxt;
  perform public.notify_user(j.vendor_id, 'delivery', 'Delivery update', body, '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  perform public.notify_user(j.manager_id, 'delivery', 'Delivery update', body, jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', j.request_id)));
end $$;

create or replace function public.report_job_issue(p_job uuid, p_note text, p_resume boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
  if j.id is null or j.partner_id is distinct from uid then raise exception 'This job is not assigned to you.'; end if;
  if p_resume then
    update public.delivery_jobs set paused = null, paused_at = null, history = history || jsonb_build_array(jsonb_build_object('label', 'Resumed', 'at', public.iso(now()))) where id = p_job;
    return;
  end if;
  if char_length(trim(coalesce(p_note, ''))) < 2 then raise exception 'Say what happened.'; end if;
  update public.delivery_jobs set paused = left(trim(p_note), 500), paused_at = now(),
    history = history || jsonb_build_array(jsonb_build_object('label', 'Issue reported', 'at', public.iso(now()), 'note', left(trim(p_note), 500))) where id = p_job;
  perform public.log_activity(uid, 'Reported an issue', j.code || ' · ' || left(trim(p_note), 300));
  perform public.notify_user(j.vendor_id, 'delivery', 'Delivery paused', j.code || ': ' || left(trim(p_note), 300), '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  perform public.notify_user(j.manager_id, 'delivery', 'Delivery paused', j.code || ': ' || left(trim(p_note), 300), jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', j.request_id)));
end $$;

create or replace function public.rate_partner(p_job uuid, p_rating int, p_feedback text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs;
begin
  select * into j from public.delivery_jobs where id = p_job;
  if j.id is null or j.vendor_id <> uid or j.status <> 'completed' or j.partner_id is null then raise exception 'You can rate the partner after delivery.'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  update public.delivery_jobs set partner_rating = p_rating, partner_feedback = left(p_feedback, 500) where id = p_job;
  perform public.log_activity(uid, 'Rated a delivery partner', public.name_of(j.partner_id) || ' · ' || p_rating || '/5');
  perform public.notify_user(j.partner_id, 'delivery', 'New rating', public.name_of(uid) || ' rated you ' || p_rating || '/5 for ' || j.code, '{"to":"/delivery","search":{"section":"ratings"}}'::jsonb);
end $$;

create or replace function public.update_partner_status(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.has_role(uid, 'delivery') then return; end if;
  update public.profiles set
    latitude = case when p ? 'latitude' and p ? 'longitude' then (p->>'latitude')::float8 else latitude end,
    longitude = case when p ? 'latitude' and p ? 'longitude' then (p->>'longitude')::float8 else longitude end,
    live_at = case when p ? 'latitude' and p ? 'longitude' then now() else live_at end,
    online = case when p ? 'online' then (p->>'online')::boolean else online end,
    vehicle = case when p ? 'vehicle' then left(p->>'vehicle', 40) else vehicle end,
    display_name = case when coalesce(p->>'display_name', '') <> '' then left(p->>'display_name', 100) else display_name end,
    updated_at = now()
  where id = uid;
end $$;

-- Automatic partner verification: all required documents uploaded (rule-based check, no human admin).
create or replace function public.submit_partner_onboarding() returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v jsonb; docs jsonb; ok boolean;
begin
  if uid is null or not public.has_role(uid, 'delivery') then raise exception 'Only delivery partners finish onboarding.'; end if;
  select value into v from public.user_kv where user_id = uid and key = 'storeverse.delivery.' || uid;
  docs := coalesce(v->'docs', '{}'::jsonb);
  ok := coalesce(docs->>'gov.Front', '') <> '' and coalesce(docs->>'gov.Back', '') <> '' and coalesce(docs->>'dl.Front', '') <> '' and coalesce(docs->>'dl.Back', '') <> ''
     and coalesce(docs->>'rc.File', '') <> '' and coalesce(docs->>'ins.File', '') <> '';
  update public.profiles set partner_approved = ok, vehicle = coalesce(left(nullif(v->>'vehicle', ''), 40), vehicle), updated_at = now() where id = uid;
  perform public.log_activity(uid, case when ok then 'Documents verified automatically' else 'Documents need attention' end, 'Partner onboarding');
  return ok;
end $$;

-- ---------- messages ----------
create or replace function public.send_message(p_recipient uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mine public.app_role := public.role_of(auth.uid()); theirs public.app_role := public.role_of(p_recipient); link jsonb; b text := trim(coalesce(p_body, ''));
begin
  if uid is null or theirs is null or mine = 'auditor' or theirs = 'auditor' or p_recipient = uid or theirs = mine then raise exception 'Message could not be sent. Please try again.'; end if;
  if char_length(b) < 1 or char_length(b) > 2000 then raise exception 'Write a message first.'; end if;
  if (select count(*) from public.messages where sender_id = uid and created_at > now() - interval '1 minute') >= 20 then raise exception 'Too many messages. Try again in a minute.'; end if;
  insert into public.messages (sender_id, recipient_id, body) values (uid, p_recipient, b);
  link := case theirs when 'manager' then jsonb_build_object('to', '/manager/messages', 'search', jsonb_build_object('with', uid))
    when 'vendor' then jsonb_build_object('to', '/sourcing', 'search', jsonb_build_object('section', 'messages', 'with', uid))
    else jsonb_build_object('to', '/delivery', 'search', jsonb_build_object('section', 'messages', 'with', uid)) end;
  perform public.notify_user(p_recipient, 'message', 'Message from ' || public.name_of(uid), left(b, 120), link);
end $$;

create or replace function public.mark_thread_read(p_partner uuid) returns void
language sql security definer set search_path = public as
$$ update public.messages set read = true where sender_id = p_partner and recipient_id = auth.uid() and not read $$;

create or replace function public.mark_notifications_read(p_id uuid default null, p_all boolean default false, p_type text default null) returns void
language sql security definer set search_path = public as $$
  update public.notifications set read = true
  where user_id = auth.uid() and not read and ((p_all and (p_type is null or type = p_type)) or id = p_id)
$$;

-- ---------- profile ----------
create or replace function public.save_profile(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); u text := lower(trim(coalesce(p->>'username', '')));
begin
  if uid is null then raise exception 'Please sign in again.'; end if;
  if u <> '' then
    if u !~ '^[a-z0-9_]{3,30}$' then raise exception 'Use 3–30 letters, numbers or underscores for your username.'; end if;
    if exists (select 1 from public.profiles where username = u and id <> uid) then raise exception 'That username is already taken.'; end if;
  end if;
  update public.profiles set
    username = case when u <> '' then u else username end,
    display_name = case when p ? 'display_name' then left(trim(p->>'display_name'), 100) else display_name end,
    business_name = case when p ? 'business_name' then left(trim(coalesce(p->>'business_name', '')), 150) else business_name end,
    phone = case when p ? 'phone' then left(trim(coalesce(p->>'phone', '')), 30) else phone end,
    address = case when p ? 'address' then left(coalesce(p->>'address', ''), 500) else address end,
    business_details = case when p ? 'business_details' then left(coalesce(p->>'business_details', ''), 1000) else business_details end,
    gstin = case when p ? 'gstin' then left(upper(trim(coalesce(p->>'gstin', ''))), 30) else gstin end,
    photo = case when p ? 'photo' then coalesce(p->>'photo', '') else photo end,
    logo = case when p ? 'logo' then coalesce(p->>'logo', '') else logo end,
    banner = case when p ? 'banner' then coalesce(p->>'banner', '') else banner end,
    latitude = case when p ? 'latitude' then (p->>'latitude')::float8 else latitude end,
    longitude = case when p ? 'longitude' then (p->>'longitude')::float8 else longitude end,
    updated_at = now()
  where id = uid;
  perform public.log_activity(uid, 'Updated profile', 'Profile details saved');
end $$;

-- ---------- sealed quotes ----------
create or replace function public.commit_sealed_quote(p_request uuid, p_commitment text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests;
begin
  select * into req from public.requests where id = p_request;
  if uid is null or not public.has_role(uid, 'vendor') or req.sealed is null or (req.business_type is not null and req.business_type is distinct from public.my_business_type()) then
    raise exception 'Only vendors can send a sealed quote.';
  end if;
  if now() >= (req.sealed->>'deadline')::timestamptz then raise exception 'The deadline has passed. Sealed quotes are closed.'; end if;
  if p_commitment !~ '^[0-9a-f]{64}$' then raise exception 'Invalid commitment.'; end if;
  if exists (select 1 from public.sealed_quotes where request_id = p_request and vendor_id = uid) then raise exception 'You already committed a sealed quote.'; end if;
  insert into public.sealed_quotes (request_id, vendor_id, commitment) values (p_request, uid, p_commitment);
  perform public.log_activity(uid, 'Committed a sealed quote', 'commitment ' || left(p_commitment, 16));
end $$;

-- commitment = SHA-256(request_id | vendor_id | salt | price_range | amount_in_paise), recomputed here.
create or replace function public.reveal_sealed_quote(p_request uuid, p_price_range text, p_amount numeric, p_salt text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; q public.sealed_quotes; dl timestamptz; win int; ok boolean;
begin
  select * into req from public.requests where id = p_request;
  if req.sealed is null then raise exception 'Sealed quote not found.'; end if;
  dl := (req.sealed->>'deadline')::timestamptz; win := coalesce((req.sealed->>'reveal_window_min')::int, 30);
  if now() < dl then return 'not_open'; end if;
  if now() >= dl + make_interval(mins => win) then return 'missed'; end if;
  select * into q from public.sealed_quotes where request_id = p_request and vendor_id = uid for update;
  if q.id is null then return 'no_commit'; end if;
  if q.revealed is not null then return 'duplicate'; end if;
  ok := coalesce(p_salt, '') <> '' and public.sha256_hex(p_request::text || '|' || uid::text || '|' || p_salt || '|' || trim(coalesce(p_price_range, '')) || '|' || round(coalesce(p_amount, 0) * 100)::bigint::text) = q.commitment;
  update public.sealed_quotes set revealed = jsonb_build_object('price_range', left(trim(coalesce(p_price_range, '')), 80), 'amount', p_amount, 'at', public.iso(now()), 'verified', ok) where id = q.id;
  perform public.log_activity(uid, case when ok then 'Revealed a sealed quote' else 'Sealed quote reveal did not match' end, 'commitment ' || left(q.commitment, 16));
  return case when ok then 'verified' else 'mismatch' end;
end $$;

-- Lock down the internal helpers.
revoke execute on function public.require_aal2() from public, anon;
revoke execute on function public.invoice_total(public.invoices) from public, anon;

-- ---------- 0002_signin_audit_helpers.sql ----------
-- Server-only helpers used by the sign-in guard.
create or replace function public.user_id_for_email(p_email text) returns uuid
language sql stable security definer set search_path = public as
$$ select id from auth.users where lower(email) = lower(trim(p_email)) limit 1 $$;
revoke execute on function public.user_id_for_email(text) from public, anon, authenticated;
grant execute on function public.user_id_for_email(text) to service_role;

create or replace function public.audit_sign_in(p_who text, p_ok boolean, p_locked boolean) returns void
language sql security definer set search_path = public as $$
  select public.write_audit(p_who, case when p_ok then 'Signed in' when p_locked then 'Sign-in paused after failed attempts' else 'Failed sign-in' end, '')
$$;
revoke execute on function public.audit_sign_in(text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.audit_sign_in(text, boolean, boolean) to service_role;

-- Clients only call the workflow functions while signed in.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;
grant execute on function public.username_available(text) to anon;
grant execute on function public.iso(timestamptz) to anon;
grant execute on function public.sha256_hex(text) to anon;
grant execute on function public.km_between(float8, float8, float8, float8) to anon;
grant execute on function public.has_role(uuid, public.app_role) to anon;
grant execute on function public.my_business_type() to anon;
grant execute on function public.can_see_job(uuid) to anon;

-- ---------- 0003_ai_request_log.sql ----------
create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  feature text not null,
  provider text not null default '',
  ok boolean not null default false,
  at timestamptz not null default now()
);
create index on public.ai_requests (user_id, at desc);
grant all on public.ai_requests to service_role;
alter table public.ai_requests enable row level security;

-- ---------- 0004_partner_auto_verification.sql ----------
-- Automatic partner verification (no human admin): every required document uploaded, licence number
-- in the usual Indian format, and licence and insurance not expired. Returns the reasons that failed.
create or replace function public.check_partner_documents() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v jsonb; d jsonb; problems text[] := '{}'; ok boolean;
begin
  if uid is null or not public.has_role(uid, 'delivery') then raise exception 'Only delivery partners finish onboarding.'; end if;
  select value into v from public.user_kv where user_id = uid and key = 'storeverse.delivery.' || uid;
  d := coalesce(v->'docs', '{}'::jsonb);
  if coalesce(d->>'gov.Front', '') = '' or coalesce(d->>'gov.Back', '') = '' then problems := problems || 'Government ID (both sides) is missing'; end if;
  if coalesce(d->>'dl.Front', '') = '' or coalesce(d->>'dl.Back', '') = '' then problems := problems || 'Driving licence (both sides) is missing'; end if;
  if coalesce(d->>'rc.File', '') = '' then problems := problems || 'Vehicle RC book is missing'; end if;
  if coalesce(d->>'ins.File', '') = '' then problems := problems || 'Vehicle insurance is missing'; end if;
  if upper(regexp_replace(coalesce(d->>'dlNo', ''), '[ -]', '', 'g')) !~ '^[A-Z]{2}[0-9]{2}[0-9]{4}[0-9]{6,7}$' then problems := problems || 'Licence number does not look like a valid licence number'; end if;
  if coalesce(d->>'dlExpiry', '') !~ '^\d{4}-\d{2}-\d{2}$' or (d->>'dlExpiry')::date < current_date then problems := problems || 'Driving licence expiry date is missing or past'; end if;
  if coalesce(d->>'insExpiry', '') !~ '^\d{4}-\d{2}-\d{2}$' or (d->>'insExpiry')::date < current_date then problems := problems || 'Insurance expiry date is missing or past'; end if;
  ok := coalesce(array_length(problems, 1), 0) = 0;
  update public.profiles set partner_approved = ok, vehicle = coalesce(left(nullif(v->>'vehicle', ''), 40), vehicle), updated_at = now() where id = uid;
  perform public.log_activity(uid, case when ok then 'Documents verified automatically' else 'Documents need attention' end, left(coalesce(array_to_string(problems, '; '), ''), 400));
  return jsonb_build_object('approved', ok, 'problems', to_jsonb(problems));
end $$;
revoke execute on function public.check_partner_documents() from public, anon;
grant execute on function public.check_partner_documents() to authenticated;

create or replace function public.submit_partner_onboarding() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  return (public.check_partner_documents()->>'approved')::boolean;
end $$;

-- ---------- 0005_settle_due_disputes.sql ----------
-- Disputes are decided automatically after a 24-hour review window:
-- refund when the delivery code was never accepted, otherwise release to the vendor.
-- Called by either party when their data loads, so the decision is stored without a background job.
create or replace function public.settle_due_disputes() returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e record; delivered boolean; n int := 0;
begin
  if uid is null then return 0; end if;
  for e in
    select es.*, i.item, i.status as invoice_status from public.escrow es join public.invoices i on i.id = es.invoice_id
    where es.state = 'disputed' and (es.manager_id = uid or es.vendor_id = uid)
      and coalesce(es.disputed_at, es.updated_at) <= now() - interval '24 hours'
    for update of es
  loop
    delivered := e.invoice_status = 'delivered' or exists (select 1 from public.delivery_jobs j where j.invoice_id = e.invoice_id and j.delivery_ok);
    if delivered then
      update public.escrow set state = 'released', updated_at = now() where invoice_id = e.invoice_id;
      perform public.log_activity(e.manager_id, 'Dispute decided: payment released', '“' || e.item || '” · delivery code was accepted');
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was released to you: the delivery code was accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” was released: the delivery code was accepted.', '{"to":"/manager/invoices"}'::jsonb);
    else
      update public.escrow set state = 'refunded', updated_at = now() where invoice_id = e.invoice_id;
      perform public.log_activity(e.manager_id, 'Dispute decided: payment refunded', '“' || e.item || '” · delivery code was never accepted');
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” was refunded to you: the delivery code was never accepted.', '{"to":"/manager/invoices"}'::jsonb);
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was refunded to the manager: the delivery code was never accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.settle_due_disputes() from public, anon;
grant execute on function public.settle_due_disputes() to authenticated;

-- ---------- 0006_storeverse_import_marker.sql ----------
comment on schema public is 'Storeverse B2B procurement and escrow platform';

-- ---------- 0007_support_admin_role.sql ----------
-- Platform support staff ("Support admin"). Created by Storeverse like auditors; never self-registered.
-- ('admin' is part of the enum definition above)

-- ---------- 0008_teams_payments_ledger.sql ----------
-- ============================================================
-- Team accounts (tenant = the owning manager), money in integer paise,
-- Pine Labs / UPI escrow payments, and a stored append-only ledger.
-- ============================================================

-- ---------- money in paise ----------
create or replace function public.paise(rupees numeric) returns bigint
language sql immutable set search_path = public as
$$ select round(coalesce(rupees, 0) * 100)::bigint $$;

-- Each line is rounded to whole paise, GST is rounded once on the subtotal, delivery is added in paise.
create or replace function public.invoice_total_paise(i public.invoices) returns bigint
language sql immutable set search_path = public as $$
  select case when jsonb_array_length(i.lines) > 0 then
    s.sub + round(s.sub * coalesce(i.gst_percent, 0) / 100)::bigint + public.paise(i.delivery_charge)
  else round(i.quantity * public.paise(i.unit_price))::bigint + public.paise(i.delivery_charge) end
  from (select coalesce(sum(round((l->>'quantity')::numeric * public.paise((l->>'unit_price')::numeric))), 0)::bigint as sub
        from jsonb_array_elements(i.lines) l) s
$$;

create or replace function public.invoice_total(i public.invoices) returns numeric
language sql immutable set search_path = public as
$$ select public.invoice_total_paise(i)::numeric / 100 $$;

alter table public.escrow
  add column amount_paise bigint not null default 0,
  add column funding text not null default 'cod' check (funding in ('cod', 'online')),
  add column payment_id uuid,
  add column locked_at timestamptz;

-- ---------- stored ledger ----------
create table public.ledger_blocks (
  number bigint primary key,
  kind text not null check (kind in ('invoice_approved', 'escrow_locked', 'delivery_completed', 'escrow_released', 'escrow_disputed', 'escrow_refunded', 'price_commitment')),
  ref_id uuid not null,
  label text not null default '',
  parties uuid[] not null default '{}',
  commitment text,
  detail_hash text,
  at_iso text not null,
  tx_hash text not null,
  prev_hash text not null,
  hash text not null,
  created_at timestamptz not null default now()
);
create index on public.ledger_blocks (ref_id);
grant all on public.ledger_blocks to service_role;
alter table public.ledger_blocks enable row level security;
-- No client policies: blocks are read through server functions that hide labels from outsiders.

create or replace function public.ledger_append_only() returns trigger
language plpgsql set search_path = public as $$
begin raise exception 'The ledger is append-only'; end $$;
create trigger ledger_no_update before update or delete on public.ledger_blocks for each row execute function public.ledger_append_only();

-- block hash = SHA-256(block_number | prev_hash | tx_hash). Prices never enter the ledger.
create or replace function public.ledger_append(p_kind text, p_ref uuid, p_label text, p_parties uuid[], p_commitment text default null, p_detail_hash text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare last_n bigint; last_hash text; n bigint; prev text; at_text text := public.iso(clock_timestamp()); tx text; h text;
begin
  perform pg_advisory_xact_lock(hashtext('ledger_blocks_chain'));
  select number, hash into last_n, last_hash from public.ledger_blocks order by number desc limit 1;
  n := coalesce(last_n + 1, 4120388);
  prev := coalesce(last_hash, repeat('0', 64));
  tx := public.sha256_hex('tx|' || p_kind || '|' || p_ref::text || '|' || at_text || '|' || coalesce(p_commitment, '') || '|' || coalesce(p_detail_hash, ''));
  h := public.sha256_hex(n::text || '|' || prev || '|' || tx);
  insert into public.ledger_blocks (number, kind, ref_id, label, parties, commitment, detail_hash, at_iso, tx_hash, prev_hash, hash)
  values (n, p_kind, p_ref, left(coalesce(p_label, ''), 200), coalesce(p_parties, '{}'), p_commitment, p_detail_hash, at_text, tx, prev, h);
  return jsonb_build_object('number', n, 'tx_hash', tx, 'hash', h, 'prev_hash', prev, 'at', at_text);
end $$;

-- ---------- teams ----------
create table public.team_members (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  team_role text not null check (team_role in ('admin', 'buyer', 'viewer')),
  invited_by uuid,
  joined_at timestamptz not null default now(),
  check (member_id <> owner_id)
);
create index on public.team_members (owner_id);

create table public.team_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  email text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  team_role text not null check (team_role in ('admin', 'buyer', 'viewer')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid not null,
  accepted_by uuid,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create unique index team_invites_pending_email on public.team_invites (lower(email)) where status = 'pending';
create index on public.team_invites (owner_id);

create or replace function public.tenant_of(_uid uuid) returns uuid
language sql stable security definer set search_path = public as
$$ select coalesce((select owner_id from public.team_members where member_id = _uid), _uid) $$;

create or replace function public.team_role_of(_uid uuid) returns text
language sql stable security definer set search_path = public as
$$ select coalesce((select team_role from public.team_members where member_id = _uid), 'owner') $$;

-- owner/admin: everything. buyer: create requests, pick vendors, approve and pay invoices, confirm delivery, rate, raise disputes. viewer: read only.
create or replace function public.team_can(_uid uuid, _action text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.team_role_of(_uid)
    when 'owner' then true
    when 'admin' then true
    when 'buyer' then _action in ('request', 'select', 'approve', 'pay', 'deliver', 'rate', 'dispute')
    else false end
$$;

create or replace function public.require_team(_action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.team_can(auth.uid(), _action) then
    raise exception 'Your team role (%) does not allow this. Ask your team admin.', public.team_role_of(auth.uid());
  end if;
end $$;

grant select on public.team_members to authenticated;
grant all on public.team_members to service_role;
alter table public.team_members enable row level security;
create policy "Team reads its members" on public.team_members for select to authenticated using (owner_id = public.tenant_of(auth.uid()));

grant select on public.team_invites to authenticated;
grant all on public.team_invites to service_role;
alter table public.team_invites enable row level security;
create policy "Team admins read invites" on public.team_invites for select to authenticated
  using (owner_id = public.tenant_of(auth.uid()) and public.team_can(auth.uid(), 'team'));

create or replace function public.my_team() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tenant_id', public.tenant_of(auth.uid()), 'team_role', public.team_role_of(auth.uid()), 'owner_name', public.name_of(public.tenant_of(auth.uid())))
  where auth.uid() is not null
$$;

create or replace function public.team_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); t uuid; out jsonb;
begin
  if uid is null or not public.has_role(uid, 'manager') then raise exception 'Only manager accounts have a team.'; end if;
  t := public.tenant_of(uid);
  select jsonb_build_object(
    'tenant_id', t, 'my_role', public.team_role_of(uid),
    'owner', jsonb_build_object('id', t, 'name', public.name_of(t), 'email', (select email from auth.users where id = t)),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.member_id, 'name', public.name_of(m.member_id), 'email', u.email, 'role', m.team_role, 'joined_at', public.iso(m.joined_at)) order by m.joined_at)
                         from public.team_members m join auth.users u on u.id = m.member_id where m.owner_id = t), '[]'::jsonb),
    'invites', case when public.team_can(uid, 'team') then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.team_role, 'created_at', public.iso(i.created_at)) order by i.created_at desc)
                         from public.team_invites i where i.owner_id = t and i.status = 'pending'), '[]'::jsonb) else '[]'::jsonb end
  ) into out;
  return out;
end $$;

create or replace function public.invite_team_member(p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t uuid; e text := lower(trim(coalesce(p_email, ''))); existing public.team_invites; iid uuid;
begin
  if uid is null or not public.has_role(uid, 'manager') then raise exception 'Only manager accounts can invite colleagues.'; end if;
  perform public.require_team('team');
  t := public.tenant_of(uid);
  if p_role not in ('admin', 'buyer', 'viewer') then raise exception 'Choose Admin, Buyer or Viewer.'; end if;
  if e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(e) > 254 then raise exception 'Enter a valid email address.'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'This email already has a Storeverse account. Invite a different email.'; end if;
  if (select count(*) from public.team_members where owner_id = t) + (select count(*) from public.team_invites where owner_id = t and status = 'pending') >= 50 then
    raise exception 'A team can have up to 50 people.';
  end if;
  select * into existing from public.team_invites where lower(email) = e and status = 'pending' for update;
  if existing.id is not null and existing.owner_id <> t then raise exception 'This email already has a pending invite from another business.'; end if;
  if existing.id is not null then
    update public.team_invites set team_role = p_role, invited_by = uid, created_at = now() where id = existing.id;
    iid := existing.id;
  else
    insert into public.team_invites (owner_id, email, team_role, invited_by) values (t, e, p_role, uid) returning id into iid;
  end if;
  perform public.log_activity(uid, 'Invited a colleague', e || ' · ' || p_role);
  return iid;
end $$;

create or replace function public.revoke_team_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); inv public.team_invites;
begin
  perform public.require_team('team');
  select * into inv from public.team_invites where id = p_invite for update;
  if inv.id is null or inv.owner_id <> public.tenant_of(uid) or inv.status <> 'pending' then raise exception 'Invite not found.'; end if;
  update public.team_invites set status = 'revoked' where id = inv.id;
  perform public.log_activity(uid, 'Cancelled an invite', inv.email);
end $$;

create or replace function public.set_team_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m public.team_members;
begin
  perform public.require_team('team');
  if p_role not in ('admin', 'buyer', 'viewer') then raise exception 'Choose Admin, Buyer or Viewer.'; end if;
  select * into m from public.team_members where member_id = p_member for update;
  if m.member_id is null or m.owner_id <> public.tenant_of(uid) then raise exception 'Team member not found.'; end if;
  if m.member_id = uid then raise exception 'You cannot change your own role.'; end if;
  update public.team_members set team_role = p_role where member_id = p_member;
  perform public.log_activity(uid, 'Changed a team role', public.name_of(p_member) || ' · ' || p_role);
  perform public.notify_user(p_member, 'system', 'Your team role changed', 'You are now ' || initcap(p_role) || ' in ' || public.name_of(m.owner_id) || '.', '{"to":"/manager/team"}'::jsonb);
end $$;

create or replace function public.remove_team_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m public.team_members;
begin
  select * into m from public.team_members where member_id = p_member for update;
  if m.member_id is null or m.owner_id <> public.tenant_of(uid) then raise exception 'Team member not found.'; end if;
  if p_member <> uid then perform public.require_team('team'); end if;
  delete from public.team_members where member_id = p_member;
  perform public.log_activity(uid, case when p_member = uid then 'Left the team' else 'Removed a team member' end, public.name_of(p_member));
end $$;

create or replace function public.attach_pending_invite(_uid uuid, _email text) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.team_invites; o public.profiles;
begin
  select * into inv from public.team_invites where lower(email) = lower(coalesce(_email, '')) and status = 'pending' order by created_at desc limit 1 for update;
  if inv.id is null or exists (select 1 from public.team_members where member_id = _uid) or not public.has_role(_uid, 'manager') then return; end if;
  select * into o from public.profiles where id = inv.owner_id;
  insert into public.team_members (member_id, owner_id, team_role, invited_by) values (_uid, inv.owner_id, inv.team_role, inv.invited_by);
  update public.profiles set business_type = o.business_type, business_name = case when business_name = '' then o.business_name else business_name end, updated_at = now() where id = _uid;
  update public.team_invites set status = 'accepted', accepted_by = _uid, accepted_at = now() where id = inv.id;
  perform public.log_activity(inv.owner_id, 'Team member joined', public.name_of(_uid) || ' · ' || inv.team_role);
  perform public.notify_user(inv.owner_id, 'system', 'Team member joined', public.name_of(_uid) || ' joined your team as ' || initcap(inv.team_role) || '.', '{"to":"/manager/team"}'::jsonb);
end $$;

-- Invited emails always become manager accounts; they join the team once the email is confirmed.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r text := meta->>'role';
  base text := lower(regexp_replace(coalesce(nullif(meta->>'username', ''), split_part(new.email, '@', 1), 'user'), '[^a-z0-9_]', '', 'gi'));
  uname text;
begin
  if exists (select 1 from public.team_invites where lower(email) = lower(coalesce(new.email, '')) and status = 'pending') then r := 'manager'; end if;
  if r is null or r not in ('manager', 'vendor', 'delivery') then r := 'manager'; end if;
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  uname := base;
  while exists (select 1 from public.profiles where username = uname) loop
    uname := base || '_' || substr(md5(random()::text), 1, 4);
  end loop;
  insert into public.profiles (id, username, display_name, business_name, phone)
  values (new.id, uname, left(coalesce(nullif(meta->>'display_name', ''), uname), 100), left(coalesce(meta->>'business_name', ''), 150), left(coalesce(meta->>'phone', ''), 30));
  insert into public.user_roles (user_id, role) values (new.id, r::public.app_role);
  if new.email_confirmed_at is not null then
    begin perform public.attach_pending_invite(new.id, new.email);
    exception when others then raise warning 'Team invite could not be attached: %', sqlerrm; end;
  end if;
  return new;
end $$;

create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    begin perform public.attach_pending_invite(new.id, new.email);
    exception when others then raise warning 'Team invite could not be attached: %', sqlerrm; end;
  end if;
  return new;
end $$;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users for each row execute function public.handle_user_confirmed();

-- Notifications for a business reach the owner and every team member.
create or replace function public.notify_user(_uid uuid, _type text, _title text, _body text, _link jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link)
  select u, _type, left(_title, 200), left(_body, 500), _link
  from (select _uid as u union select member_id from public.team_members where owner_id = _uid) x
$$;

-- ---------- team-aware read rules ----------
drop policy "Manager reads own requests" on public.requests;
create policy "Manager team reads own requests" on public.requests for select to authenticated using (manager_id = public.tenant_of(auth.uid()));

drop policy "Manager reads responses to own requests" on public.vendor_responses;
create policy "Manager team reads responses to own requests" on public.vendor_responses for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id and r.manager_id = public.tenant_of(auth.uid())));

drop policy "Parties read invoice" on public.invoices;
create policy "Parties read invoice" on public.invoices for select to authenticated using (vendor_id = auth.uid() or manager_id = public.tenant_of(auth.uid()));

drop policy "Parties read escrow" on public.escrow;
create policy "Parties read escrow" on public.escrow for select to authenticated using (vendor_id = auth.uid() or manager_id = public.tenant_of(auth.uid()));

create or replace function public.can_see_job(_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.delivery_jobs j where j.id = _job and (j.vendor_id = auth.uid() or j.manager_id = public.tenant_of(auth.uid()) or j.partner_id = auth.uid()))
      or exists (select 1 from public.job_offers o where o.job_id = _job and o.partner_id = auth.uid())
$$;

drop policy "Manager reads delivery code" on public.job_codes;
create policy "Manager team reads delivery code" on public.job_codes for select to authenticated
  using (kind = 'delivery' and exists (select 1 from public.delivery_jobs j where j.id = job_id and j.manager_id = public.tenant_of(auth.uid())));

drop policy "Manager reads sealed quotes of own request" on public.sealed_quotes;
create policy "Manager team reads sealed quotes of own request" on public.sealed_quotes for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id and r.manager_id = public.tenant_of(auth.uid())));

-- ---------- payments ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  manager_id uuid not null,
  vendor_id uuid not null,
  created_by uuid not null,
  provider text not null check (provider in ('plural', 'upi_manual')),
  amount_paise bigint not null check (amount_paise > 0),
  merchant_txn_id text not null unique,
  gateway_txn_id text,
  gateway_token text,
  upi_reference text,
  status text not null default 'created' check (status in ('created', 'pending_verification', 'captured', 'failed', 'cancelled')),
  failure_reason text,
  gateway_signature text,
  refund_status text check (refund_status in ('pending', 'initiated', 'succeeded', 'failed', 'manual_sent')),
  refund_txn_id text,
  refund_reference text,
  refund_reason text,
  refunded_at timestamptz,
  payout_status text check (payout_status in ('due', 'paid')),
  payout_reference text,
  paid_out_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.payments (invoice_id);
create index on public.payments (manager_id, created_at desc);
create unique index payments_one_captured_per_invoice on public.payments (invoice_id) where status = 'captured';
create unique index payments_upi_reference_once on public.payments (lower(upi_reference)) where upi_reference is not null and status in ('pending_verification', 'captured');
grant select on public.payments to authenticated;
grant all on public.payments to service_role;
alter table public.payments enable row level security;
create policy "Parties and support read payments" on public.payments for select to authenticated
  using (manager_id = public.tenant_of(auth.uid()) or vendor_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create or replace function public.start_invoice_payment(p_invoice uuid, p_provider text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices; amt bigint; pid uuid; txn text;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if uid is null or i.id is null or not public.has_role(uid, 'manager') or i.manager_id <> public.tenant_of(uid) then raise exception 'Invoice not found.'; end if;
  perform public.require_team('pay');
  perform public.require_aal2();
  if p_provider not in ('plural', 'upi_manual') then raise exception 'Choose a payment method.'; end if;
  if i.status <> 'pending' then raise exception 'This invoice is no longer waiting for approval.'; end if;
  if exists (select 1 from public.invoices x where x.request_id = i.request_id and x.status in ('approved', 'dispatched', 'delivered')) then
    raise exception 'Another invoice is already approved for this request.';
  end if;
  if exists (select 1 from public.payments where invoice_id = i.id and status in ('pending_verification', 'captured')) then
    raise exception 'A payment for this invoice is already being processed.';
  end if;
  amt := public.invoice_total_paise(i);
  if amt <= 0 then raise exception 'This invoice has no amount to pay.'; end if;
  update public.payments set status = 'cancelled', updated_at = now() where invoice_id = i.id and status = 'created';
  txn := 'SV' || to_char(now() at time zone 'UTC', 'YYMMDDHH24MISS') || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.payments (invoice_id, manager_id, vendor_id, created_by, provider, amount_paise, merchant_txn_id)
  values (i.id, i.manager_id, i.vendor_id, uid, p_provider, amt, txn) returning id into pid;
  perform public.log_activity(uid, 'Started an escrow payment', i.item || ' · ' || case when p_provider = 'plural' then 'Pine Labs' else 'UPI transfer' end);
  return jsonb_build_object('payment_id', pid, 'merchant_txn_id', txn, 'amount_paise', amt, 'invoice_id', i.id, 'item', i.item);
end $$;

create or replace function public.submit_upi_reference(p_payment uuid, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.payments; ref text := upper(trim(coalesce(p_reference, ''))); a record;
begin
  select * into p from public.payments where id = p_payment for update;
  if uid is null or p.id is null or p.manager_id <> public.tenant_of(uid) or p.provider <> 'upi_manual' then raise exception 'Payment not found.'; end if;
  perform public.require_team('pay');
  if p.status <> 'created' then raise exception 'This payment was already submitted.'; end if;
  if ref !~ '^[A-Z0-9]{6,35}$' then raise exception 'Enter the UPI reference (UTR) from your banking app: 6 to 35 letters or numbers.'; end if;
  if exists (select 1 from public.payments where lower(upi_reference) = lower(ref) and status in ('pending_verification', 'captured')) then raise exception 'This reference was already used for another payment.'; end if;
  update public.payments set upi_reference = ref, status = 'pending_verification', updated_at = now() where id = p.id;
  perform public.log_activity(uid, 'Submitted a UPI payment reference', 'Waiting for escrow verification');
  for a in select user_id from public.user_roles where role = 'admin' loop
    perform public.notify_user(a.user_id, 'system', 'UPI payment to verify', public.name_of(p.manager_id) || ' submitted reference ' || ref || '.', '{"to":"/admin/support","search":{"tab":"payments"}}'::jsonb);
  end loop;
end $$;

-- Internal: mark a verified payment captured and lock the invoice amount in escrow. Idempotent.
create or replace function public._lock_escrow(p_payment uuid, p_gateway_txn text, p_signature text, p_amount bigint) returns text
language plpgsql security definer set search_path = public as $$
declare p public.payments; i public.invoices; amt bigint;
begin
  select * into p from public.payments where id = p_payment for update;
  if p.id is null then raise exception 'Payment not found.'; end if;
  if p.status = 'captured' then return 'already_locked'; end if;
  if p.status not in ('created', 'pending_verification') then raise exception 'This payment can no longer be confirmed.'; end if;
  select * into i from public.invoices where id = p.invoice_id for update;
  amt := public.invoice_total_paise(i);
  if (p_amount is not null and p_amount <> p.amount_paise) or amt <> p.amount_paise then
    update public.payments set status = 'failed', failure_reason = 'Paid amount does not match the invoice total', gateway_txn_id = coalesce(p_gateway_txn, gateway_txn_id), updated_at = now() where id = p.id;
    return 'amount_mismatch';
  end if;
  update public.payments set status = 'captured', gateway_txn_id = coalesce(p_gateway_txn, gateway_txn_id), gateway_signature = p_signature, updated_at = now() where id = p.id;
  if i.status <> 'pending' or exists (select 1 from public.invoices x where x.request_id = i.request_id and x.id <> i.id and x.status in ('approved', 'dispatched', 'delivered')) then
    update public.payments set refund_status = 'pending', refund_reason = 'The invoice was no longer open when the payment arrived' where id = p.id;
    perform public.notify_user(p.manager_id, 'invoice', 'Payment will be refunded', 'Your payment for “' || i.item || '” arrived after the invoice closed. It will be refunded.', '{"to":"/manager/invoices"}'::jsonb);
    return 'refund_queued';
  end if;
  update public.invoices set status = 'approved', payment_method = 'online', payment_status = 'paid', approved_at = now() where id = i.id;
  insert into public.escrow (invoice_id, manager_id, vendor_id, amount, amount_paise, state, funding, payment_id, locked_at)
  values (i.id, i.manager_id, i.vendor_id, amt::numeric / 100, amt, 'held', 'online', p.id, now())
  on conflict (invoice_id) do update set state = 'held', amount = excluded.amount, amount_paise = excluded.amount_paise, funding = 'online', payment_id = excluded.payment_id, locked_at = now(), updated_at = now();
  perform public.ledger_append('invoice_approved', i.id, i.item, array[i.manager_id, i.vendor_id]);
  perform public.ledger_append('escrow_locked', i.id, i.item, array[i.manager_id, i.vendor_id], null,
    public.sha256_hex(p.provider || '|' || p.merchant_txn_id || '|' || coalesce(p_gateway_txn, '') || '|' || coalesce(p_signature, '')));
  perform public.log_activity(p.created_by, 'Locked payment in escrow', i.item);
  perform public.notify_user(i.vendor_id, 'invoice', 'Payment locked in escrow', public.name_of(i.manager_id) || ' paid for “' || i.item || '”. The money is held in escrow — create the delivery job and dispatch.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  perform public.notify_user(i.manager_id, 'invoice', 'Payment locked in escrow', 'Your payment for “' || i.item || '” is held in escrow until the delivery code is accepted.', '{"to":"/manager/invoices"}'::jsonb);
  return 'locked';
end $$;

-- Called by the server after it verified the Pine Labs signature.
create or replace function public.lock_escrow_payment(p_invoice_id uuid, p_payment_id uuid, p_gateway_signature text, p_gateway_txn_id text default null, p_amount_paise bigint default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.payments where id = p_payment_id and invoice_id = p_invoice_id) then raise exception 'Payment not found for this invoice.'; end if;
  return public._lock_escrow(p_payment_id, p_gateway_txn_id, p_gateway_signature, p_amount_paise);
end $$;

create or replace function public.record_payment_failure(p_payment uuid, p_reason text, p_gateway_txn text default null) returns void
language sql security definer set search_path = public as $$
  update public.payments set status = 'failed', failure_reason = left(coalesce(p_reason, 'Payment failed'), 300), gateway_txn_id = coalesce(p_gateway_txn, gateway_txn_id), updated_at = now()
  where id = p_payment and status in ('created', 'pending_verification')
$$;

create or replace function public.set_payment_token(p_payment uuid, p_token text) returns void
language sql security definer set search_path = public as
$$ update public.payments set gateway_token = left(p_token, 500), updated_at = now() where id = p_payment and status = 'created' $$;

create or replace function public.record_refund(p_payment uuid, p_status text, p_txn text default null, p_reference text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('initiated', 'succeeded', 'failed', 'manual_sent') then raise exception 'Unknown refund status.'; end if;
  update public.payments set refund_status = p_status, refund_txn_id = coalesce(p_txn, refund_txn_id), refund_reference = coalesce(left(p_reference, 100), refund_reference),
    refunded_at = case when p_status in ('succeeded', 'manual_sent') then now() else refunded_at end, updated_at = now()
  where id = p_payment;
end $$;

create or replace function public.admin_verify_upi_payment(p_payment uuid, p_approve boolean, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.payments; r text;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can verify payments.'; end if;
  select * into p from public.payments where id = p_payment;
  if p.id is null or p.provider <> 'upi_manual' or p.status <> 'pending_verification' then raise exception 'This payment is not waiting for verification.'; end if;
  if p_approve then
    r := public._lock_escrow(p.id, p.upi_reference, public.sha256_hex('upi-verified|' || uid::text || '|' || p.upi_reference), null);
    perform public.log_activity(uid, 'Verified a UPI escrow payment', p.upi_reference || ' · ' || r);
  else
    if char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the payment could not be verified.'; end if;
    perform public.record_payment_failure(p.id, 'Not verified: ' || trim(p_note));
    perform public.notify_user(p.manager_id, 'invoice', 'UPI payment not verified', 'Reference ' || p.upi_reference || ' could not be matched: ' || left(trim(p_note), 200), '{"to":"/manager/invoices"}'::jsonb);
    perform public.log_activity(uid, 'Rejected a UPI payment reference', p.upi_reference);
    r := 'rejected';
  end if;
  return r;
end $$;

create or replace function public.admin_mark_refund_sent(p_payment uuid, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.payments;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can record refunds.'; end if;
  select * into p from public.payments where id = p_payment;
  if p.id is null or p.refund_status not in ('pending', 'failed') then raise exception 'This payment has no refund waiting.'; end if;
  if char_length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the bank reference of the refund.'; end if;
  perform public.record_refund(p.id, 'manual_sent', null, trim(p_reference));
  perform public.log_activity(uid, 'Recorded a refund', trim(p_reference));
  perform public.notify_user(p.manager_id, 'invoice', 'Refund sent', 'Your escrow refund was sent. Bank reference ' || left(trim(p_reference), 60) || '.', '{"to":"/manager/invoices"}'::jsonb);
end $$;

create or replace function public.admin_mark_payout(p_payment uuid, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.payments;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can record payouts.'; end if;
  select * into p from public.payments where id = p_payment;
  if p.id is null or p.payout_status is distinct from 'due' then raise exception 'No payout is due for this payment.'; end if;
  if char_length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the bank reference of the payout.'; end if;
  update public.payments set payout_status = 'paid', payout_reference = left(trim(p_reference), 100), paid_out_at = now(), updated_at = now() where id = p.id;
  perform public.log_activity(uid, 'Recorded a vendor payout', trim(p_reference));
  perform public.notify_user(p.vendor_id, 'invoice', 'Payout sent', 'Your escrow payout was sent. Bank reference ' || left(trim(p_reference), 60) || '.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

-- ---------- workflow functions, now team-aware and writing ledger blocks ----------
create or replace function public.broadcast_request(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t uuid; rid uuid; bt text; v record; tt text := trim(coalesce(p->>'title', ''));
begin
  if uid is null or not public.has_role(uid, 'manager') then raise exception 'Request could not be sent. Check your details and manager access.'; end if;
  perform public.require_team('request');
  t := public.tenant_of(uid);
  if char_length(tt) < 1 or char_length(tt) > 200 then raise exception 'Add a title for the request.'; end if;
  if jsonb_typeof(coalesce(p->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) > 100 then raise exception 'Too many items.'; end if;
  bt := coalesce(nullif(p->>'business_type', ''), (select business_type from public.profiles where id = t), public.my_business_type());
  insert into public.requests (manager_id, title, contact_name, company_name, phone, country, language, category, quantity, notes, delivery_address,
    latitude, longitude, items, business_type, required_by, urgency, sealed)
  values (t, tt, left(coalesce(p->>'contact_name', ''), 100), left(coalesce(p->>'company_name', ''), 150), left(coalesce(p->>'phone', ''), 30),
    left(coalesce(p->>'country', ''), 100), left(coalesce(p->>'language', ''), 100), left(coalesce(p->>'category', ''), 100),
    greatest(1, coalesce((p->>'quantity')::numeric, 1)), left(coalesce(p->>'notes', ''), 4000), left(coalesce(p->>'delivery_address', ''), 1000),
    (p->>'latitude')::float8, (p->>'longitude')::float8, coalesce(p->'items', '[]'::jsonb), bt, nullif(p->>'required_by', ''),
    case when p->>'urgency' = 'urgent' then 'urgent' else 'normal' end,
    case when jsonb_typeof(p->'sealed') = 'object' then p->'sealed' else null end)
  returning id into rid;
  perform public.log_activity(uid, 'Sent a request', tt);
  for v in select ur.user_id from public.user_roles ur join public.profiles pr on pr.id = ur.user_id
           where ur.role = 'vendor' and (bt is null or pr.business_type is null or pr.business_type = bt) loop
    perform public.notify_user(v.user_id, 'request', 'New request', coalesce(nullif(p->>'company_name', ''), public.name_of(t)) || ': ' || tt, '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  end loop;
  return rid;
end $$;

create or replace function public.request_recipient_count(p_request uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.user_roles ur join public.profiles pr on pr.id = ur.user_id, public.requests r
  where r.id = p_request and r.manager_id = public.tenant_of(auth.uid()) and ur.role = 'vendor' and (r.business_type is null or pr.business_type is null or pr.business_type = r.business_type)
$$;

create or replace function public.select_vendor(p_request uuid, p_vendor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; v record;
begin
  select * into req from public.requests where id = p_request for update;
  if uid is null or req.id is null or req.manager_id <> public.tenant_of(uid)
     or not exists (select 1 from public.vendor_responses where request_id = p_request and vendor_id = p_vendor and status = 'accepted') then
    raise exception 'Vendor could not be selected.';
  end if;
  perform public.require_team('select');
  if req.status = 'vendor_selected' then raise exception 'A vendor is already selected for this request.'; end if;
  update public.requests set status = 'vendor_selected', selected_vendor_id = p_vendor where id = p_request;
  perform public.log_activity(uid, 'Selected a vendor', public.name_of(p_vendor) || ' for ' || req.title);
  perform public.notify_user(p_vendor, 'accepted', 'You''ve been selected', coalesce(nullif(req.company_name, ''), public.name_of(req.manager_id)) || ' chose you for “' || req.title || '”. Send your invoice.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  for v in select vendor_id from public.vendor_responses where request_id = p_request and status = 'accepted' and vendor_id <> p_vendor loop
    perform public.notify_user(v.vendor_id, 'request', 'Request closed', 'The manager chose another vendor for “' || req.title || '”.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  end loop;
end $$;

create or replace function public.issue_invoice(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); req public.requests; qty numeric; sub numeric; iid uuid; n int; c text;
begin
  select * into req from public.requests where id = (p->>'p_request_id')::uuid;
  if uid is null or not public.has_role(uid, 'vendor') or req.id is null or req.selected_vendor_id is distinct from uid
     or exists (select 1 from public.invoices where request_id = req.id and vendor_id = uid and status <> 'rejected') then
    raise exception 'Invoice could not be sent. Only the selected vendor can invoice, once.';
  end if;
  n := jsonb_array_length(coalesce(p->'lines', '[]'::jsonb));
  if n < 1 or n > 100 then raise exception 'Add at least one line.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'lines') l where coalesce((l->>'quantity')::numeric, 0) <= 0 or coalesce((l->>'unit_price')::numeric, -1) < 0 or coalesce(l->>'name', '') = '') then
    raise exception 'Check each line has a name, a quantity and a price.';
  end if;
  select coalesce(sum((l->>'quantity')::numeric), 0), coalesce(sum((l->>'quantity')::numeric * (l->>'unit_price')::numeric), 0) into qty, sub from jsonb_array_elements(p->'lines') l;
  c := case when p->>'price_commitment' ~ '^[0-9a-f]{64}$' then p->>'price_commitment' end;
  insert into public.invoices (request_id, vendor_id, manager_id, item, quantity, unit_price, delivery_charge, lines, gst_percent, note, delivery_estimate, price_commitment, price_salt)
  values (req.id, uid, req.manager_id, req.title, qty, case when qty > 0 then sub / qty else 0 end, greatest(0, coalesce((p->>'delivery_charge')::numeric, 0)),
    p->'lines', least(100, greatest(0, coalesce((p->>'gst_percent')::numeric, 0))), left(coalesce(p->>'note', ''), 1000), left(coalesce(p->>'delivery_estimate', ''), 80),
    c, case when p->>'price_salt' ~ '^[0-9a-f]{32}$' then p->>'price_salt' end)
  returning id into iid;
  if c is not null then perform public.ledger_append('price_commitment', iid, 'Price commitment', array[req.manager_id, uid], c); end if;
  perform public.log_activity(uid, 'Sent an invoice', req.title);
  perform public.notify_user(req.manager_id, 'invoice', 'New invoice', public.name_of(uid) || ' sent an invoice for “' || req.title || '”',
    jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', req.id)));
  return iid;
end $$;

create or replace function public.decide_invoice(p_invoice uuid, p_action text, p_payment_method text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices; is_mgr boolean; is_vnd boolean; amt bigint;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice action is not available. Refresh and try again.'; end if;
  is_mgr := i.manager_id = public.tenant_of(uid) and public.has_role(uid, 'manager');
  is_vnd := uid = i.vendor_id and public.has_role(uid, 'vendor');
  if is_mgr and i.status = 'pending' and p_action = 'approve' then
    perform public.require_team('approve');
    perform public.require_aal2();
    if coalesce(p_payment_method, 'cod') <> 'cod' then raise exception 'Online payments lock the money in escrow through checkout. Use Lock in escrow.'; end if;
    if exists (select 1 from public.invoices x where x.request_id = i.request_id and x.status in ('approved', 'dispatched', 'delivered')) then
      raise exception 'Another invoice is already approved for this request.';
    end if;
    if exists (select 1 from public.payments where invoice_id = i.id and status in ('pending_verification', 'captured')) then
      raise exception 'An online payment for this invoice is already being processed.';
    end if;
    amt := public.invoice_total_paise(i);
    update public.invoices set status = 'approved', payment_method = 'cod', approved_at = now() where id = i.id;
    update public.payments set status = 'cancelled', updated_at = now() where invoice_id = i.id and status = 'created';
    insert into public.escrow (invoice_id, manager_id, vendor_id, amount, amount_paise, state, funding) values (i.id, i.manager_id, i.vendor_id, amt::numeric / 100, amt, 'held', 'cod')
      on conflict (invoice_id) do update set state = 'held', amount = excluded.amount, amount_paise = excluded.amount_paise, funding = 'cod', updated_at = now();
    perform public.ledger_append('invoice_approved', i.id, i.item, array[i.manager_id, i.vendor_id]);
    perform public.log_activity(uid, 'Approved an invoice', i.item);
    perform public.notify_user(i.vendor_id, 'invoice', 'Invoice approved', public.name_of(i.manager_id) || ' approved your invoice for “' || i.item || '” (cash on delivery). Create a delivery job.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  elsif is_mgr and i.status = 'pending' and p_action = 'reject' then
    perform public.require_team('approve');
    update public.invoices set status = 'rejected' where id = i.id;
    update public.payments set status = 'cancelled', updated_at = now() where invoice_id = i.id and status = 'created';
    perform public.log_activity(uid, 'Rejected an invoice', i.item);
    perform public.notify_user(i.vendor_id, 'invoice', 'Invoice rejected', public.name_of(i.manager_id) || ' rejected your invoice for “' || i.item || '”. You can send a new one.', '{"to":"/sourcing","search":{"section":"requests"}}'::jsonb);
  elsif is_vnd and i.status = 'approved' and p_action = 'dispatch' and (i.payment_method = 'cod' or i.payment_status = 'paid') then
    update public.invoices set status = 'dispatched' where id = i.id;
    perform public.log_activity(uid, 'Dispatched an order', i.item);
  elsif is_mgr and i.status = 'dispatched' and p_action = 'deliver' then
    perform public.require_team('deliver');
    update public.invoices set status = 'delivered', payment_status = case when payment_method = 'cod' then 'paid' else payment_status end where id = i.id;
    perform public.log_activity(uid, 'Confirmed delivery', i.item);
  else
    raise exception 'Invoice action is not available. Refresh and try again.';
  end if;
end $$;

create or replace function public.rate_vendor(p_invoice uuid, p_rating int) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  if i.id is null or i.manager_id <> public.tenant_of(uid) or i.status <> 'delivered' then raise exception 'You can rate a vendor after delivery.'; end if;
  perform public.require_team('rate');
  if p_rating < 1 or p_rating > 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  update public.invoices set rating = p_rating where id = i.id;
  perform public.log_activity(uid, 'Rated a vendor', public.name_of(i.vendor_id) || ' · ' || p_rating || '/5');
  perform public.notify_user(i.vendor_id, 'invoice', 'New review', public.name_of(i.manager_id) || ' rated you ' || p_rating || '/5 for “' || i.item || '”', '{"to":"/sourcing","search":{"section":"reviews"}}'::jsonb);
end $$;

create or replace function public.release_escrow(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; i public.invoices; delivered boolean;
begin
  select * into e from public.escrow where invoice_id = p_invoice for update;
  select * into i from public.invoices where id = p_invoice;
  if e.invoice_id is null or e.manager_id <> public.tenant_of(uid) then raise exception 'Invoice not found.'; end if;
  perform public.require_team('release');
  perform public.require_aal2();
  delivered := i.status = 'delivered' or exists (select 1 from public.delivery_jobs j where j.invoice_id = p_invoice and j.delivery_ok);
  if e.state <> 'held' or not delivered then raise exception 'Release unlocks after the delivery code is accepted.'; end if;
  update public.escrow set state = 'released', updated_at = now() where invoice_id = p_invoice;
  if e.payment_id is not null then update public.payments set payout_status = 'due', updated_at = now() where id = e.payment_id and payout_status is null; end if;
  perform public.ledger_append('escrow_released', i.id, i.item, array[e.manager_id, e.vendor_id]);
  perform public.log_activity(uid, 'Released held payment', i.item);
  perform public.notify_user(e.vendor_id, 'invoice', 'Payment released', public.name_of(e.manager_id) || ' released the held payment for “' || i.item || '”.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

create or replace function public.dispute_escrow(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; i public.invoices;
begin
  select * into e from public.escrow where invoice_id = p_invoice for update;
  select * into i from public.invoices where id = p_invoice;
  if e.invoice_id is null or e.manager_id <> public.tenant_of(uid) then raise exception 'Invoice not found.'; end if;
  perform public.require_team('dispute');
  if e.state <> 'held' then raise exception 'A dispute can only be raised while the payment is held.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say what went wrong.'; end if;
  update public.escrow set state = 'disputed', reason = left(trim(p_reason), 300), disputed_at = now(), updated_at = now() where invoice_id = p_invoice;
  perform public.ledger_append('escrow_disputed', i.id, i.item, array[e.manager_id, e.vendor_id]);
  perform public.log_activity(uid, 'Raised a payment dispute', left(trim(p_reason), 160));
  perform public.notify_user(e.vendor_id, 'invoice', 'Payment disputed', public.name_of(e.manager_id) || ' raised a dispute for “' || i.item || '”. An automated review has started.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
end $$;

create or replace function public.settle_due_disputes() returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e record; delivered boolean; n int := 0;
begin
  if uid is null then return 0; end if;
  for e in
    select es.*, i.item, i.status as invoice_status from public.escrow es join public.invoices i on i.id = es.invoice_id
    where es.state = 'disputed' and (es.manager_id = public.tenant_of(uid) or es.vendor_id = uid)
      and coalesce(es.disputed_at, es.updated_at) <= now() - interval '24 hours'
    for update of es
  loop
    delivered := e.invoice_status = 'delivered' or exists (select 1 from public.delivery_jobs j where j.invoice_id = e.invoice_id and j.delivery_ok);
    if delivered then
      update public.escrow set state = 'released', updated_at = now() where invoice_id = e.invoice_id;
      if e.payment_id is not null then update public.payments set payout_status = 'due', updated_at = now() where id = e.payment_id and payout_status is null; end if;
      perform public.ledger_append('escrow_released', e.invoice_id, e.item, array[e.manager_id, e.vendor_id]);
      perform public.log_activity(e.manager_id, 'Dispute decided: payment released', '“' || e.item || '” · delivery code was accepted');
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was released to you: the delivery code was accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” was released: the delivery code was accepted.', '{"to":"/manager/invoices"}'::jsonb);
    else
      update public.escrow set state = 'refunded', updated_at = now() where invoice_id = e.invoice_id;
      if e.payment_id is not null then update public.payments set refund_status = 'pending', refund_reason = 'Dispute decided for the buyer', updated_at = now() where id = e.payment_id and refund_status is null; end if;
      perform public.ledger_append('escrow_refunded', e.invoice_id, e.item, array[e.manager_id, e.vendor_id]);
      perform public.log_activity(e.manager_id, 'Dispute decided: payment refunded', '“' || e.item || '” · delivery code was never accepted');
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” is being refunded to you: the delivery code was never accepted.', '{"to":"/manager/invoices"}'::jsonb);
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was refunded to the manager: the delivery code was never accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Photos are private storage paths ("<job id>/<file>"), never inline images.
create or replace function public.set_job_photo(p_job uuid, p_kind text, p_photo text) returns void
language plpgsql security definer set search_path = public as $$
declare j public.delivery_jobs; path text := coalesce(p_photo, '');
begin
  select * into j from public.delivery_jobs where id = p_job;
  if j.id is null or j.partner_id is distinct from auth.uid() then raise exception 'This job is not assigned to you.'; end if;
  if path <> '' and (char_length(path) > 200 or path !~ ('^' || p_job::text || '/[A-Za-z0-9._-]{1,120}$')) then raise exception 'Upload the photo first.'; end if;
  if p_kind = 'pickup' then update public.delivery_jobs set pickup_photo = path where id = p_job;
  elsif p_kind = 'drop' then update public.delivery_jobs set drop_photo = path where id = p_job;
  else raise exception 'Unknown photo.'; end if;
end $$;

create or replace function public.advance_job(p_job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; stages text[] := array['Job assigned', 'Reached pickup', 'Picked up', 'In transit', 'Reached drop', 'Delivered']; nxt text; body text;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
  if j.id is null or j.partner_id is distinct from uid or j.status <> 'assigned' then raise exception 'This job is not active.'; end if;
  if j.paused is not null then raise exception 'Resume the job first.'; end if;
  if j.stage >= 5 then raise exception 'This job is already delivered.'; end if;
  nxt := stages[j.stage + 2];
  if nxt = 'Picked up' and (not j.pickup_ok or j.pickup_photo = '') then raise exception 'Confirm the pickup code and add a photo first.'; end if;
  if nxt = 'Delivered' and (not j.delivery_ok or j.drop_photo = '') then raise exception 'Confirm the delivery code and add a photo first.'; end if;
  update public.delivery_jobs set stage = stage + 1, history = history || jsonb_build_array(jsonb_build_object('label', nxt, 'at', public.iso(now()))),
    status = case when nxt = 'Delivered' then 'completed' else status end, completed_at = case when nxt = 'Delivered' then now() else completed_at end
  where id = p_job;
  if nxt = 'Picked up' then update public.invoices set status = 'dispatched' where id = j.invoice_id and status = 'approved'; end if;
  if nxt = 'Delivered' then
    update public.invoices set status = 'delivered', payment_status = case when payment_method = 'cod' then 'paid' else payment_status end where id = j.invoice_id;
    perform public.ledger_append('delivery_completed', j.id, j.code, array[j.manager_id, j.vendor_id, uid]);
  end if;
  perform public.log_activity(uid, 'Marked ' || lower(nxt), j.code);
  body := j.code || ': ' || nxt;
  perform public.notify_user(j.vendor_id, 'delivery', 'Delivery update', body, '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
  perform public.notify_user(j.manager_id, 'delivery', 'Delivery update', body, jsonb_build_object('to', '/manager/requests', 'search', jsonb_build_object('id', j.request_id)));
end $$;

-- ---------- privileges ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;
grant execute on function public.username_available(text) to anon;
grant execute on function public.iso(timestamptz) to anon;
grant execute on function public.sha256_hex(text) to anon;
grant execute on function public.km_between(float8, float8, float8, float8) to anon;
grant execute on function public.has_role(uuid, public.app_role) to anon;
grant execute on function public.my_business_type() to anon;
grant execute on function public.can_see_job(uuid) to anon;

-- Internal and server-only functions.
revoke execute on function public.ledger_append(text, uuid, text, uuid[], text, text) from public, authenticated;
revoke execute on function public.attach_pending_invite(uuid, text) from public, authenticated;
revoke execute on function public._lock_escrow(uuid, text, text, bigint) from public, authenticated;
revoke execute on function public.lock_escrow_payment(uuid, uuid, text, text, bigint) from public, authenticated;
revoke execute on function public.record_payment_failure(uuid, text, text) from public, authenticated;
revoke execute on function public.set_payment_token(uuid, text) from public, authenticated;
revoke execute on function public.record_refund(uuid, text, text, text) from public, authenticated;
grant execute on function public.lock_escrow_payment(uuid, uuid, text, text, bigint) to service_role;
grant execute on function public.record_payment_failure(uuid, text, text) to service_role;
grant execute on function public.set_payment_token(uuid, text) to service_role;
grant execute on function public.record_refund(uuid, text, text, text) to service_role;

alter publication supabase_realtime add table public.payments, public.team_members;

-- ---------- 0009_private_files_and_support_inbox.sql ----------
-- ============================================================
-- Private file storage rules, vendor documents, dispute evidence,
-- and the internal support inbox.
-- ============================================================

-- ---------- access helpers for storage paths ----------
create or replace function public.storage_job_access(p_job text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when coalesce(p_job, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
    when p_write then exists (select 1 from public.delivery_jobs j where j.id = p_job::uuid and j.partner_id = auth.uid() and j.status = 'assigned')
    else exists (select 1 from public.delivery_jobs j where j.id = p_job::uuid and (j.partner_id = auth.uid() or j.vendor_id = auth.uid() or j.manager_id = public.tenant_of(auth.uid())))
      or public.has_role(auth.uid(), 'auditor') end
$$;

create or replace function public.storage_invoice_party(p_invoice text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_invoice, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (select 1 from public.invoices i where i.id = p_invoice::uuid and (i.vendor_id = auth.uid() or i.manager_id = public.tenant_of(auth.uid())))
$$;

-- documents/<owner id>/<file>: only the owner uploads and views; auditors read.
create policy "Owner uploads own documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Owner reads own documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'auditor')));
create policy "Owner deletes own documents" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- pod-photos/<job id>/<file>: the assigned partner uploads; partner, vendor, buyer team and auditors view.
create policy "Assigned partner uploads delivery photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'pod-photos' and public.storage_job_access((storage.foldername(name))[1], true));
create policy "Job parties read delivery photos" on storage.objects for select to authenticated
  using (bucket_id = 'pod-photos' and public.storage_job_access((storage.foldername(name))[1], false));

-- disputes/<invoice id>/<file>: buyer team and vendor of the invoice upload; they, auditors and support view.
create policy "Invoice parties upload dispute evidence" on storage.objects for insert to authenticated
  with check (bucket_id = 'disputes' and public.storage_invoice_party((storage.foldername(name))[1]));
create policy "Dispute parties read evidence" on storage.objects for select to authenticated
  using (bucket_id = 'disputes' and (public.storage_invoice_party((storage.foldername(name))[1]) or public.has_role(auth.uid(), 'auditor') or public.has_role(auth.uid(), 'admin')));

-- ---------- vendor trade documents ----------
create table public.vendor_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  kind text not null check (kind in ('trade_license', 'tax_certificate', 'other')),
  path text not null unique check (char_length(path) <= 300),
  file_name text not null default '' check (char_length(file_name) <= 200),
  size_bytes int check (size_bytes between 0 and 10485760),
  mime text not null default '' check (char_length(mime) <= 100),
  uploaded_at timestamptz not null default now()
);
create index on public.vendor_documents (owner_id);
grant select, insert, delete on public.vendor_documents to authenticated;
grant all on public.vendor_documents to service_role;
alter table public.vendor_documents enable row level security;
create policy "Vendor reads own documents" on public.vendor_documents for select to authenticated using (owner_id = auth.uid() or public.has_role(auth.uid(), 'auditor'));
create policy "Vendor adds own documents" on public.vendor_documents for insert to authenticated
  with check (owner_id = auth.uid() and public.has_role(auth.uid(), 'vendor') and path like auth.uid()::text || '/%');
create policy "Vendor removes own documents" on public.vendor_documents for delete to authenticated using (owner_id = auth.uid());

-- ---------- dispute evidence ----------
create table public.dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  uploaded_by uuid not null,
  path text not null unique,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index on public.dispute_evidence (invoice_id);
grant select on public.dispute_evidence to authenticated;
grant all on public.dispute_evidence to service_role;
alter table public.dispute_evidence enable row level security;
create policy "Dispute parties read evidence rows" on public.dispute_evidence for select to authenticated
  using (public.storage_invoice_party(invoice_id::text) or public.has_role(auth.uid(), 'auditor') or public.has_role(auth.uid(), 'admin'));

create or replace function public.add_dispute_evidence(p_invoice uuid, p_path text, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; eid uuid;
begin
  if uid is null or not public.storage_invoice_party(p_invoice::text) then raise exception 'Invoice not found.'; end if;
  select * into e from public.escrow where invoice_id = p_invoice;
  if e.invoice_id is null or e.state not in ('held', 'disputed') then raise exception 'Evidence can be added while the payment is held or disputed.'; end if;
  if coalesce(p_path, '') !~ ('^' || p_invoice::text || '/[A-Za-z0-9._-]{1,120}$') then raise exception 'Upload the file first.'; end if;
  if (select count(*) from public.dispute_evidence where invoice_id = p_invoice) >= 10 then raise exception 'Up to 10 files per dispute.'; end if;
  insert into public.dispute_evidence (invoice_id, uploaded_by, path, note) values (p_invoice, uid, p_path, left(trim(coalesce(p_note, '')), 500)) returning id into eid;
  perform public.log_activity(uid, 'Added dispute evidence', left(trim(coalesce(p_note, '')), 160));
  return eid;
end $$;

-- ---------- support inbox ----------
alter table public.support_tickets
  add column status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  add column updated_at timestamptz not null default now();
create policy "Support reads all tickets" on public.support_tickets for select to authenticated using (public.has_role(auth.uid(), 'admin'));

create table public.support_ticket_notes (
  ticket_id uuid primary key references public.support_tickets(id) on delete cascade,
  internal_note text not null default '' check (char_length(internal_note) <= 4000),
  assigned_to uuid,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant select on public.support_ticket_notes to authenticated;
grant all on public.support_ticket_notes to service_role;
alter table public.support_ticket_notes enable row level security;
create policy "Support reads internal notes" on public.support_ticket_notes for select to authenticated using (public.has_role(auth.uid(), 'admin'));

create table public.support_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid not null,
  from_staff boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.support_replies (ticket_id, created_at);
grant select on public.support_replies to authenticated;
grant all on public.support_replies to service_role;
alter table public.support_replies enable row level security;
create policy "Ticket owner and support read replies" on public.support_replies for select to authenticated
  using (public.has_role(auth.uid(), 'admin') or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));

create or replace function public.reply_support_ticket(p_ticket uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets; staff boolean; b text := trim(coalesce(p_body, '')); rid uuid; a record;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  staff := public.has_role(uid, 'admin');
  if uid is null or t.id is null or (not staff and t.user_id <> uid) then raise exception 'Ticket not found.'; end if;
  if char_length(b) < 1 or char_length(b) > 4000 then raise exception 'Write a reply first.'; end if;
  insert into public.support_replies (ticket_id, author_id, from_staff, body) values (t.id, uid, staff, b) returning id into rid;
  if staff then
    update public.support_tickets set status = case when status = 'open' then 'in_progress' else status end, updated_at = now() where id = t.id;
    insert into public.support_ticket_notes (ticket_id, assigned_to, updated_by) values (t.id, uid, uid)
      on conflict (ticket_id) do update set assigned_to = coalesce(public.support_ticket_notes.assigned_to, uid), updated_at = now();
    perform public.notify_user(t.user_id, 'system', 'Support replied', left(t.subject, 80) || ': ' || left(b, 120), '{"to":"/manager/help"}'::jsonb);
  else
    update public.support_tickets set status = 'open', updated_at = now() where id = t.id;
    for a in select user_id from public.user_roles where role = 'admin' loop
      perform public.notify_user(a.user_id, 'system', 'Customer replied', left(t.subject, 80) || ': ' || left(b, 120), jsonb_build_object('to', '/admin/support', 'search', jsonb_build_object('ticket', t.id)));
    end loop;
  end if;
  perform public.log_activity(uid, case when staff then 'Replied to a support ticket' else 'Replied on my support ticket' end, left(t.subject, 120));
  return rid;
end $$;

create or replace function public.update_support_ticket(p_ticket uuid, p_status text default null, p_note text default null, p_assign_to_me boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can update tickets.'; end if;
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then raise exception 'Ticket not found.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved') then raise exception 'Unknown status.'; end if;
  if p_status is not null and p_status <> t.status then
    update public.support_tickets set status = p_status, updated_at = now() where id = t.id;
    if p_status = 'resolved' then
      perform public.notify_user(t.user_id, 'system', 'Support ticket resolved', left(t.subject, 120), '{"to":"/manager/help"}'::jsonb);
    end if;
  end if;
  insert into public.support_ticket_notes (ticket_id, internal_note, assigned_to, updated_by)
  values (t.id, left(coalesce(p_note, ''), 4000), case when p_assign_to_me then uid end, uid)
  on conflict (ticket_id) do update set
    internal_note = case when p_note is null then public.support_ticket_notes.internal_note else left(p_note, 4000) end,
    assigned_to = case when p_assign_to_me then uid else public.support_ticket_notes.assigned_to end,
    updated_by = uid, updated_at = now();
  perform public.log_activity(uid, 'Updated a support ticket', left(t.subject, 80) || coalesce(' · ' || p_status, ''));
end $$;

create or replace function public.support_inbox() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can open the inbox.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'subject', t.subject, 'body', t.body, 'status', t.status, 'created_at', public.iso(t.created_at), 'updated_at', public.iso(t.updated_at),
      'requester', jsonb_build_object('id', t.user_id, 'name', public.name_of(t.user_id), 'email', u.email, 'role', public.role_of(t.user_id)),
      'internal_note', coalesce(n.internal_note, ''), 'assigned_to', n.assigned_to, 'assigned_name', case when n.assigned_to is not null then public.name_of(n.assigned_to) end,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'from_staff', r.from_staff, 'author', public.name_of(r.author_id), 'body', r.body, 'created_at', public.iso(r.created_at)) order by r.created_at)
                           from public.support_replies r where r.ticket_id = t.id), '[]'::jsonb)
    ) order by case t.status when 'open' then 0 when 'in_progress' then 1 else 2 end, t.updated_at desc)
    from public.support_tickets t left join auth.users u on u.id = t.user_id left join public.support_ticket_notes n on n.ticket_id = t.id), '[]'::jsonb);
end $$;

create or replace function public.admin_payment_queue() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can open payments.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'invoice_id', p.invoice_id, 'item', i.item, 'provider', p.provider, 'amount_paise', p.amount_paise, 'status', p.status,
      'merchant_txn_id', p.merchant_txn_id, 'gateway_txn_id', p.gateway_txn_id, 'upi_reference', p.upi_reference,
      'refund_status', p.refund_status, 'refund_reason', p.refund_reason, 'refund_reference', p.refund_reference,
      'payout_status', p.payout_status, 'payout_reference', p.payout_reference,
      'buyer', public.name_of(p.manager_id), 'vendor', public.name_of(p.vendor_id), 'created_at', public.iso(p.created_at), 'updated_at', public.iso(p.updated_at)
    ) order by p.updated_at desc)
    from public.payments p join public.invoices i on i.id = p.invoice_id
    where p.status in ('pending_verification', 'captured', 'failed') or p.refund_status is not null or p.payout_status is not null), '[]'::jsonb);
end $$;

-- ---------- privileges ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;
grant execute on function public.username_available(text) to anon;
grant execute on function public.iso(timestamptz) to anon;
grant execute on function public.sha256_hex(text) to anon;
grant execute on function public.km_between(float8, float8, float8, float8) to anon;
grant execute on function public.has_role(uuid, public.app_role) to anon;
grant execute on function public.my_business_type() to anon;
grant execute on function public.can_see_job(uuid) to anon;

alter publication supabase_realtime add table public.support_tickets, public.support_replies, public.dispute_evidence, public.vendor_documents;

-- ---------- 0010_refund_claim.sql ----------
-- Claim a pending gateway refund exactly once before the server calls Pine Labs.
create or replace function public.claim_refund(p_payment uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.payments set refund_status = 'initiated', updated_at = now()
  where id = p_payment and provider = 'plural' and status = 'captured' and refund_status = 'pending';
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function public.claim_refund(uuid) from public, anon, authenticated;
grant execute on function public.claim_refund(uuid) to service_role;

-- Support may retry a failed gateway refund.
create or replace function public.admin_retry_refund(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can retry refunds.'; end if;
  update public.payments set refund_status = 'pending', updated_at = now() where id = p_payment and provider = 'plural' and refund_status = 'failed';
  if not found then raise exception 'This refund cannot be retried.'; end if;
end $$;
revoke execute on function public.admin_retry_refund(uuid) from public, anon;

-- ---------- 0011_team_invite_cleanup.sql ----------
-- Account created by a team invite email that was never opened (used to clean up revoked invites).
create or replace function public.unopened_invited_user(_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u
  where lower(u.email) = lower(coalesce(_email, '')) and u.invited_at is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
  limit 1
$$;
revoke execute on function public.unopened_invited_user(text) from public, anon, authenticated;
grant execute on function public.unopened_invited_user(text) to service_role;

-- ---------- 0012_support_notifications.sql ----------
-- Where each role reads its help centre.
create or replace function public.help_link_for(_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case public.role_of(_uid)
    when 'vendor' then '{"to":"/sourcing","search":{"section":"help"}}'::jsonb
    when 'delivery' then '{"to":"/delivery","search":{"section":"help"}}'::jsonb
    when 'auditor' then '{"to":"/auditor"}'::jsonb
    else '{"to":"/manager/help"}'::jsonb end
$$;

-- New support tickets alert every support admin.
create or replace function public.notify_support_new_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select user_id from public.user_roles where role = 'admin' loop
    perform public.notify_user(a.user_id, 'system', case when new.kind = 'problem' then 'New problem report' else 'New support message' end,
      public.name_of(new.user_id) || ': ' || left(new.subject, 120), jsonb_build_object('to', '/admin/support', 'search', jsonb_build_object('ticket', new.id)));
  end loop;
  return new;
end $$;
drop trigger if exists on_support_ticket_created on public.support_tickets;
create trigger on_support_ticket_created after insert on public.support_tickets for each row execute function public.notify_support_new_ticket();

create or replace function public.reply_support_ticket(p_ticket uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets; staff boolean; b text := trim(coalesce(p_body, '')); rid uuid; a record;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  staff := public.has_role(uid, 'admin');
  if uid is null or t.id is null or (not staff and t.user_id <> uid) then raise exception 'Ticket not found.'; end if;
  if char_length(b) < 1 or char_length(b) > 4000 then raise exception 'Write a reply first.'; end if;
  insert into public.support_replies (ticket_id, author_id, from_staff, body) values (t.id, uid, staff, b) returning id into rid;
  if staff then
    update public.support_tickets set status = case when status = 'open' then 'in_progress' else status end, updated_at = now() where id = t.id;
    insert into public.support_ticket_notes (ticket_id, assigned_to, updated_by) values (t.id, uid, uid)
      on conflict (ticket_id) do update set assigned_to = coalesce(public.support_ticket_notes.assigned_to, uid), updated_at = now();
    perform public.notify_user(t.user_id, 'system', 'Support replied', left(t.subject, 80) || ': ' || left(b, 120), public.help_link_for(t.user_id));
  else
    update public.support_tickets set status = 'open', updated_at = now() where id = t.id;
    for a in select user_id from public.user_roles where role = 'admin' loop
      perform public.notify_user(a.user_id, 'system', 'Customer replied', left(t.subject, 80) || ': ' || left(b, 120), jsonb_build_object('to', '/admin/support', 'search', jsonb_build_object('ticket', t.id)));
    end loop;
  end if;
  perform public.log_activity(uid, case when staff then 'Replied to a support ticket' else 'Replied on my support ticket' end, left(t.subject, 120));
  return rid;
end $$;

create or replace function public.update_support_ticket(p_ticket uuid, p_status text default null, p_note text default null, p_assign_to_me boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can update tickets.'; end if;
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then raise exception 'Ticket not found.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved') then raise exception 'Unknown status.'; end if;
  if p_status is not null and p_status <> t.status then
    update public.support_tickets set status = p_status, updated_at = now() where id = t.id;
    if p_status = 'resolved' then
      perform public.notify_user(t.user_id, 'system', 'Support ticket resolved', left(t.subject, 120), public.help_link_for(t.user_id));
    end if;
  end if;
  insert into public.support_ticket_notes (ticket_id, internal_note, assigned_to, updated_by)
  values (t.id, left(coalesce(p_note, ''), 4000), case when p_assign_to_me then uid end, uid)
  on conflict (ticket_id) do update set
    internal_note = case when p_note is null then public.support_ticket_notes.internal_note else left(p_note, 4000) end,
    assigned_to = case when p_assign_to_me then uid else public.support_ticket_notes.assigned_to end,
    updated_by = uid, updated_at = now();
  perform public.log_activity(uid, 'Updated a support ticket', left(t.subject, 80) || coalesce(' · ' || p_status, ''));
end $$;

revoke execute on function public.help_link_for(uuid) from public, anon;
revoke execute on function public.notify_support_new_ticket() from public, anon, authenticated;
revoke execute on function public.reply_support_ticket(uuid, text) from anon;
revoke execute on function public.update_support_ticket(uuid, text, text, boolean) from anon;

-- ---------- private storage buckets ----------
insert into storage.buckets (id, name, public, file_size_limit) values
  ('documents', 'documents', false, 10485760),
  ('pod-photos', 'pod-photos', false, 10485760),
  ('disputes', 'disputes', false, 10485760)
on conflict (id) do update set public = false;
