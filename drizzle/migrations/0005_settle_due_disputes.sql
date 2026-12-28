-- Disputes are decided automatically after a 24-hour review window:
-- refund when the delivery code was never accepted, otherwise release to the vendor.
-- Called by either party when their data loads, so the decision is stored without a background job.
create or replace function public.settle_due_disputes() returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e record; delivered boolean; n int := 0;
begin
  if uid is null then return 0; end if;
  for e in
    select es.*, i.item, i.status as invoice_status from public.escrow es join public.invoices i on i.id = es.invoice_id
    where es.state = 'disputed' and (es.manager_id = uid or es.vendor_id = uid)
      and coalesce(es.disputed_at, es.updated_at) <= now() - interval '24 hours'
    for update of es
  loop
    delivered := e.invoice_status = 'delivered' or exists (select 1 from public.delivery_jobs j where j.invoice_id = e.invoice_id and j.delivery_ok);
    if delivered then
      update public.escrow set state = 'released', updated_at = now() where invoice_id = e.invoice_id;
      perform public.log_activity(e.manager_id, 'Dispute decided: payment released', '“' || e.item || '” · delivery code was accepted');
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was released to you: the delivery code was accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” was released: the delivery code was accepted.', '{"to":"/manager/invoices"}'::jsonb);
    else
      update public.escrow set state = 'refunded', updated_at = now() where invoice_id = e.invoice_id;
      perform public.log_activity(e.manager_id, 'Dispute decided: payment refunded', '“' || e.item || '” · delivery code was never accepted');
      perform public.notify_user(e.manager_id, 'invoice', 'Dispute decided', 'The payment for “' || e.item || '” was refunded to you: the delivery code was never accepted.', '{"to":"/manager/invoices"}'::jsonb);
      perform public.notify_user(e.vendor_id, 'invoice', 'Dispute decided', 'The held payment for “' || e.item || '” was refunded to the manager: the delivery code was never accepted.', '{"to":"/sourcing","search":{"section":"orders"}}'::jsonb);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.settle_due_disputes() from public, anon;
grant execute on function public.settle_due_disputes() to authenticated;