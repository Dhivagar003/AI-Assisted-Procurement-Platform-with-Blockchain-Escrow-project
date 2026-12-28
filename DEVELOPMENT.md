**Delivery update** — Follow [the current practice walkthrough](TEST-PAYMENTS.md) for all local dispatch and handover steps. Earlier verification reports and routing notes are historical.

# Storeverse • Six-module development build

## Windows start

1. Finish any existing local orders in the previous app. Leave the earlier folder intact. Stop its Vite server with Ctrl+C. Keep the compatible Integrated Hardhat session running to preserve its test balances.
2. Extract to a new short path. Inside Storeverse-Hybrid run **Verify-Storeverse.cmd** with Node 24, npm and Bun installed. This runs local tests and a web build without merchant or cloud credentials.
3. Copy the development .env beside package.json and launch **Start-Test-Payments.cmd**. Open its printed address in separate browser profiles. Use FINAL-GUIDE.md for the full practice sequence. Do not send real money. One application ZIP includes all five roles.
4. For a quick new demo sign in as admin, open Support → Payments → Evaluate procurement history, and select ops/example.json. The example is synthetic.
5. The practice contract and the regular database are separate. No new SQL is necessary for the Hardhat walkthrough. Optional modules below use a matching Supabase development project. Never run these scripts against an unfamiliar or live database.

## 1 • Payment operations

Existing Plural checkout and webhook handling, server inquiry, manual UPI reference review and dispute refund flow remain in src/lib/api/payment*. Practice mode disables these external payments. See the original deployment guide for merchant setup. The settlement commands below do not mark a payment paid in the application.

Run npm install --prefix ops. Supply a private, read-only staging DATABASE_URL with TLS. Use node ops/settlements.mjs to inspect the due-payment plan. The SQL joins invoices, escrow, payments and completed jobs. A changed fee, duplicate completed job or mismatched amount requires review. Verify approvals independently before any bank operation.

For the optional RazorpayX **test** payout adapter use synthetic records only. Set RZP_KEY (rzp_test_ prefix), RZP_SECRET and RZP_ACCOUNT in the operator environment. Provide an external private JSON mapping such as {"vendor-user-uuid":{"fund":"fa_example","contact":"cont_example","approved":true}} with each user mapped to their preapproved test fund account. Run node ops/settlements.mjs razorpay-test /private/path/accounts.json. This requests test payouts for all released rows due in that development database. The adapter checks active account and contact mapping, sends deterministic keys per payment and recipient, and checks each provider receipt. It cannot prove beneficiary ownership. A pending or mismatched result requires provider review. No automatic bank ledger update, recurring payout job or live credentials are included. Tests use mocked HTTP.

The optional operator sandbox gateway uses SANDBOX_BRIDGE (HTTPS origin) and SANDBOX_TOKEN. Implement the following JSON POST routes on your own test provider bridge before running node ops/settlements.mjs sandbox. The mock tests in ops/operations.test.mjs show the response contract.

| Path | Payload and response |
| --- | --- |
| /sandbox/verify | recipient UUID in, matching recipient and verified boolean out |
| /sandbox/transfer | key, recipient, paise, kind, currency in. Deduplicate by key. |
| /sandbox/refund | key, paise, kind, currency in. Resolve the original payment from the key. |
| /sandbox/inquiry | key in. Return key, recipient if applicable, paise, currency, unique reference and status succeeded after settlement. |
| /sandbox/einvoice | id, buyer, seller, totalPaise and lines with totalPaise. Return valid and reference. |

Use node ops/settlements.mjs gst /private/path/draft.json for sandbox validation. The draft helper checks structure and sums only. Live GST credentials, GSP schema mapping, IRN and signed QR issuance are outstanding. The bridge is an interface and needs an external implementation.

## 2 • Delivery worker and tracking

Back up the development database. On a new project only install database/storeverse_schema.sql. Apply database/delivery-update.sql, database/continuous-dispatch.sql and database/operations.sql in that order. Select Broadcast delivery request in Vendor → Orders and delivery on a regular open job. The worker polls every 15 seconds. It offers open jobs to every available approved partner and checks for new arrivals. No response deadline applies. No offer distance limit. Regular partner availability uses the saved online flag. The partner can return an automatic assignment before collection. Only the regular database flow requires location at handover. Practice OTP confirmation works without GPS.

Use npm install --prefix ops and run node ops/worker.mjs with a dedicated PostgreSQL login permitted to execute public.dispatch_worker(). For push it also needs usage on public, SELECT on push_devices and SELECT, UPDATE, DELETE on push_tasks with appropriate restricted RLS access. Protect that login. Keep DATABASE_URL out of browser builds. Check http://127.0.0.1:9055/ for health, last successful poll, open jobs and failure count. A service unit is included. Verify with one vendor and two approved partners, closing all dashboards between turns. Actual hosted scheduling has not been exercised.

Push is optional. Enable ENABLE_PUSH=1 on the worker. Supply VAPID_PUBLIC, VAPID_PRIVATE and VAPID_CONTACT (mailto address). Set the matching public VITE_VAPID_PUBLIC at web build time. In a production HTTPS build use Delivery → Overview → Enable notifications. Disable on shared devices before signing out. Messages are generic. Supported endpoints are Chrome FCM, Firefox and Apple. Mobile uses Expo push with optional EXPO_TOKEN. Retry stops after five sends. Provider acceptance does not prove device receipt.

The expanded Hardhat trip uses road distance and duration from OSRM, or Mapbox driving-traffic if VITE_MAPBOX_PUBLIC is set to a restricted public token. Updates require shared position and a known target. Routing providers receive coordinates. Traffic coverage varies. A failed route falls back to the labelled straight-line estimate. The native companion reports regular jobs to Supabase, never to the local checkout.

## 3 • Blockchain and account protection

Run node chain/prepare.mjs /private/path/transaction.json to generate unsigned deployment or vote data for review by an external signer. Supply numeric chainId, from, and kind LedgerAnchor or ReviewedCheckout. ReviewedCheckout needs members, an array of three separate reviewer addresses distinct from the deployer. For kind vote supply to, invoice (bytes32 hex) and toVendor (boolean). Inspect chain ID, sender, bytecode, signer roles, nonce and gas separately. No key is requested, no transaction is broadcast, and no public deployment or key vault has been configured. The two-of-three dispute contract still requires the owner to finalize. The private bridge continues using its original contract. Obtain an independent audit before considering real assets.

Backup-code redemption now consumes an unused code with a conditional database update. Factor removal errors are surfaced. The optional SQL sends an account notice on backup-code use and the third logged wrong handover in ten minutes. Test reset and reenrolment on disposable accounts. These alerts cover specific events only.

## 4 • Procurement evaluation

Admin → Support → Payments accepts 15 to 5,000 weekly JSON observations per item. Use consecutive integer week indices. The final 20% rounded up is held out for evaluation. A smoothed success frequency estimates on-time probability. The displayed vendor ranking weights that probability at 75% and relative cost at 25%. The Brier score evaluates probability errors. The demand baseline uses last week. A rolling trend replaces it only when historical validation improves. MAE measures mean absolute error in units. Price flags use median deviation and require human review. They do not establish fraud. This tool runs locally in the browser. It does not change bids, award contracts or persist a model. Validate with representative real records before using recommendations.

## 5 • Infrastructure

The GitHub Actions file requires the Storeverse-Hybrid directory to be the repository root. Push and pull request jobs verify the build. A manual main-branch run with deploy enabled targets storeverse-staging on Cloudflare. Configure a protected staging environment, Cloudflare secrets, public build variables and runtime Supabase secrets before using it. Keep server credentials outside the uploaded build. Configure DNS and HTTPS separately. The Node worker needs its own always-on host.

Linux backup example uses ops/backup.cron and PostgreSQL service configuration in a protected pg_service.conf. Set PGSERVICE and BACKUP_DIR. Run bash ops/backup.sh. For a recovery rehearsal, configure RESTORE_SERVICE with a restore_test_ prefix pointing to an isolated empty matching Supabase database, prepare matching auth users, roles, extensions and storage separately, then run bash ops/restore-test.sh /absolute/path/to/file.dump. The script checks the checksum and refuses a target with public.invoices. The dump covers the public schema only. Keep encrypted, access-controlled copies with retention and rehearse a recovery before relying on it. Cloud tasks, cron and database restore were not run here.

## 6 • Android and iOS delivery companion

The mobile directory is a separate Expo source application. Use test accounts and dev builds. In mobile run npm install, npx expo install --fix, and npx expo-doctor. Set EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, EXPO_PUBLIC_APP_URL (your HTTPS web origin) and EXPO_PUBLIC_PROJECT_ID for Expo push. Public variables must contain no privileged credentials. Choose your own package and bundle IDs. Configure push credentials for each platform. For local native builds use npm run android with Android Studio or npm run ios on macOS with Xcode. For signed preview builds configure an Expo project and use eas build --profile preview --platform android or ios.

The companion uses email and password, online status, offer responses, optional alerts, voluntary background tracking and return before collection. Use the website for MFA-protected actions, codes and photo upload. Web login is separate. The background task requests location only when explicitly started, ignores stale samples on the server, and stops on the next rejected or inactive assignment update. Mobile OS restrictions, network loss or force-quit can interrupt tracking. Check permission denial, device lock, battery saver, stops and completion on physical devices. No APK, IPA or device certification is included.

## Verification scope

See verification/results.txt. The suite uses a temporary Hardhat node, embedded PostgreSQL, synthetic records, mocked provider requests and React tests. It includes 25 simultaneous local inbox reads and 20 concurrent simulated payout attempts with a deduplicating provider. These are small regression scenarios. Native source parsing does not establish a native build. Run a multi-device user journey, provider sandbox reconciliation and recovery rehearsal before a pilot.
