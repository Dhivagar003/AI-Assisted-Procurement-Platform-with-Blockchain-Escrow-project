-- Apply after storeverse_schema.sql in a development database. No table reset.
begin;
grant execute on function public.require_aal2() to authenticated;

-- Validate new invoice commitments against the server's paise calculation.
create or replace function public.check_invoice_price() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.price_salt is null or new.price_commitment is null or
     new.price_commitment is distinct from public.sha256_hex(new.request_id::text || '|' ||
       new.vendor_id::text || '|' || new.price_salt || '|' || public.invoice_total_paise(new)::text)
  then raise exception 'Invalid invoice price commitment'; end if;
  return new;
end $$;
drop trigger if exists check_invoice_price on public.invoices;
create trigger check_invoice_price before insert on public.invoices
for each row execute function public.check_invoice_price();

create or replace function public.assign_job(p_job uuid, p_partner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; o public.job_offers; chosen_fee numeric; dcode text := public.four_digit_code(); v record;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
  select * into o from public.job_offers where job_id = p_job and partner_id = p_partner;
  if j.id is null or j.vendor_id <> uid or j.status <> 'open' then raise exception 'This job can no longer be assigned.'; end if;
  if o.id is null or o.status not in ('accepted', 'countered') then raise exception 'Choose a partner who accepted or sent a counter-offer.'; end if;
  perform public.require_aal2();
  chosen_fee := case when o.status = 'countered' then coalesce(o.counter_fee, j.fee) else j.fee end;
  update public.delivery_jobs set partner_id = p_partner, agreed_fee = chosen_fee, status = 'assigned', assigned_at = now(), stage = 0,
    history = jsonb_build_array(jsonb_build_object('label', 'Job assigned', 'at', public.iso(now()))) where id = j.id;
  insert into public.job_codes (job_id, kind, code) values (j.id, 'pickup', public.four_digit_code()), (j.id, 'delivery', dcode)
    on conflict (job_id, kind) do update set code = excluded.code, attempts = 0, locked_until = null;
  update public.job_offers set status = 'closed' where job_id = j.id and partner_id <> p_partner and status <> 'declined';
  update public.job_offers set status = 'accepted' where id = o.id;
  perform public.log_activity(uid, 'Assigned a delivery partner', public.name_of(p_partner) || ' · ' || j.code);
  perform public.notify_user(p_partner, 'delivery', 'Job assigned to you', j.code || ': head to ' || j.pickup_address || '. Agreed fee ₹' || chosen_fee || '.', '{"to":"/delivery","search":{"section":"active"}}'::jsonb);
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
  select * into j from public.delivery_jobs where id = p_job for update;
  if j.id is null or j.partner_id is distinct from uid or j.status <> 'assigned' then raise exception 'This job is not assigned to you.'; end if;
  if j.paused is not null or (p_kind='pickup' and (j.stage<>1 or j.pickup_ok))
     or (p_kind='delivery' and (j.stage<>4 or j.delivery_ok)) then
    raise exception 'Handover is not due or was already confirmed.';
  end if;
  select * into c from public.job_codes where job_id = p_job and kind = p_kind for update;
  if c.job_id is null then raise exception 'This job has no handover code yet.'; end if;
  if c.locked_until is not null and c.locked_until > now() then return 'locked'; end if;
  plat := case when p_kind = 'pickup' then j.pickup_lat else j.drop_lat end;
  plng := case when p_kind = 'pickup' then j.pickup_lng else j.drop_lng end;
  if p_kind='delivery' and (plat is null or plng is null or abs(plat)>90 or abs(plng)>180) then
    raise exception 'A valid drop pin is required before delivery.';
  end if;
  if plat is not null or plng is not null then
    select * into me from public.profiles where id = uid;
    if plat is null or plng is null or me.latitude is null or me.longitude is null or me.live_at is null or me.live_at < now() - interval '10 minutes' then return 'no_location'; end if;
    d := public.km_between(plat, plng, me.latitude, me.longitude) * 1000;
    if d is null or d > 200 then return 'too_far'; end if;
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


commit;
