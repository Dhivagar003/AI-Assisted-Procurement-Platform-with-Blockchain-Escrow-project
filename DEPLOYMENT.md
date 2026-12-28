# Deploying Storeverse to Vercel (with Brevo email and Pine Labs escrow)

Read `SELF_HOSTING.md` first to create the database. This guide covers going live.

## 1. Vercel

The build detects Vercel by itself and produces Vercel's output format (`.vercel/output`, Node.js 22 runtime,
streaming on). Checked with a Vercel-mode build: `/`, `/login`, `/manager/team` and `/admin/support` all return 200.

1. Push the repository to GitHub and click **Add New → Project** in Vercel. Pick the repository.
2. Framework preset: **Other**. Build command `bun run build` (or `npm run build`). Leave the output directory empty.
3. **Settings → Environment Variables**: add every value from `.env.example` (Production and Preview).
   - `VITE_*` values are baked into the browser bundle at build time, so redeploy after changing them.
   - `SUPABASE_SERVICE_ROLE_KEY` and `PLURAL_SECRET_KEY` are server-only. Never give them a `VITE_` prefix.
   - Set `APP_BASE_URL` to your production address (for example `https://storeverse.in`).
4. Deploy. Then in Supabase → **Authentication → URL Configuration**, set Site URL to the same address and add
   `https://YOUR-DOMAIN/**` and `https://*-YOUR-TEAM.vercel.app/**` to Redirect URLs.

### Language model on Vercel
Vercel cannot reach `http://localhost:11434` on your computer. Either:
- point `AI_API_URL` at an Ollama server reachable over HTTPS (a VPS, or a tunnel such as Cloudflare Tunnel) and set
  `AI_API_KEY` if you put a key in front of it, or
- leave `AI_API_URL` empty. Every AI feature then uses the built-in rules; nothing breaks.

## 2. Brevo transactional email (Supabase Auth SMTP)

Sign-up confirmations, team invitations and password resets are sent by Supabase Auth. Point it at Brevo:

1. In Brevo: **Senders, Domains & Dedicated IPs → Domains → Add a domain**, add your domain and publish the DKIM,
   SPF and DMARC records it shows at your DNS provider. Wait until it says **Authenticated**.
2. In Brevo: **SMTP & API → SMTP**, click **Generate a new SMTP key**. Copy it (shown once).
3. In Supabase: **Authentication → Emails → SMTP Settings → Enable custom SMTP**:

| Field | Value |
| --- | --- |
| Host | `smtp-relay.brevo.com` |
| Port | `587` |
| Encryption | TLS (STARTTLS on 587) |
| Username | the SMTP login shown on Brevo's SMTP page (your Brevo account email or the `xxxx@smtp-brevo.com` login) |
| Password | the SMTP key from step 2 |
| Sender email | `noreply@yourdomain.com` (must be on the authenticated domain) |
| Sender name | `Storeverse Notifications` |

4. **Authentication → Rate Limits**: raise "emails per hour" from Supabase's default to what your Brevo plan allows.
5. Send yourself a sign-up from the live site. If nothing arrives, check spam, then Brevo **Transactional → Logs**.

Only email is used for verification. Phone numbers are optional contact details; there is no SMS step.

## 3. Pine Labs (Plural) escrow payments

1. Get your **Merchant ID**, **Access Code** and **Secure Secret** from Pine Labs. Put them in
   `PLURAL_MERCHANT_ID`, `PLURAL_ACCESS_CODE`, `PLURAL_SECRET_KEY`, with `PLURAL_ENV=test` until Pine Labs approves you.
2. Ask Pine Labs to register these addresses for your merchant ID:
   - Return URL: `https://YOUR-DOMAIN/api/public/payments/plural/return`
   - Webhook URL: `https://YOUR-DOMAIN/api/public/payments/plural/webhook`
3. The app follows Pine Labs **Edge API v2.1** (`/api/v2/accept/payment`, inquiry and refund on the same host,
   HMAC-SHA256 over the hex secret). If your merchant account is on a different API version or host,
   set `PLURAL_API_BASE` and tell your developer — the request format may differ.
4. Test a full payment in `test` mode: approve an invoice with **Lock in escrow**, pay with a UAT card or UPI,
   and check the invoice shows "locked in escrow — waiting for dispatch". Then switch `PLURAL_ENV=prod`.

How money is protected:
- The amount is calculated in whole paise by the database (`start_invoice_payment`), never taken from the browser.
- A payment is only marked captured after the signed return post or webhook is verified **and** the gateway's own
  status inquiry agrees on the amount. Escrow is then locked by `lock_escrow_payment` and recorded on the ledger.
- Refunds for disputes decided in the buyer's favour are claimed once (`claim_refund`) so they cannot be sent twice.

### UPI fallback
With `ESCROW_UPI_VPA` set, buyers can also pay by scanning a UPI QR and entering the UTR reference. A support admin
matches it against the escrow bank statement in **Support desk → Payments** before the escrow locks.

## 4. Support admin accounts
Support admins cannot sign themselves up. Create the user in Supabase **Authentication → Users**, then run:
```sql
update public.user_roles set role = 'admin' where user_id = '<test-user-uuid>' returning user_id, role;
```
They sign in at `/login?role=admin` and land on `/admin/support`.

## 5. Before going live
```
bunx vitest run   # money, signatures, team roles, ledger and translation rules
bun run build
```
