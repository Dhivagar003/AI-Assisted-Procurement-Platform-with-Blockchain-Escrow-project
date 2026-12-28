-- ============================================================
-- Storeverse: wipe an OLD app schema before a clean install.
-- Use only when your Supabase project already has tables from an
-- earlier version (the main script then fails with "already exists").
-- WARNING: deletes every table, function and row in the public schema.
-- Sign-in accounts (auth.users) are NOT deleted; delete old test users
-- in Authentication -> Users afterwards, then sign up again.
-- Run this first, then run database/storeverse_schema.sql.
-- ============================================================

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_confirmed on auth.users;
drop schema if exists public cascade;
create schema public;

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, service_role;
alter default privileges in schema public grant all on functions to postgres, service_role;
alter default privileges in schema public grant all on sequences to postgres, service_role;
