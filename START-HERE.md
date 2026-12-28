# My Wallet

Run Start-Test-Payments.cmd with the existing .env and open the Local URL. Sign in with your existing account and choose My Wallet from the sidebar. No new SQL update is required for wallets. If upgrading from before the audit edition, follow AUDIT-SETUP.md too.

- Manager owner → /manager/wallet shows the business test budget, escrow holds and refunds. The budget excludes network gas and is separate from the signer's ETH balance. Delegated team users cannot open the owner's wallet.
- Vendor → /sourcing?section=wallet shows vendor receipts. Pending totals are estimates until the contract records the delivery fee.
- Delivery partner → /delivery?section=wallet shows fees after confirmation and the credited balance after release.

Expand an invoice for transaction hashes. Each account uses its existing test address. No extra registration or wallet password is needed. This is a read-only test account view. Keep Hardhat running to preserve the current chain. Restarting a fresh chain resets test balances. Never send real money to these addresses. Hosted builds show a local-only notice.

**Audit update** — See [AUDIT-SETUP.md](AUDIT-SETUP.md) for the database update and audit workflow.

**Delivery update** — Follow [the current practice walkthrough](TEST-PAYMENTS.md) for all local dispatch and handover steps. Earlier verification reports and routing notes are historical.

**For the six-module update, open [DEVELOPMENT.md](DEVELOPMENT.md) first.**

# Storeverse Hybrid • Integrated delivery edition

**Read [FINAL-GUIDE.md](FINAL-GUIDE.md) first.** Finish old practice orders before switching contracts. Use a fresh test invoice in this version.

**One download, one automated check.** This is the full source project. Keep your old folder. Extract the ZIP into a new short path such as `D:\StoreverseReview`. Open the inner Storeverse-Hybrid folder.

1. Install Node.js 24 with npm and Bun if missing. The verification environment used Node 24.24.0 with existing dependencies. Internet access is needed for the first dependency install. There is no separate Java, Maven, PostgreSQL, MetaMask or Docker install for this check.
2. Double-click **Verify-Storeverse.cmd** before adding any credentials. It installs missing packages and runs the contracts, database workflow, web tests, TypeScript and production build. It prints gas usage and stops its own temporary Hardhat node on port 18545. The final success message is **PASS - all local checks completed**. From another operating system use `bun install --frozen-lockfile`, `npm --prefix chain ci`, `npm --prefix verification ci`, then `node scripts/verify.mjs`.
3. For the signed-in website, follow [TEST-PAYMENTS.md](TEST-PAYMENTS.md). Use a development Supabase project and apply [database/delivery-update.sql](database/delivery-update.sql) after the matching base schema. For a new empty project only, install database/storeverse_schema.sql first. Back up existing data. Do not reset the database. New invoices require matching price commitments. Use a new request with a pin if an old request has none.
4. Use **Start-Test-Payments.cmd** for the practice website. The launcher starts at port 8091 and allows Vite to choose the next free port. Read the Local address in the terminal. A test with port 8091 occupied returned the web manifest at 8092.

## Updating an existing delivery demo

Keep your previous folder. Stop the previous Vite window with Ctrl+C and leave the current local Hardhat window open if it is already running the reviewed delivery partner version. After rotating any previously shared Supabase secret, copy your updated local development .env beside package.json in this new folder and run **Start-Test-Payments.cmd**. Use the same printed Local URL in separate browser profiles for the vendor, manager and partner. One Vite server must serve all three roles.

No new SQL update is needed if you already applied database/delivery-update.sql. For regular automatic offers only, apply database/continuous-dispatch.sql. Old checkout deposits do not migrate.

## Test a delivery
Use a fresh practice invoice. Lock test funds, then dispatch from the vendor test wallet. Use separate browser profiles for all roles. The tracking tabs and proof checks below belong to the local Hardhat practice workflow. For regular Supabase broadcast, apply the updated database/continuous-dispatch.sql and database/operations.sql on a backed-up development database after delivery-update.sql. Regular jobs retain their existing handover and payment controls.

5. **Delivery partners** go online and open Job requests on the same local server. Dispatch reaches every available partner within a poll (about four seconds). No city, distance or response deadline applies. Reject hides the offer for that partner. The first successful acceptance wins. Unclaimed requests remain open for new arrivals. If everyone declines, a new eligible partner can still accept.
6. **Vendor → Tracking**. Expand the matching Tracking ID and show the pickup QR. The assigned partner opens Active delivery, uploads a photo or screenshot of that QR plus a separate photo of the goods and clicks Verify QR and save photo. The vendor shares the six-digit pickup OTP at collection. The partner enters it and confirms pickup. Share location from the active card to enable the live map. Keep that page open.
7. **Manager → Tracking**. Expand the same Tracking ID. At the destination show the delivery QR. The partner uploads this QR and a new photo of the goods. The manager compares the delivery with the listed items, checks both quantity and condition, then selects Approve and show delivery OTP. Withhold approval for discrepancies and use the existing dispute controls.
8. **Delivery partner** enters the manager's six-digit OTP and confirms delivery. The manager handles test payment release separately. Location permission is needed only for sharing or preview. Use different goods photos at pickup and delivery. A QR screenshot works on a single computer. Keep QR images and codes private. Do not use real personal data. Photos are stored locally without encryption. This demo checks the QR and records photo evidence, but cannot establish physical presence or verify the image contents.

## Delivery partner demo

Use **Start-Test-Payments.cmd** with your development Supabase settings. Open the printed Local URL, choose Delivery Partner and create an account. Existing partners can sign in directly. No additional database changes are required for the new form beyond the reviewed project's delivery-update.sql.

- The single form collects full name, Indian mobile number, email, password and vehicle type. Motor vehicles also need a registration number. A username is generated automatically. Add a photo later under My profile if desired.
- Complete email confirmation if requested. Normal sign-in and any enabled MFA still apply. The dashboard opens without document uploads, bank details, a selfie, location permission or shift selection.
- Press **Go online** to receive regular job offers. Existing users without vehicle details can add them in My profile. The demo vendor list lets you select an online partner by name without a map pin. Receiving offers does not mark a partner as document verified.
- Under **Active delivery**, share location for an assignment and use the vendor pickup code and manager delivery code as prompted. Regular database jobs still require location at handover. Stopping live tracking ends new updates. The database can retain the last reported position. Job photos for pickup and delivery remain separate from the optional profile photo.
- For Hardhat test orders, go online and open **Job requests**. After the vendor dispatches, the product, quantity and vendor appear automatically. Accept the offer and use the vendor pickup code first, then the manager handover code at the delivery pin. No job ID entry is needed. See [TEST-PAYMENTS.md](TEST-PAYMENTS.md) for details.
- Regular database jobs and practice jobs share the delivery dashboard. Only regular jobs use the database shipment, photo and earnings records. The practice flow uses local SQLite and test funds.
- Profile and Settings cover vehicle edits, optional photo and availability. Earnings, history, messages and account security remain accessible. Old document and bank records from earlier sessions are left untouched.
- The Windows launcher sets `VITE_DELIVERY_DEMO=1`. A plain dev start without this flag and a production build keep the full onboarding flow. Use a dedicated test database. Never connect the demo to live deliveries.

## What was checked

This version passed **208 automated tests** in the local Linux environment. The Windows wrappers and physical devices have not been run here. The developer check uses disposable data. Neither your original ZIP nor any hosted database was modified.

| Suite | Passed | What it covers |
| --- | ---: | --- |
| Web | 160 | React component tests, business logic, role guards, payment handling, ledger integrity and delivery registration, automatic dispatch inbox, pickup, GPS consent, availability and one checkout against a real local EVM with simulated login and database responses |
| Hardhat, restart and location | 37 | Contract, bridge, checkpoint, checkout, GPS, broadcast and handover checks |
| Operations | 6 | Settlement checks, mocked payout adapter, draft GST validation, unsigned transactions and mobile source parsing |
| Database | 5 | Actual schema and update in embedded PostgreSQL with simulated Supabase authentication, photo paths and location data, plus local Hardhat replay |

Use the current run transcript in [verification/results.txt](verification/results.txt) when reporting this version. Older paper counts and gas values belong to a different run.

## Feature checklist

| Requested feature | Local result | What remains |
| --- | --- | --- |
| Manager, vendor, delivery, admin and auditor dashboards | Five workspaces present. Route guards, role-specific actions and selected screens checked. | Walk through every dashboard with separate hosted accounts. |
| Purchase requests, vendor quotations and invoices | Request, response, selection, issue and ₹20,800 total passed. The database rejects an incorrect invoice commitment. | Check real business catalogues, document layouts and uploaded files. |
| Sealed bids | Commit, early reveal rejection, duplicate handling and verified reveal passed. | Confirm hosted deadline handling with separate vendors. |
| AI comparison | Existing comparison and scoring code retained. Rule tests run locally. | A live model response and recommendation quality have not been evaluated. |
| Manager and vendor wallets, escrow deposit, release and replay | Test balances, early release rejection, vendor receipt and duplicate prevention passed on Hardhat. | Wallets are synthetic. No bank balances or live payouts were verified. |
| Dispute and arbiter refund | Manager dispute, 2-of-3 decision, split vote, duplicate vote rejection, refund and vendor award exercised locally. | Three MFA-enabled admins are needed to rehearse the signed-in review screen. Production key custody is separate work. |
| Delivery confirmation | Hardhat test delivery uses separate QR, photo and OTP checks at each handover plus manager review. Regular database jobs keep location checks. | Try real GPS, photo uploads, expiry and permissions on devices. Existing unpinned requests need a new pinned request for the demo. |
| Hybrid INR and UPI | The upload already included Plural and manual UPI. Checked URI amounts, simulated references, admin acceptance, inquiry matching and database escrow. | Merchant sandbox callbacks, bank matching, actual refunds and vendor settlement remain unverified. No transfer was made. |
| Ledger, price records and integrity | Recomputed links, tested tampering, reconciled 10 SQL entries on Hardhat and replayed without double payment. Auditor output omits raw sealed prices and salts. | Verify a full hosted dataset and worker permissions. |
| MFA and step-up | Simulated a verified factor. AAL1 was rejected and AAL2 accepted. Unauthorized practice decisions were rejected. | Verify enrolment, password fallback, recovery and real authenticator sessions. Existing user MFA is optional. Reviewers need AAL2. |
| Public anchoring | Standalone LedgerAnchor.sol and unsigned data builder tested on Hardhat. | No network deployment or public receipt. |
| Trained models | Demand trend fitted at runtime, used only when it beats the last-week baseline over three validation weeks. Median and deviation price checks added. Synthetic tests passed. | Evaluate against representative historical orders before reporting accuracy. No external trained model is supplied. |
| GST e-invoicing | Invoice draft JSON with paise totals and a registration flag set to false. | Tax identifiers, portal schema, authorised submission, IRN and signed QR are unfinished. This draft cannot be filed. |
| Mobile app | Installable web app assets, manifest, icons and offline message added. No authenticated data is cached by the worker. | Check installation over HTTPS on real phones. No native APK or iOS build is included. |

## Two payment paths

**Practice checkout** uses a local test contract and the signed-in invoice for context. It never marks the invoice as paid in Supabase. The three voting signers are controlled by the test node. Test amounts and transaction data are visible there. Never put real money in those wallets.

**Regular hybrid workflow** records a captured payment or manually verified UPI reference in the private database. The bridge in [README.md](README.md) mirrors recorded events on Hardhat. Its existing arbiter follows the database outcome. The test advanced the dispute clock by 25 hours, confirmed one pending refund and verified the local contract refund. A pending refund is still a bank action to reconcile. Two-reviewer voting only applies to the separate practice contract.

## Gas and checkpoint evidence

Gas measures computation for a transaction. The sample in verification/results.txt reports the base contract's receipt gas for deployment, deposit, delivery, release, dispute and refund. The figures exclude separate authorization calls. They can change with the encoded data and compiler. They are neither a full workflow cost nor a rupee fee. The practice checkout displays its own receipt gas and test fee in wei.

For the optional checkpoint tool, run `node --env-file=../.env anchor.mjs` from the chain folder with development Supabase settings. It reads the database, verifies the hash chain and outputs just the latest height, hash and unsigned call data for LedgerAnchor.sol. It never signs, publishes or pays for transactions. A publisher would need a separately approved network and deployment.

## Before a real pilot

Use development accounts first. Compare the manager's release, delivery evidence and vendor receipt for one order. Repeat with a disputed order. Reconcile a provider sandbox payment and refund against the database, then test mobile location, MFA and access controls. Keep service keys on the server. Do not describe the local demo as live financial settlement or a completed GST integration.
