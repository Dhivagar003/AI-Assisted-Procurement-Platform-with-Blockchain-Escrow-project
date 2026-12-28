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
