# Storeverse practice checkout on Windows

For one automated run, double-click **Verify-Storeverse.cmd** first. It works without your accounts or a database connection. This page covers the optional signed-in demonstration.

## Prepare the website

1. Extract the complete ZIP into a new folder. Leave the original project and its data intact. Install Node.js 24 with npm and Bun. Use your own test Supabase project for the website.
2. On an empty development project run `database/storeverse_schema.sql` once. For a development project already using this exact schema, skip that file. In either case run `database/delivery-update.sql` in SQL Editor. It updates delivery assignment, confirmation and invoice verification. Back up existing data first. Do not run a reset script.
3. Copy `.env.example` to `.env` beside package.json. Fill the six Supabase fields using the development project, with the service role key only in the server setting. You can reuse a compatible development .env. Keep payment, AI and HYBRID_CONTRACT settings empty for this exercise. Never share the .env or upload it with your project.
4. For the dispute demo, provision three separate administrator accounts, enable authenticator MFA and put their three Supabase user IDs in `TEST_REVIEWERS`, separated by commas. Keep the order fixed throughout a session. See SELF_HOSTING.md for role assignment. Only these admins in an AAL2 session can vote. The ordinary release demo works without them.
5. Finish prior orders in the old app before upgrading. This version has a separate split contract. For a first installation the launcher can start a private local node. If you have an older network running, preserve any needed receipts and finish work there first. Starting a fresh node loses previous in-memory deployments. Versions predating the two-reviewer contract require a fresh test node. Double-click **Start-Test-Payments.cmd**. Keep both windows open. Use the Local URL printed by Vite, normally http://127.0.0.1:8091/ or the next free port. Use separate browser profiles on the same computer. Keep Hardhat on loopback, port 8545. Never fund its public test accounts with real assets.

The launcher disables the configured Plural and manual UPI options. Regular account and procurement changes still affect the selected development database. The special checkout uses a separate contract. Its payments leave the original invoice pending and the regular database ledger unchanged. Do not use that invoice for any actual payment. No sync worker is needed for the practice checkout.

## Delivery partner sign-in

Choose Delivery Partner when signing up. Use your name, mobile, email, password, vehicle type and vehicle number for a motor vehicle. Confirm your email if requested. On later visits use email, password and any enabled MFA. You can add a profile photo later. Existing test users can use the same accounts. For regular delivery offers use Go online. For the practice contract, go online and watch Job requests for a Hardhat offer.

## Show one successful release

1. **Manager** creates a request with a delivery pin at the actual demonstration location. A vendor responds, the manager selects the vendor, and that vendor creates a pending INR invoice. For old requests without a pin, use a new request.
2. **Manager** opens Invoices, chooses the invoice, opens Lock in escrow and selects Blockchain Test Payment. Lock test funds and complete the account check. One paise corresponds to one local test wei. A ₹24,600 deposit takes the simulated ₹1,00,000 allowance down to ₹75,400, with ₹24,600 held. Gas is reported separately.
3. **Delivery partner** opens Overview, chooses Go online and opens Job requests. Use separate browser profiles on the same computer and the same Local address for all roles.
4. **Vendor** opens Orders and delivery and chooses Dispatch test order in the test wallet. Fill in the vendor address under Profile and location before dispatch. The manager's request supplies the destination.
5. **Delivery partners** go online and open Job requests on the same local server. Dispatch reaches every available partner within a poll (about four seconds). No city, distance or response deadline applies. Reject hides the offer for that partner. The first successful acceptance wins. Unclaimed requests remain open for new arrivals. If everyone declines, a new eligible partner can still accept.
6. **Vendor → Tracking**. Expand the matching Tracking ID and show the pickup QR. The assigned partner opens Active delivery, uploads a photo or screenshot of that QR plus a separate photo of the goods and clicks Verify QR and save photo. The vendor shares the six-digit pickup OTP at collection. The partner enters it and confirms pickup. Share location from the active card to enable the live map. Keep that page open.
7. **Manager → Tracking**. Expand the same Tracking ID. At the destination show the delivery QR. The partner uploads this QR and a new photo of the goods. The manager compares the delivery with the listed items, checks both quantity and condition, then selects Approve and show delivery OTP. Withhold approval for discrepancies and use the existing dispute controls.
8. **Delivery partner** enters the manager's six-digit OTP and confirms delivery. The manager handles test payment release separately. Location permission is needed only for sharing or preview. Use different goods photos at pickup and delivery. A QR screenshot works on a single computer. Keep QR images and codes private. Do not use real personal data. Photos are stored locally without encryption. This demo checks the QR and records photo evidence, but cannot establish physical presence or verify the image contents.

9. **Manager** refreshes the test panel and releases the funds. The vendor receives the balance after the partner fee. The partner sees the fee in Earnings and payouts. **Auditor** opens Ledger to inspect the local transaction hashes, block numbers and gas. The regular workflow uses separate four-digit codes, the partner's last shared location and database rules.

## Show one dispute

Use a second pending invoice. Lock the test funds and choose Raise dispute. Each reviewer signs in separately with MFA and opens Admin → Support → Payments. Expand the corresponding test dispute. Two reviewers must choose the same outcome. A split vote leaves it open for the third reviewer. A confirmed refund restores the manager's test allowance. A vendor award credits the vendor. If the second vote succeeded but the final transaction failed, use Finalise for the approved outcome. A manager cannot approve a practice refund alone.

The three test signers run on the same local node. Production would need independent key custody and an agreed dispute process. The regular database workflow still applies its existing 24-hour rule when settlement runs. The local demo does not issue bank refunds.

## If the launcher is unavailable

After installing dependencies with the verifier, start `npm --prefix chain run node` from the project folder in one CMD window if port 8545 is free. In another CMD window in the project folder run

```cmd
set "STOREVERSE_PRACTICE_ONLY=1"
set "VITE_DELIVERY_DEMO=1"
set "STOREVERSE_TEST_PAYMENTS=1"
npm run dev -- --host 127.0.0.1 --port 8091
```

Use the printed local address. The practice screen only runs in local development. Close the server you started with Ctrl+C when finished. If you restart Hardhat, any previous regular bridge deployment must also be redeployed and synced as described in README.md.
