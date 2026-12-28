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
