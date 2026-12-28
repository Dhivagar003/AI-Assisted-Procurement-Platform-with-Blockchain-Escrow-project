-- Optional for approved database orders. Apply after delivery-update.sql.
begin;
create table if not exists public.dispatch_queue(
 job_id uuid primary key references public.delivery_jobs(id) on delete cascade,
 enabled_at timestamptz not null default now()
);
alter table public.dispatch_queue enable row level security;
revoke all on public.dispatch_queue from public,anon,authenticated;

create or replace function public.advance_dispatch(p_job uuid) returns void
language plpgsql security definer set search_path=public as $$
declare j public.delivery_jobs; pid uuid; km float8;
begin
 select * into j from public.delivery_jobs where id=p_job for update;
 if j.status is distinct from 'open' or not exists(select 1 from public.dispatch_queue where job_id=p_job) then return;end if;
 perform set_config('storeverse.auto_job',p_job::text,true);
 for pid,km in
   select p.id,case when p.live_at>now()-interval '10 minutes' and abs(p.latitude)<=90 and abs(p.longitude)<=180
     then public.km_between(j.pickup_lat,j.pickup_lng,p.latitude,p.longitude) end
   from public.profiles p where p.online and p.partner_approved and public.has_role(p.id,'delivery')
   and p.id not in (j.manager_id,j.vendor_id)
   and not exists(select 1 from public.job_offers o where o.job_id=p_job and o.partner_id=p.id and o.status<>'closed')
   and not exists(select 1 from public.delivery_jobs b where b.partner_id=p.id and b.status='assigned')
   order by p.id
 loop
   insert into public.job_offers(job_id,partner_id,distance_km) values(p_job,pid,round(km::numeric,1))
   on conflict(job_id,partner_id) do update set status='pending',sent_at=now(),responded_at=null,
   distance_km=excluded.distance_km,counter_fee=null,note=null where job_offers.status='closed';
   perform public.notify_user(pid,'delivery','New delivery offer',j.code||' · ₹'||j.fee||' · Open until accepted','{"to":"/delivery","search":{"section":"jobs"}}'::jsonb);
 end loop;
 perform set_config('storeverse.auto_job','',true);
end $$;
revoke execute on function public.advance_dispatch(uuid) from public,anon,authenticated;

create or replace function public.dispatch_tick(p_job uuid default null) returns void
language plpgsql security definer set search_path=public as $$
declare j public.delivery_jobs; k uuid; uid uuid:=auth.uid();
begin
 if uid is null or not(public.has_role(uid,'vendor') or public.has_role(uid,'delivery')) then raise exception 'Access denied';end if;
 if p_job is not null then
  select * into j from public.delivery_jobs where id=p_job for update;
  if j.vendor_id is distinct from uid or j.status<>'open' or not public.has_role(uid,'vendor') then raise exception 'Vendor only';end if;
  perform public.require_aal2();
  if not exists(select 1 from public.dispatch_queue where job_id=p_job) and exists(select 1 from public.job_offers where job_id=p_job and status in ('pending','accepted','countered')) then raise exception 'Resolve existing offers first';end if;
  insert into public.dispatch_queue(job_id)values(p_job) on conflict do nothing;
  perform public.advance_dispatch(p_job);
 else
  for k in select q.job_id from public.dispatch_queue q join public.delivery_jobs d on d.id=q.job_id where d.status='open' order by q.job_id for update of d skip locked loop
   perform public.advance_dispatch(k);
  end loop;
 end if;
end $$;
revoke execute on function public.dispatch_tick(uuid) from public,anon;
grant execute on function public.dispatch_tick(uuid) to authenticated;

create or replace function public.guard_automatic_offer() returns trigger
language plpgsql security definer set search_path=public as $$
declare j public.delivery_jobs;
begin
 select * into j from public.delivery_jobs where id=new.job_id for update;
 if not exists(select 1 from public.dispatch_queue where job_id=new.job_id) then return new;end if;
 if tg_op='INSERT' then
  if pg_trigger_depth()=1 and current_setting('storeverse.auto_job',true) is distinct from new.job_id::text then raise exception 'Automatic offers already enabled';end if;
 elsif old.status='pending' and new.status in ('accepted','declined','countered') then
  if j.status<>'open' or new.partner_id is distinct from auth.uid() then raise exception 'Offer expired';end if;
  if new.status='accepted' then
   perform 1 from public.profiles where id=new.partner_id and online and partner_approved for update;
   if not found or exists(select 1 from public.delivery_jobs where partner_id=new.partner_id and status='assigned') then raise exception 'Partner unavailable';end if;
   update public.delivery_jobs set partner_id=new.partner_id,agreed_fee=j.fee,status='assigned',assigned_at=now(),stage=0,
    history=jsonb_build_array(jsonb_build_object('label','Job assigned','at',public.iso(now()))) where id=j.id;
   update public.job_offers set status='closed',responded_at=now()
    where job_id=j.id and partner_id<>new.partner_id and status in ('pending','countered');
   insert into public.job_codes(job_id,kind,code) values(j.id,'pickup',public.four_digit_code()),(j.id,'delivery',public.four_digit_code());
   perform public.notify_user(j.manager_id,'delivery','Partner assigned',j.code,'{"to":"/manager/invoices"}'::jsonb);
   perform public.log_activity(new.partner_id,'Automatically assigned',j.code);
  end if;
 end if;
 return new;
end $$;
drop trigger if exists automatic_offer_guard on public.job_offers;
create trigger automatic_offer_guard before insert or update on public.job_offers for each row execute function public.guard_automatic_offer();
-- Lock the job before individual offers so concurrent claims share one lock order.
create or replace function public.respond_to_job(p_job uuid, p_action text, p_note text default null, p_counter_fee numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); j public.delivery_jobs; o public.job_offers; verb text;
begin
  select * into j from public.delivery_jobs where id = p_job for update;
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

commit;
