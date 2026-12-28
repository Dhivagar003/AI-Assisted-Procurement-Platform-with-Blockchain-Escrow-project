# Roadmap — Storeverse B2B procurement & escrow

## Import (this build)
- [x] Import uploaded project code, tests and database scripts
- [x] Recreate database on Lovable Cloud
- [x] Turn on email sign-in

## Master build tasks
- [x] T1 Pine Labs (Plural) escrow payments: server helper, server functions, webhook route, checkout dialog, lock_escrow_payment RPC, refunds on dispute
- [x] T2 Private file storage: documents / pod-photos / disputes buckets, storage policies, signed URLs (5 min), uploads store paths not base64
- [x] T3 Team accounts (Admin/Buyer/Viewer invites, tenant attach, permission checks) + support inbox (/admin/support)
- [x] T4 Hosting check, head() on every page, Brevo SMTP guide, money in integer paise, Tamil strings
- [x] T5 Tests: bunx vitest run, add rule tests

## Waiting on you
- [ ] Live Pine Labs test payment — needs Merchant ID, Access Code and Secure Secret
- [ ] Brevo SMTP — set in your own Supabase Auth settings when self-hosting (see DEPLOYMENT.md)

## Later
- [ ] SQL test suite (pgTAP) for every row-level security rule
- [ ] Scheduled jobs: nightly ledger anchoring, periodic trust scoring
- [ ] Sign in with Google (needs a choose-your-role step)
