-- Install after continuous-dispatch.sql on the matching development schema.
begin;
create index if not exists dispatch_active on public.delivery_jobs(status,assigned_at) where status in ('open','assigned');
create index if not exists offers_pending on public.job_offers(job_id,sent_at) where status='pending';
create index if not exists available_riders on public.profiles(live_at) where online and partner_approved;

create or replace function public.dispatch_worker() returns int language plpgsql security definer set search_path=public as $$
declare j public.delivery_jobs; n int:=0;
begin
 for j in select d.* from public.delivery_jobs d join public.dispatch_queue q on d.id=q.job_id
 where d.status='open' order by d.created_at for update of d skip locked loop
 perform public.advance_dispatch(j.id);n:=n+1;
 end loop;
 return n;
end $$;
revoke execute on function public.dispatch_worker() from public,anon,authenticated;
grant execute on function public.dispatch_worker() to service_role;

create or replace function public.return_trip(p_job uuid) returns void language plpgsql security definer set search_path=public as $$
declare j public.delivery_jobs; u uuid:=auth.uid();
begin
 select * into j from public.delivery_jobs where id=p_job for update;
 if u is null or j.status is distinct from 'assigned' or j.partner_id is distinct from u or j.pickup_ok or j.stage>1 or j.paused is not null
 or not exists(select 1 from public.dispatch_queue where job_id=j.id) then raise exception 'Cannot return this trip';end if;
 delete from public.job_codes where job_id=j.id;
 update public.job_offers set status='declined' where job_id=j.id and partner_id=u;
 update public.delivery_jobs set status='open',stage=-1,partner_id=null,assigned_at=null,agreed_fee=null,pickup_photo='' where id=j.id;
 perform public.log_activity(u,'Returned before pickup',j.code);
 perform public.notify_user(j.vendor_id,'delivery','Finding another partner',j.code,'{}');
 perform public.advance_dispatch(j.id);
end $$;
revoke execute on function public.return_trip(uuid) from public,anon;
grant execute on function public.return_trip(uuid) to authenticated;

create or replace function public.track_assigned(p_job uuid,lat float8,lng float8,observed timestamptz) returns boolean language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from public.delivery_jobs where id=p_job and partner_id=auth.uid() and status='assigned' and paused is null for update) then return false; end if;
 if lat is null or lng is null or abs(lat)>90 or abs(lng)>180 or observed is null or observed not between now()-interval '90 seconds' and now()+interval '10 seconds' then return true;end if;
 perform public.update_partner_status(jsonb_build_object('latitude',lat,'longitude',lng));
 return true;
end $$;
revoke execute on function public.track_assigned(uuid,float8,float8,timestamptz) from public,anon;
grant execute on function public.track_assigned(uuid,float8,float8,timestamptz) to authenticated;

create table if not exists public.push_devices(id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade, device jsonb unique not null, registered timestamptz default now());
create table if not exists public.push_tasks(id uuid primary key default gen_random_uuid(),device_id uuid references public.push_devices on delete cascade,notice uuid references public.notifications on delete cascade,tries int default 0, next_try timestamptz default now(), unique(device_id,notice));
create index if not exists push_ready on public.push_tasks(next_try) where tries<5;
create index if not exists devices_owner on public.push_devices(owner_id);
alter table public.push_devices enable row level security;
alter table public.push_tasks enable row level security;
revoke all on public.push_devices,public.push_tasks from public,anon,authenticated;
create or replace function public.push_register(p_device jsonb,enabled boolean) returns void language plpgsql security definer set search_path=public as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_device is null or length(p_device::text)>4096 or jsonb_typeof(p_device)<>'object' then raise exception 'Invalid device';end if;
 if not enabled then delete from public.push_devices where device=p_device and owner_id=u;return;end if;
 if (select count(*) from public.push_devices where owner_id=u)>=8 then raise exception 'Device limit';end if;
 insert into public.push_devices(owner_id,device) values(u,p_device) on conflict(device) do update set registered=now() where push_devices.owner_id=u;
 if not found then raise exception 'Already registered'; end if;
end $$;
revoke execute on function public.push_register(jsonb,boolean) from public,anon;
grant execute on function public.push_register(jsonb,boolean) to authenticated;
create or replace function public.queue_notice() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.push_tasks(device_id,notice) select id,new.id from public.push_devices where owner_id=new.user_id;
 return new;
end $$;
drop trigger if exists queue_notice on public.notifications;
create trigger queue_notice after insert on public.notifications for each row execute function public.queue_notice();

create or replace function public.security_notice() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.action='Used a backup code to sign in' or (new.action='Wrong handover code' and
 (select count(*) from public.activity where user_id=new.user_id and action=new.action and created_at>now()-interval '10 minutes')=3) then
 perform public.notify_user(new.user_id,'system','Review your account activity',new.action,'{}');
 end if;
 return new;
end $$;
drop trigger if exists security_notice on public.activity;
create trigger security_notice after insert on public.activity for each row execute function public.security_notice();
commit;
