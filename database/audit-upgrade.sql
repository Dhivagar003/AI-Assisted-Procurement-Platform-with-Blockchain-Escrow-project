-- Run once on the existing Storeverse database, after the delivery updates.
begin;
create or replace function public.audit_workflow_change() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 n jsonb := to_jsonb(new);
 o jsonb := coalesce(to_jsonb(old),'{}'::jsonb);
 inv uuid := (n->>'invoice_id')::uuid;
 tracking text; event text; proof text; actor text := coalesce(auth.uid()::text,'system');
begin
 case tg_table_name
 when 'invoices' then
  inv := new.id;
  event := 'Invoice '||new.status;
 when 'escrow' then
  event := 'Escrow '||new.state;
 when 'payments' then
  event := case when n->>'refund_status' is distinct from o->>'refund_status' then 'Refund '||new.refund_status
                when n->>'payout_status' is distinct from o->>'payout_status' then 'Payout '||new.payout_status
                else 'Payment '||new.status end;
 when 'delivery_jobs' then
  tracking := new.code;
  event := case
   when new.pickup_ok and not coalesce(old.pickup_ok,false) then 'Pickup OTP verified'
   when new.delivery_ok and not coalesce(old.delivery_ok,false) then 'Delivery OTP verified'
   when old.partner_id is not null and new.partner_id is distinct from old.partner_id then 'Partner reassignment requested'
   else 'Delivery '||new.status||' stage '||new.stage end;
  if new.drop_photo<>'' and new.drop_photo is distinct from old.drop_photo then proof:=public.sha256_hex(new.drop_photo);
  elsif new.pickup_photo<>'' and new.pickup_photo is distinct from old.pickup_photo then proof:=public.sha256_hex(new.pickup_photo); end if;
 when 'job_offers','job_codes' then
  select invoice_id,code into inv,tracking from public.delivery_jobs where id=new.job_id;
  if tg_table_name='job_codes' then
   if new.attempts<=old.attempts then return new; end if;
   event:=initcap(new.kind)||' OTP failed';
  else event:=case new.status when 'pending' then 'Offer sent' when 'declined' then 'Offer rejected' else 'Offer '||new.status end;
  end if;
 end case;
 if inv is not null then
  perform public.write_audit(actor,event,'SV-AUDIT '||jsonb_strip_nulls(jsonb_build_object(
  'invoice',inv,'tracking',tracking,'proof',proof,'role',coalesce((select role::text from public.user_roles where user_id=auth.uid()),'system')))::text);
 end if;
 return new;
end $$;
revoke execute on function public.audit_workflow_change() from public,anon,authenticated;
do $$
declare r record;
begin
 for r in select * from (values ('invoices','status'),('escrow','state'),('payments','status,refund_status,payout_status'),
 ('delivery_jobs','status,stage,partner_id,pickup_ok,delivery_ok,pickup_photo,drop_photo'),('job_offers','status')) as x(tbl,cols)
 loop
  execute format('drop trigger if exists sv_audit_insert on public.%I',r.tbl);
  execute format('drop trigger if exists sv_audit_update on public.%I',r.tbl);
  execute format('create trigger sv_audit_insert after insert on public.%I for each row execute function public.audit_workflow_change()',r.tbl);
  execute format('create trigger sv_audit_update after update of %s on public.%I for each row when (%s) execute function public.audit_workflow_change()',r.cols,r.tbl,
   (select string_agg(format('old.%I is distinct from new.%I',c,c),' or ') from unnest(string_to_array(r.cols,',')) c));
 end loop;
end $$;
drop trigger if exists sv_audit_attempt on public.job_codes;
create trigger sv_audit_attempt after update of attempts on public.job_codes for each row execute function public.audit_workflow_change();
commit;
