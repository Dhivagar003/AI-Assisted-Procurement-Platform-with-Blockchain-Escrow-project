create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  feature text not null,
  provider text not null default '',
  ok boolean not null default false,
  at timestamptz not null default now()
);
create index on public.ai_requests (user_id, at desc);
grant all on public.ai_requests to service_role;
alter table public.ai_requests enable row level security;
