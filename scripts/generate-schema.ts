/**
 * Rebuild database/storeverse_schema.sql from drizzle/migrations (in order) for self-hosting.
 * Run: bun scripts/generate-schema.ts
 * - The 'admin' role is folded into the enum definition so the script also works inside a single
 *   transaction (Postgres cannot use a new enum value in the transaction that adds it).
 * - The private storage buckets are created at the end (Lovable Cloud creates them with a tool).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dir, '..', 'drizzle', 'migrations');
const files = readdirSync(dir).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
let out = `-- ============================================================
-- Storeverse full database script (Supabase / PostgreSQL)
-- Run once on a NEW, empty Supabase project:
--   Supabase SQL editor -> paste -> Run
--   or: psql "$DATABASE_URL" -f database/storeverse_schema.sql
-- Generated from drizzle/migrations in order by scripts/generate-schema.ts. Do not edit by hand.
-- ============================================================
`;
for (const f of files) {
  let sql = readFileSync(join(dir, f), 'utf8');
  sql = sql.replace("create type public.app_role as enum ('manager', 'vendor', 'delivery', 'auditor');", "create type public.app_role as enum ('manager', 'vendor', 'delivery', 'auditor', 'admin');");
  sql = sql.replace(/^alter type public\.app_role add value if not exists 'admin';\s*$/m, "-- ('admin' is part of the enum definition above)");
  out += `\n-- ---------- ${f} ----------\n${sql.trimEnd()}\n`;
}
out += `
-- ---------- private storage buckets ----------
insert into storage.buckets (id, name, public, file_size_limit) values
  ('documents', 'documents', false, 10485760),
  ('pod-photos', 'pod-photos', false, 10485760),
  ('disputes', 'disputes', false, 10485760)
on conflict (id) do update set public = false;
`;
writeFileSync(join(import.meta.dir, '..', 'database', 'storeverse_schema.sql'), out);
console.log(`Wrote database/storeverse_schema.sql from ${files.length} migrations.`);
