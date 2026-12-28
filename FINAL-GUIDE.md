**Delivery update** — Follow [the current practice walkthrough](TEST-PAYMENTS.md) for all local dispatch and handover steps. Earlier verification reports and routing notes are historical.

For updated routing, optional worker and mobile features read [DEVELOPMENT.md](DEVELOPMENT.md).

# Storeverse Hybrid • Integrated delivery edition

## Windows quick start

1. Finish any pending practice payments in the old app and save your receipts. The new split contract uses a separate address. Prior deposits and active assignments do not migrate.
2. Stop the old Vite server with Ctrl+C. Extract into a fresh short folder. Keep your previous folder. Use Node 24 with npm and Bun. Double-click **Verify-Storeverse.cmd** once. Internet is needed to install dependencies.
3. Copy your development .env beside package.json. Keep the keys private. For initial Supabase setup read TEST-PAYMENTS.md. Existing installations with delivery-update.sql need no new SQL for the Hardhat demo.
4. Run **Start-Test-Payments.cmd**. Keep both terminal windows open. Use the same printed local URL for every role in separate browser profiles. Use a fresh invoice. HYBRID_CONTRACT is unnecessary for this checkout.
5. To enable optional automatic offers for regular database jobs, back up the matching development database and run database/continuous-dispatch.sql after database/delivery-update.sql. The vendor opens Orders and delivery, creates a job and selects Broadcast delivery request with step-up authentication. Use approved online partners. A counteroffer still requires vendor approval. An open vendor Orders page or online partner dashboard advances the queue every 15 seconds. For background scheduling also install database/operations.sql and run the worker in DEVELOPMENT.md. Regular jobs retain their separate four-digit code, location checks and payment rules.

## Eight modules and 24 delivery features

| Module | First feature | Second feature | Third feature |
| --- | --- | --- | --- |
| 1. Test payments | Partner wallet address | Daily, weekly and monthly earnings | Automatic vendor and partner split at release |
| 2. History | Partner trip history | Manager invoice activity | Vendor order activity |
| 3. Tracking | Shared position on a map | Remaining straight-line distance and ETA | Directions to pickup or destination |
| 4. Dispatch | Broadcast to online partners | First acceptance wins without a timer | Saved local jobs and optional database offer queue |
| 5. Status | In-app job alerts | Timestamped trip timeline | Delivery and payment updates |
| 6. Exceptions | Cancel dispatch before pickup | Manual reassignment before pickup | Dispute review and full refund |
| 7. Evidence | Pickup and delivery QR, photos and OTPs | Downloadable JSON receipt | Manager rating and comment |
| 8. Oversight | Admin monitoring | Auditor view with restricted details | Responsive trip cards and automated checks |

## Demonstrate one order

- Vendor saves a shop address and map pin. Manager creates a request with a destination pin. Vendor submits a quotation and issues an invoice once selected. Manager locks test funds.
5. **Delivery partners** go online and open Job requests on the same local server. Dispatch reaches every available partner within a poll (about four seconds). No city, distance or response deadline applies. Reject hides the offer for that partner. The first successful acceptance wins. Unclaimed requests remain open for new arrivals. If everyone declines, a new eligible partner can still accept.
6. **Vendor → Tracking**. Expand the matching Tracking ID and show the pickup QR. The assigned partner opens Active delivery, uploads a photo or screenshot of that QR plus a separate photo of the goods and clicks Verify QR and save photo. The vendor shares the six-digit pickup OTP at collection. The partner enters it and confirms pickup. Share location from the active card to enable the live map. Keep that page open.
7. **Manager → Tracking**. Expand the same Tracking ID. At the destination show the delivery QR. The partner uploads this QR and a new photo of the goods. The manager compares the delivery with the listed items, checks both quantity and condition, then selects Approve and show delivery OTP. Withhold approval for discrepancies and use the existing dispute controls.
8. **Delivery partner** enters the manager's six-digit OTP and confirms delivery. The manager handles test payment release separately. Location permission is needed only for sharing or preview. Use different goods photos at pickup and delivery. A QR screenshot works on a single computer. Keep QR images and codes private. Do not use real personal data. Photos are stored locally without encryption. This demo checks the QR and records photo evidence, but cannot establish physical presence or verify the image contents.

- Confirmation opens Trip history. **Awaiting manager release** means the manager should check the goods and release the test payment from the invoice. A ₹9,370 total including ₹100 delivery credits ₹9,270 to the vendor and ₹100 to the partner. The partner can check Earnings and payouts. A refund returns the full test amount to the manager. No bank account changes.
- Open the trip for a receipt or manager rating. The auditor can inspect the timeline and transaction hashes in Ledger. Only contract payments and confirmations have blockchain evidence. Photos, ratings and local timeline entries are stored off-chain.
- Before collection, cancellation ends dispatch and leaves funds held. Redispatch or raise a dispute for review. Reassignment invalidates the previous pickup code. There is no automatic pickup expiry. After collection a late delivery stays with its assigned partner.

## Test limits and privacy

Use fictitious details. One local Vite server and one test database per operating system account are intended. Trip details, proof images and pending codes are stored unencrypted under ~/.storeverse-practice in SQLite. A Vite restart restores assignments if the same Hardhat session remains running. Starting a fresh chain archives earlier trips and resets practice funds. SQLite updates and blockchain transactions are separate writes. After an interrupted transaction check the contract receipt before retrying.

Live partner positions stay in memory and disappear from the trip after up to one minute without updates. GPS can be coarse. When road routing is unavailable the fallback assumes 30 km/h and excludes traffic. Maps and route requests can share coordinates with external map services. Directions open Google Maps. In-app updates need an open screen. The optional companion and push service use regular Supabase jobs.

Local verification uses a disposable chain, embedded PostgreSQL and simulated authentication and coordinates. Hosted Supabase, real devices, Windows launchers, route services and live payments require separate validation. See verification/results.txt for the run and START-HERE.md for wider project limitations.
