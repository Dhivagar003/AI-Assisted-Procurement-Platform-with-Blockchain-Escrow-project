-- Where each role reads its help centre.
create or replace function public.help_link_for(_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case public.role_of(_uid)
    when 'vendor' then '{"to":"/sourcing","search":{"section":"help"}}'::jsonb
    when 'delivery' then '{"to":"/delivery","search":{"section":"help"}}'::jsonb
    when 'auditor' then '{"to":"/auditor"}'::jsonb
    else '{"to":"/manager/help"}'::jsonb end
$$;

-- New support tickets alert every support admin.
create or replace function public.notify_support_new_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select user_id from public.user_roles where role = 'admin' loop
    perform public.notify_user(a.user_id, 'system', case when new.kind = 'problem' then 'New problem report' else 'New support message' end,
      public.name_of(new.user_id) || ': ' || left(new.subject, 120), jsonb_build_object('to', '/admin/support', 'search', jsonb_build_object('ticket', new.id)));
  end loop;
  return new;
end $$;
drop trigger if exists on_support_ticket_created on public.support_tickets;
create trigger on_support_ticket_created after insert on public.support_tickets for each row execute function public.notify_support_new_ticket();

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
    perform public.notify_user(t.user_id, 'system', 'Support replied', left(t.subject, 80) || ': ' || left(b, 120), public.help_link_for(t.user_id));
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
      perform public.notify_user(t.user_id, 'system', 'Support ticket resolved', left(t.subject, 120), public.help_link_for(t.user_id));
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

revoke execute on function public.help_link_for(uuid) from public, anon;
revoke execute on function public.notify_support_new_ticket() from public, anon, authenticated;
revoke execute on function public.reply_support_ticket(uuid, text) from anon;
revoke execute on function public.update_support_ticket(uuid, text, text, boolean) from anon;