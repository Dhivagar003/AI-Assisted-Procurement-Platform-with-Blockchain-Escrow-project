**Delivery update** — Follow [the current practice walkthrough](TEST-PAYMENTS.md) for all local dispatch and handover steps. Earlier verification reports and routing notes are historical.

# Continuous nearest-partner dispatch — local Hardhat test payments

- After test escrow is locked, the vendor dispatches the order.
- Rank available partners by straight-line distance to the vendor pickup point.
  No maximum distance, district restriction, partner count or GPS accuracy cutoff
  applies to selection. Valid coordinates are estimates, including coarse GPS.
- Offer the job to one available partner for 30 minutes by default and minimum.
  Reject or explicit offline advances immediately. Timeout advances to the next
  candidate. One partner can accept; serialized claims reject competing attempts.
- Partners without a usable location receive individual offers after ranked
  partners. The order remains pending without a partner, and newly available
  partners can receive it hours or days later. Declined and timed-out partners
  cannot reclaim that same job.
- Dashboard polling (about every four seconds) refreshes online availability
  for three minutes. The current offer keeps its full response time even if a
  heartbeat or shared GPS reading ages. A new offer requires recent polling.
  Clearing GPS removes its distance without making the online partner ineligible.
- SQLite restores pending assignments on the same Hardhat instance. GPS sharing needs a new reading.
- Six-digit codes verify pickup and delivery in the demo. Location is optional. A late pickup returns to the queue. Transit deadlines are advisory.
- For the optional database queue and its separate location rules see FINAL-GUIDE.md.

## Run
Use the existing development Supabase .env and Start-Test-Payments.cmd.
Stop the old Vite instance before running this version. Keep a compatible
Hardhat node running for this edition. Finish earlier orders in their original app first. Open the printed URL in
separate browser profiles. On each delivery partner dashboard go online
and optionally share location in Job requests before dispatch.

## Verify
Run Verify-Storeverse.cmd. This includes the standalone priority tests,
local Solidity/checkout integration, embedded SQL, web tests, type-check
and build. See verification/results.txt for the actual results.
