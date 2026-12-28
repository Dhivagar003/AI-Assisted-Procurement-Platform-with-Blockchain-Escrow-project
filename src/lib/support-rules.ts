/** Support desk: ticket statuses and the order the inbox shows them in. Pure, so the rules are tested. */
export type TicketStatus = 'open' | 'in_progress' | 'resolved';
export const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'in_progress', 'resolved'];
export const ticketStatusLabel: Record<TicketStatus, string> = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };

/** Open first, then in progress, then resolved; newest activity first within each group (same order as the database). */
export function sortTickets<T extends { status: TicketStatus; updated_at: string }>(rows: T[]): T[] {
  const rank: Record<TicketStatus, number> = { open: 0, in_progress: 1, resolved: 2 };
  return [...rows].sort((a, b) => rank[a.status] - rank[b.status] || b.updated_at.localeCompare(a.updated_at));
}

/** Filter by status and free text (subject, message, requester name or email, reference). */
export function filterTickets<T extends { id: string; status: TicketStatus; subject: string; body: string; requester: { name: string; email: string | null } }>(rows: T[], status: TicketStatus | 'all', q: string): T[] {
  const s = q.trim().toLowerCase();
  return rows.filter(t => (status === 'all' || t.status === status) &&
    (!s || `${t.subject} ${t.body} ${t.requester.name} ${t.requester.email ?? ''} sv-${t.id.slice(0, 8)}`.toLowerCase().includes(s)));
}
