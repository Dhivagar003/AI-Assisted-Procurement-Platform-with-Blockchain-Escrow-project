# Running Storeverse on your own Supabase + PostgreSQL

The app has no Lovable AI dependency. It needs only:

| Part | What it is | What you use |
| --- | --- | --- |
| Database | PostgreSQL | The PostgreSQL inside your Supabase project |
| Backend (sign-in, live updates, API) | Supabase | supabase.com free project, or self-hosted Supabase with Docker |
| Language model | Any OpenAI-compatible server | Ollama with Qwen (`http://localhost:11434/v1`) |
| ML (optional) | Your HTTP service | `ML_API_URL`, otherwise built-in rules |
| Emails | Supabase Auth SMTP | Resend / Brevo / Gmail SMTP |

## 1. Create the database
1. Create a new project on https://supabase.com (or `npx supabase start` locally).
2. Open **SQL Editor**, paste all of `database/storeverse_schema.sql`, press **Run**.
   - Or from a terminal: `psql "postgresql://postgres:PASSWORD@db.REF.supabase.co:5432/postgres" -f database/storeverse_schema.sql`
3. The script creates every table, security rule (RLS), workflow function, trigger and live-update setting.
4. Run `database/delivery-update.sql` after the base schema. Skip the base schema if your development project already has this exact schema. Back up existing data. For other versions compare the schemas before upgrading or use a new blank development project. Never reset an existing database to install this update.

## 2. Sign-in settings (Supabase dashboard -> Authentication)
- **Providers**: enable Email.
- **URL Configuration**: Site URL = your app address (e.g. `http://localhost:8080` or your domain); add it to Redirect URLs.
- **SMTP** (Settings -> SMTP): enter your Resend / Brevo / Gmail SMTP details so verification emails come from your own address.
- **MFA**: enable TOTP (authenticator apps).

## 3. Settings file
Copy `.env.example` to `.env` and fill in your Supabase URL and keys (Project Settings -> API) and your Ollama model:
```
AI_API_URL=http://localhost:11434/v1
AI_MODEL=qwen2.5:7b
```
Run `ollama list` to see your exact model name.

## 4. Run
```
bun install      # or npm install
bun run dev      # http://localhost:8080
bun run build    # production build
bun run test     # rule tests
```

## 5. Test auditor or administrator
Auditors cannot sign themselves up. Create the user under Authentication -> Users, then in SQL Editor:
```sql
update public.user_roles set role = 'auditor' where user_id = '<test-user-uuid>' returning user_id, role;
```

The sign-up trigger creates the role row. Check that exactly one row was updated. For each designated test reviewer, a database owner can use the same statement with the role `admin` and a different dedicated test user ID. Sign out and back in after changing roles.

## Notes
- Going live on Vercel, Brevo email and Pine Labs payments: see `DEPLOYMENT.md`.
- If Ollama is stopped or `AI_API_URL` is empty, every AI feature falls back to built-in rules; nothing breaks.
- `src/integrations/supabase/*` is the standard Supabase client. Its preview-session helper only switches on inside the Lovable editor preview and does nothing on your own domain.
- The build helper `@lovable.dev/vite-tanstack-config` (in `vite.config.ts`) is a build-time tool only; it sends no data anywhere. It is kept so the current online preview keeps working. When you move hosting, it can be swapped for the plain TanStack Start + Vite plugins.
