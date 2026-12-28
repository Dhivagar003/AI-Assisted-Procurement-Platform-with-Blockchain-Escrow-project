-- Account created by a team invite email that was never opened (used to clean up revoked invites).
create or replace function public.unopened_invited_user(_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u
  where lower(u.email) = lower(coalesce(_email, '')) and u.invited_at is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
  limit 1
$$;
revoke execute on function public.unopened_invited_user(text) from public, anon, authenticated;
grant execute on function public.unopened_invited_user(text) to service_role;