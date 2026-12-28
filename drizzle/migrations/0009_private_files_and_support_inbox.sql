-- ============================================================
-- Private file storage rules, vendor documents, dispute evidence,
-- and the internal support inbox.
-- ============================================================

-- ---------- access helpers for storage paths ----------
create or replace function public.storage_job_access(p_job text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when coalesce(p_job, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
    when p_write then exists (select 1 from public.delivery_jobs j where j.id = p_job::uuid and j.partner_id = auth.uid() and j.status = 'assigned')
    else exists (select 1 from public.delivery_jobs j where j.id = p_job::uuid and (j.partner_id = auth.uid() or j.vendor_id = auth.uid() or j.manager_id = public.tenant_of(auth.uid())))
      or public.has_role(auth.uid(), 'auditor') end
$$;

create or replace function public.storage_invoice_party(p_invoice text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_invoice, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (select 1 from public.invoices i where i.id = p_invoice::uuid and (i.vendor_id = auth.uid() or i.manager_id = public.tenant_of(auth.uid())))
$$;

-- documents/<owner id>/<file>: only the owner uploads and views; auditors read.
create policy "Owner uploads own documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Owner reads own documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'auditor')));
create policy "Owner deletes own documents" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- pod-photos/<job id>/<file>: the assigned partner uploads; partner, vendor, buyer team and auditors view.
create policy "Assigned partner uploads delivery photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'pod-photos' and public.storage_job_access((storage.foldername(name))[1], true));
create policy "Job parties read delivery photos" on storage.objects for select to authenticated
  using (bucket_id = 'pod-photos' and public.storage_job_access((storage.foldername(name))[1], false));

-- disputes/<invoice id>/<file>: buyer team and vendor of the invoice upload; they, auditors and support view.
create policy "Invoice parties upload dispute evidence" on storage.objects for insert to authenticated
  with check (bucket_id = 'disputes' and public.storage_invoice_party((storage.foldername(name))[1]));
create policy "Dispute parties read evidence" on storage.objects for select to authenticated
  using (bucket_id = 'disputes' and (public.storage_invoice_party((storage.foldername(name))[1]) or public.has_role(auth.uid(), 'auditor') or public.has_role(auth.uid(), 'admin')));

-- ---------- vendor trade documents ----------
create table public.vendor_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  kind text not null check (kind in ('trade_license', 'tax_certificate', 'other')),
  path text not null unique check (char_length(path) <= 300),
  file_name text not null default '' check (char_length(file_name) <= 200),
  size_bytes int check (size_bytes between 0 and 10485760),
  mime text not null default '' check (char_length(mime) <= 100),
  uploaded_at timestamptz not null default now()
);
create index on public.vendor_documents (owner_id);
grant select, insert, delete on public.vendor_documents to authenticated;
grant all on public.vendor_documents to service_role;
alter table public.vendor_documents enable row level security;
create policy "Vendor reads own documents" on public.vendor_documents for select to authenticated using (owner_id = auth.uid() or public.has_role(auth.uid(), 'auditor'));
create policy "Vendor adds own documents" on public.vendor_documents for insert to authenticated
  with check (owner_id = auth.uid() and public.has_role(auth.uid(), 'vendor') and path like auth.uid()::text || '/%');
create policy "Vendor removes own documents" on public.vendor_documents for delete to authenticated using (owner_id = auth.uid());

-- ---------- dispute evidence ----------
create table public.dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  uploaded_by uuid not null,
  path text not null unique,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index on public.dispute_evidence (invoice_id);
grant select on public.dispute_evidence to authenticated;
grant all on public.dispute_evidence to service_role;
alter table public.dispute_evidence enable row level security;
create policy "Dispute parties read evidence rows" on public.dispute_evidence for select to authenticated
  using (public.storage_invoice_party(invoice_id::text) or public.has_role(auth.uid(), 'auditor') or public.has_role(auth.uid(), 'admin'));

create or replace function public.add_dispute_evidence(p_invoice uuid, p_path text, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e public.escrow; eid uuid;
begin
  if uid is null or not public.storage_invoice_party(p_invoice::text) then raise exception 'Invoice not found.'; end if;
  select * into e from public.escrow where invoice_id = p_invoice;
  if e.invoice_id is null or e.state not in ('held', 'disputed') then raise exception 'Evidence can be added while the payment is held or disputed.'; end if;
  if coalesce(p_path, '') !~ ('^' || p_invoice::text || '/[A-Za-z0-9._-]{1,120}$') then raise exception 'Upload the file first.'; end if;
  if (select count(*) from public.dispute_evidence where invoice_id = p_invoice) >= 10 then raise exception 'Up to 10 files per dispute.'; end if;
  insert into public.dispute_evidence (invoice_id, uploaded_by, path, note) values (p_invoice, uid, p_path, left(trim(coalesce(p_note, '')), 500)) returning id into eid;
  perform public.log_activity(uid, 'Added dispute evidence', left(trim(coalesce(p_note, '')), 160));
  return eid;
end $$;

-- ---------- support inbox ----------
alter table public.support_tickets
  add column status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  add column updated_at timestamptz not null default now();
create policy "Support reads all tickets" on public.support_tickets for select to authenticated using (public.has_role(auth.uid(), 'admin'));

create table public.support_ticket_notes (
  ticket_id uuid primary key references public.support_tickets(id) on delete cascade,
  internal_note text not null default '' check (char_length(internal_note) <= 4000),
  assigned_to uuid,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant select on public.support_ticket_notes to authenticated;
grant all on public.support_ticket_notes to service_role;
alter table public.support_ticket_notes enable row level security;
create policy "Support reads internal notes" on public.support_ticket_notes for select to authenticated using (public.has_role(auth.uid(), 'admin'));

create table public.support_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid not null,
  from_staff boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.support_replies (ticket_id, created_at);
grant select on public.support_replies to authenticated;
grant all on public.support_replies to service_role;
alter table public.support_replies enable row level security;
create policy "Ticket owner and support read replies" on public.support_replies for select to authenticated
  using (public.has_role(auth.uid(), 'admin') or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));

create or replace function public.reply_support_ticket(p_ticket uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets; staff boolean; b text := trim(coalesce(p_body, '')); rid uuid; a record;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  staff := public.has_role(uid, 'admin');
  if uid is null or t.id is null or (not staff and t.user_id <> uid) then raise exception 'Ticket not found.'; end if;
  if char_length(b) < 1 or char_length(b) > 4000 then raise exception 'Write a reply first.'; end if;
  insert into public.support_replies (ticket_id, author_id, from_staff, body) values (t.id, uid, staff, b) returning id into rid;
  if staff then
    update public.support_tickets set status = case when status = 'open' then 'in_progress' else status end, updated_at = now() where id = t.id;
    insert into public.support_ticket_notes (ticket_id, assigned_to, updated_by) values (t.id, uid, uid)
      on conflict (ticket_id) do update set assigned_to = coalesce(public.support_ticket_notes.assigned_to, uid), updated_at = now();
    perform public.notify_user(t.user_id, 'system', 'Support replied', left(t.subject, 80) || ': ' || left(b, 120), '{"to":"/manager/help"}'::jsonb);
  else
    update public.support_tickets set status = 'open', updated_at = now() where id = t.id;
    for a in select user_id from public.user_roles where role = 'admin' loop
      perform public.notify_user(a.user_id, 'system', 'Customer replied', left(t.subject, 80) || ': ' || left(b, 120), jsonb_build_object('to', '/admin/support', 'search', jsonb_build_object('ticket', t.id)));
    end loop;
  end if;
  perform public.log_activity(uid, case when staff then 'Replied to a support ticket' else 'Replied on my support ticket' end, left(t.subject, 120));
  return rid;
end $$;

create or replace function public.update_support_ticket(p_ticket uuid, p_status text default null, p_note text default null, p_assign_to_me boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.support_tickets;
begin
  if uid is null or not public.has_role(uid, 'admin') then raise exception 'Only Storeverse support can update tickets.'; end if;
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then raise exception 'Ticket not found.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved') then raise exception 'Unknown status.'; end if;
  if p_status is not null and p_status <> t.status then
    update public.support_tickets set status = p_status, updated_at = now() where id = t.id;
    if p_status = 'resolved' then
      perform public.notify_user(t.user_id, 'system', 'Support ticket resolved', left(t.subject, 120), '{"to":"/manager/help"}'::jsonb);
    end if;
  end if;
  insert into public.support_ticket_notes (ticket_id, internal_note, assigned_to, updated_by)
  values (t.id, left(coalesce(p_note, ''), 4000), case when p_assign_to_me then uid end, uid)
  on conflict (ticket_id) do update set
    internal_note = case when p_note is null then public.support_ticket_notes.internal_note else left(p_note, 4000) end,
    assigned_to = case when p_assign_to_me then uid else public.support_ticket_notes.assigned_to end,
    updated_by = uid, updated_at = now();
  perform public.log_activity(uid, 'Updated a support ticket', left(t.subject, 80) || coalesce(' · ' || p_status, ''));
end $$;

create or replace function public.support_inbox() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can open the inbox.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'subject', t.subject, 'body', t.body, 'status', t.status, 'created_at', public.iso(t.created_at), 'updated_at', public.iso(t.updated_at),
      'requester', jsonb_build_object('id', t.user_id, 'name', public.name_of(t.user_id), 'email', u.email, 'role', public.role_of(t.user_id)),
      'internal_note', coalesce(n.internal_note, ''), 'assigned_to', n.assigned_to, 'assigned_name', case when n.assigned_to is not null then public.name_of(n.assigned_to) end,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'from_staff', r.from_staff, 'author', public.name_of(r.author_id), 'body', r.body, 'created_at', public.iso(r.created_at)) order by r.created_at)
                           from public.support_replies r where r.ticket_id = t.id), '[]'::jsonb)
    ) order by case t.status when 'open' then 0 when 'in_progress' then 1 else 2 end, t.updated_at desc)
    from public.support_tickets t left join auth.users u on u.id = t.user_id left join public.support_ticket_notes n on n.ticket_id = t.id), '[]'::jsonb);
end $$;

create or replace function public.admin_payment_queue() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Storeverse support can open payments.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'invoice_id', p.invoice_id, 'item', i.item, 'provider', p.provider, 'amount_paise', p.amount_paise, 'status', p.status,
      'merchant_txn_id', p.merchant_txn_id, 'gateway_txn_id', p.gateway_txn_id, 'upi_reference', p.upi_reference,
      'refund_status', p.refund_status, 'refund_reason', p.refund_reason, 'refund_reference', p.refund_reference,
      'payout_status', p.payout_status, 'payout_reference', p.payout_reference,
      'buyer', public.name_of(p.manager_id), 'vendor', public.name_of(p.vendor_id), 'created_at', public.iso(p.created_at), 'updated_at', public.iso(p.updated_at)
    ) order by p.updated_at desc)
    from public.payments p join public.invoices i on i.id = p.invoice_id
    where p.status in ('pending_verification', 'captured', 'failed') or p.refund_status is not null or p.payout_status is not null), '[]'::jsonb);
end $$;

-- ---------- privileges ----------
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

alter publication supabase_realtime add table public.support_tickets, public.support_replies, public.dispute_evidence, public.vendor_documents;