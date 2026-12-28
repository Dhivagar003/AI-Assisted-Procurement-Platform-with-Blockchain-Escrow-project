# Storeverse audit update

## Existing installation on Windows

1. Extract the project into a new folder. Keep your old project. Use Node.js 24, npm and Bun. Run Verify-Storeverse.cmd to install the dependencies and run the isolated checks.
2. Copy your configured .env into the new Storeverse-Hybrid folder. Keep SUPABASE_SERVICE_ROLE_KEY on the server. Check that SUPABASE_URL and VITE_SUPABASE_URL refer to the same project.
3. Back up your project database. In Supabase SQL Editor, run database/audit-upgrade.sql once against the existing Tracking database. It adds triggers to the existing tables. Do not run the reset script. For a brand new project follow START-HERE.md first, including the existing delivery and operations SQL updates, then run the audit upgrade last.
4. Close the old Vite window using Ctrl+C and launch Start-Test-Payments.cmd from the new folder. Keep your compatible Hardhat instance running to retain its current state. Use the Local URL shown in the terminal.
5. Open Support Admin → System audit log (/admin/support?tab=audit) or Auditor → Audit log (/auditor?section=audit). The automated admin area stays account-specific.

## Check an order

- Use a fresh invoice. Lock test funds and dispatch. Let one available partner reject and another accept. Before collection, return the assignment and have another available partner accept.
- Scan the pickup QR and submit the photo. Enter the vendor code. Repeat the proof step at delivery and have the manager approve the quantity and condition. Enter the manager code, then release funds as manager. Use another test invoice for a dispute and two matching reviewer votes.
- Search the system log using the tracking ID, full invoice ID or displayed INV- prefix. Short prefixes can match multiple invoices. Expand a record to compare its reference, proof digest or transaction hash. Filter by UTC date, action or role. Entry times on screen use your device time. Exports use UTC and include all matching rows.
- The report refreshes every 30 seconds while open. The alerts button filters flagged events. Failed payments, failed refunds, disputes and rejected QR or photo submissions are flagged immediately. Three OTP failures or reassignment requests of the same kind from the same actor on a shipment within ten minutes trigger a flag. These are in-app review signals. No messages are sent externally.
- Select Verify cloud chain to check the complete database log. The local journal is checked when read. If it fails, the page displays a warning and disables export. Auditor actor IDs are masked. Audit exports include references and hashes. Keep exports private.

## Coverage and limits

Cloud rows and local test rows have separate sequence numbers and hash chains. Hardhat events stay on the local server in its Storeverse practice SQLite database and appear only in local test mode. Production deployments show the cloud log. The new triggers record future workflow changes. Old entries retain their original details and may lack searchable IDs. Legacy roles use the current account directory when available. The normal activity feed and structured workflow changes can both appear for one operation.

Local test proof digests cover the submitted image data URL. Cloud photo digests cover the stored photo field, which can be a reference. A hash alone cannot establish physical delivery. No raw OTPs, live coordinates or photos are copied into the new events. A successful blockchain transaction and its SQLite audit write are separate operations. Reconcile receipts if the local process stops during a payment. Hash verification checks the stored links and does not guarantee that no events were lost.

The report reads the available history on the server before filtering and returning 50 rows per page. Check resource usage for large deployments. Run the supplied checks and verify the two roles against your own Supabase project before using live records.
