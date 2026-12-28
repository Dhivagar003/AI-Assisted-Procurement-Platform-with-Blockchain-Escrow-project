-- Claim a pending gateway refund exactly once before the server calls Pine Labs.
create or replace function public.claim_refund(p_payment uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.payments set refund_status = 'initiated', updated_at = now()
  where id = p_payment and provider = 'plural' and status = 'captured' and refund_status = 'pending';
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function public.claim_refund(uuid) from public, anon, authenticated;
grant execute on function public.claim_refund(uuid) to service_role;

-- Support may retry a failed gateway refund.
create or replace function public.admin_retry_refund(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can retry refunds.'; end if;
  update public.payments set refund_status = 'pending', updated_at = now() where id = p_payment and provider = 'plural' and refund_status = 'failed';
  if not found then raise exception 'This refund cannot be retried.'; end if;
end $$;
revoke execute on function public.admin_retry_refund(uuid) from public, anon;