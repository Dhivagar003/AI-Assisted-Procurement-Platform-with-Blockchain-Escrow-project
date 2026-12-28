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