<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Server functions (`createServerFn`) live in `src/lib/api/*.functions.ts`; server-only helpers they load live next to them as `*.server.ts` and are imported only inside handlers with `await import(...)`. Why: TanStack's import protection blocks any `**/server/**` path from the browser bundle, which breaks the whole app.
- Business workflow writes (requests, quotes, invoices, escrow, delivery, disputes) go through security-definer database functions, never direct table writes. Why: the rules and the audit trail must hold even if browser code is bypassed.
- The browser cache in `src/lib/local/store.ts` mirrors RLS-scoped Cloud rows and is refreshed by realtime; it never holds data the user's RLS could not read. Why: screens keep synchronous reads without leaking data.
- AI calls go through `src/lib/api/ai-provider.server.ts`, which only talks to the user's own OpenAI-compatible endpoint (`AI_API_URL`/`AI_API_KEY`/`AI_MODEL`, e.g. Ollama) and otherwise falls back to built-in rules; never re-add the Lovable AI gateway. ML predictions call `ML_API_URL` when set, otherwise the pure rules in `src/services/compute/`. Why: the project must run independently of Lovable with one switch point for LLM/AI/ML services.
- `database/storeverse_schema.sql` is the concatenation of `drizzle/migrations/*.sql` for one-shot setup on a new Supabase project; regenerate it after every migration. Why: self-hosting setup in one step.
- Protected route guards await `authReady()` before reading `getUser()`. Why: on refresh the stored session is restored asynchronously.
- Money is integer paise end to end (`src/lib/money.ts`, SQL `public.paise`); charge amounts come from the database, never the browser. Why: no floating-point drift between screens, gateway and ledger.
- Gateway callbacks (return post, webhook) must pass signature checks and a server-to-server Pine Labs inquiry before `lock_escrow_payment` runs. Why: a leaked secret or replayed post alone cannot lock escrow.
- Translatable screen text goes through `src/lib/i18n.ts` (`useT`), with every key present in English and Tamil. Why: a test enforces complete translations.
