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
