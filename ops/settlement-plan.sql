select p.id,p.amount_paise as total,p.vendor_id,p.status,p.payout_status,p.refund_status,e.state,i.currency,public.invoice_total_paise(i) as expected,public.paise(i.delivery_charge) as listed,
 j.partner_id,coalesce(public.paise(j.agreed_fee),0) as fee,coalesce(j.jobs,0) as jobs
 from payments p join escrow e on e.payment_id=p.id and p.invoice_id=e.invoice_id join invoices i on i.id=p.invoice_id and i.vendor_id=p.vendor_id
 left join lateral (select partner_id,agreed_fee,count(*) over() jobs from delivery_jobs where invoice_id=i.id and status='completed' limit 1) j on true
 where p.payout_status='due' or p.refund_status='pending'