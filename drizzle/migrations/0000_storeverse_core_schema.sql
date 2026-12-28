-- ============================================================
-- Storeverse core schema: roles, profiles, sourcing workflow,
-- delivery, messaging, notifications, audit chain, escrow,
-- sealed quotes, AI decision chain, per-user saved state.
-- ============================================================

create type public.app_role as enum ('manager', 'vendor', 'delivery', 'auditor');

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
