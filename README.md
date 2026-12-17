# Go2clients Billing

Go2clients Billing is an internal invoice and estimate PDF generator. The existing React interface, Go2clients styling, precise INR and GST calculations, and selectable A4 PDF renderer run with a Cloudflare Worker and static assets.

## Local development and review

1. Install Node.js 22.12 or later and run `npm ci`.
2. In an interactive terminal, run `npm run auth:setup`. Enter your email address and a strong password, then confirm the password. The terminal hides both password entries.
3. Run `npm run dev`, open http://127.0.0.1:8787, and sign in. Wrangler uses loopback and retains local billing state in `.wrangler/state`.
4. Use **Logout** in the sidebar. An expired session returns you to the sign-in page. Sessions expire after 30 minutes without interaction or 12 hours from sign-in.

Windows stores credentials in `%LOCALAPPDATA%\Go2clients\Billing\.dev.vars`. Other systems use `$XDG_CONFIG_HOME/Go2clients/Billing/.dev.vars` or `~/.config/Go2clients/Billing/.dev.vars`. The file is outside the project and holds the email, a salted password verifier, and a random session secret. An unconfigured application denies access.

To change the email or password, or revoke all sessions, run `npm run auth:reset` and restart the local server. You can re-enter the same credentials when the goal is to revoke sessions. The command creates a new salt and session secret. Billing data stays in the existing local storage.

With the official brand images in Company Settings, run `npm run sample:pdfs` from a second interactive terminal. The command authenticates and writes marked examples to `sample-pdfs/` without allocating document numbers. Existing files are protected from replacement.

## Future production configuration

Prepare the production login from an interactive terminal with `npm run auth:prepare-production`. Enter the approved HTTPS hostname if known, the production email, and the production password twice. Both password entries are hidden. The command stages one JSON file locally and makes no Cloudflare requests. Use a distinct production password. The helper refuses to overwrite an existing file.

Windows stores the file at `%LOCALAPPDATA%\Go2clients\BillingProduction\go2clients-billing.secrets.json`. On other systems it is at `$XDG_CONFIG_HOME/Go2clients/BillingProduction/go2clients-billing.secrets.json` or `~/.config/Go2clients/BillingProduction/go2clients-billing.secrets.json`. The file contains the normalized email, a versioned PBKDF2-HMAC-SHA256 verifier with 600,000 iterations and a random 32-byte salt, and a separate random 32-byte session secret. When supplied, `APP_HOST` restricts the production Worker to that exact hostname. HTTPS is required even when the optional hostname is omitted. The local launcher reads its own credential file in `Go2clients/Billing`.

After explicit deployment approval, follow this order.

1. Confirm the target Cloudflare account, the HTTPS hostname, and a Workers plan suitable for PDF generation and authentication. Keep both R2 buckets private. [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
2. Build the frontend. Deploy the Worker and the secrets in the same approved operation using Wrangler's `deploy --secrets-file` option. This avoids creating a reachable version ahead of its credentials. The command below is for Windows PowerShell. [Cloudflare secrets documentation](https://developers.cloudflare.com/workers/configuration/secrets/#secrets-on-deploy)

   ```powershell
   npm run build
   if ($LASTEXITCODE -ne 0) { throw 'Production build failed' }
   $billingSecrets = Join-Path $env:LOCALAPPDATA 'Go2clients/BillingProduction/go2clients-billing.secrets.json'
   npx wrangler deploy --config wrangler.jsonc --secrets-file $billingSecrets
   ```

3. Verify the `v1` SQLite migration for `InvoiceIssuance` and the `v2` SQLite migration for `BillingAuth` in the deployment. Keep `workers.dev` and preview URLs disabled. Attach only the approved HTTPS hostname after the Worker and credential bindings are in place.
4. Verify sign-in and logout, private API responses before sign-in, and access to Company Settings. Check whether the production settings bucket already contains the approved branding and policies. Load them through Company Settings if needed. Check the suggested invoice and estimate numbers without issuing a document. A new state in financial year 2026–27 starts at `G2C/INV/2627/015` and `G2C/EST/2627/001`.
5. Remove the staged file after verifying the upload or retain it in your approved encrypted secret store. Keep it out of source control and shared folders.

For an existing Worker, `wrangler secret put` and `wrangler secret bulk` can deploy a new version. Use an approved deployment to rotate the bindings together, then verify that an old session fails and the new credentials work. Without a valid email, password verifier, and session secret, the application rejects login and denies protected routes and APIs. [Wrangler secret commands](https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret)

## What is stored

- **Invoice archive.** The original PDF at a key such as `invoices/2026-2027/G2C-INV-2627-001.pdf`. Its only custom metadata is invoice number, customer name, and invoice date. Archive search and dashboard counts scan metadata without fetching file contents. Period counts use the invoice date, so importing historical PDFs does not count them as newly generated. Preview, download, and print retrieve the original bytes. Standard PDFs place all default policies on page two.
- **Company configuration.** One private JSON object holds the company profile and the two processed PNGs. Another holds the current enabled and disabled policies. New documents use the current configuration.
- **Numbering.** The invoice form suggests the next available number and accepts edits in the same financial-year series. The 2026–27 series starts at 015. Other years roll over to 001, and each ends at 999. Opening, editing and previewing a form leave the sequence untouched. The SQLite-backed Durable Object keeps a temporary lock and PDF digests for the 24-hour retry window. It commits the chosen number and the year’s high-water mark after reading back the original PDF from R2. Manually issuing a higher serial leaves a gap in the automatic sequence. The archive and committed serials are the technical record of which numbers were used. A conditional R2 write prevents overwrites.
- **Temporary information.** Customer details, services and the entered advance amount live in the active document form only. Estimates use an editable financial-year sequence in the form G2C/EST/2627/001. Previewing leaves the sequence untouched. The first download or print finalizes the reference. The current form keeps that PDF in memory for repeat downloads and printing. The Durable Object stores only the finalized reference, sequence counter, and expiring request fingerprints and PDF digests for validated retries. Estimates are never written to the invoice archive. Conversion copies the active estimate into the invoice form and resets Advance Amount Received to zero. The CRM, payment history, estimate history, stored drafts, activity log, and financial analytics have been removed. D1 is unnecessary.

Advance Amount Received defaults to zero. Staff enter the amount actually paid, and the balance reflects that amount. The 50% advance policy appears in the terms. Invoice previews before issuance include the founder signature and a draft indicator. Drafts and sample PDFs use the clean review layout. Issuance archives, downloads and previews the same signed PDF with the required reverse-charge declaration and interstate Place of Supply. The software and digital service forms apply 18% GST for standard taxable domestic services, using the selected Place of Supply and the supplier’s Tamil Nadu GSTIN. New forms default to Tamil Nadu and the invoice issuance confirmation shows the selected state or territory. Service rates are before GST. Invoices use the payment terms in the document. The Billing Address remains independent of Place of Supply. Enter a recipient GSTIN when applicable. Use an accurate service name from the verified list for official issuance. The invoice prints the corresponding classification beneath the service name. Unmapped services can be previewed or estimated and require separate tax review before issuance. Indian mobile numbers use +91 XXXXX XXXXX in forms and new PDFs. Exports, SEZ, exempt supplies, reverse charge, and transactions requiring additional statutory recipient address particulars go through separate tax review. Issuance blocks unregistered invoices with a taxable value of ₹50,000 or more for that recipient-address review. [GST service classification notes](https://www.gstcouncil.gov.in/sites/default/files/2024-02/explanatory_notes_01oct19.pdf) [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html)

## Moving an existing archive

No prior hosted records or official image attachments were available in this workspace. The former backend is disconnected. If it contains business data, have the account holder inventory the existing invoice numbers and export final invoice PDFs from the legacy system before cutover. Retain the historical source according to your retention requirements. Export the original logo and signature and upload them through Company Settings. Review the existing policy text against the new Maintenance & Support policy before migrating a customised policy set.

Import only original issued PDFs and their three identification fields. Confirm each filename and tax-invoice number before migration. Use your private R2 S3 endpoint and authorised tools to write each original byte-for-byte under its financial-year key, with custom metadata keys `number`, `customer`, and `date` (ISO YYYY-MM-DD). Set the content type to `application/pdf` and use `If-None-Match: *` on each upload. Compare SHA-256 hashes before and after upload. The archive also recognises the previous application's wider `G2C/I/` references for retrieval. Set the sequence floors to the greatest number already allocated for each affected year before issuing in Cloudflare. A previously exhausted series requires a reviewed numbering change. Avoid running both issuance systems for the same series during cutover. [R2 archive import conditions](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)

## Checks

- `npm run lint` and `npm run typecheck` check source and both runtime environments.
- `npm run build` builds production frontend assets.
- `npm test` checks GST arithmetic, and PDF text and page layout. The PDF suite uses visibly synthetic test shapes for image layout, with temporary renders under `tmp/pdfs/`.
- `npm run test:auth` checks authentication, authorization, and session expiry in local workerd.
- `npm run test:cloudflare` runs the API in local workerd with SQLite Durable Object and R2 emulation. The tests use isolated credentials and inject two R2 outage cases.
- `npm run test:local-restart` exercises two Wrangler local server lifecycles on one isolated test state directory, with sample generation and byte-for-byte retrieval across restart. Run the build first.
- `npm run test:browser` uses desktop Chrome or Edge against local workerd and checks laptop, tablet, and mobile viewport widths. Run the build first. Set `BILLING_CHROME_PATH` for a differently installed browser. The print check compares the exact print-frame bytes with the archived download. A headed staging session is required to verify the native system print dialog.

Native print dialogs require manual browser verification.
