# React + Vite

## Public website

The landing page and the public `/privacy` and `/terms` pages share their contact information and footer in `src/components/PublicSite.jsx`. Update the WhatsApp number, support email, plan prices, and legal text when business details change. Add the legal entity, commercial registration, address, and social links once confirmed, and obtain legal review of the privacy policy and terms before publication.

The public `/demo` route is a separate, read-only preview using fictional in-memory data. It does not create a workspace or access the database; it is not the authenticated dashboard. Landing-page industry scenarios are illustrative and must not be presented as customer testimonials without verified permission.

`npm run build` prerenders the public SEO routes and blog articles in Arabic and English (`/en/`). Keep `src/seo/metadata.js`, the article routes and `public/sitemap.xml` in sync. The market switcher stores its selection locally; Egyptian invoices support configurable VAT but do not integrate with the Egyptian e-invoicing platform.

## Regional settings

Apply the complete `supabase/migrations/20261208000004_regional_settings.sql` migration before deploying the regional-settings UI. It updates organizations, snapshots invoice currency and country, protects against changing currency after financial activity, and updates purchase tax posting. Verify the migration on a backup or staging database first.

### Industry presets

New workspaces start with the standard chart and no catalog items. Owners and admins can preview and select industry accounts and items after setup or from Organization Settings; skipping leaves the catalog empty. The welcome prompt is remembered in the current browser until skipped or applied. Presets support Saudi and Egyptian indicative prices. New items use the organization's saved tax rate (normally 15% in Saudi Arabia and 14% in Egypt); review the tax treatment and prices for each item, particularly medical services. Existing records are never overwritten. Matching account or item names are skipped; accounts are added beneath the active revenue and expense root groups.

Applying a preset requires `supabase/migrations/20261216000017_industry_presets.sql` after the preceding migrations. The function runs as the caller with existing table permissions and RLS, checks owner/admin membership, and performs additions and the business-type update in one transaction. Preset applications for the same organization are serialized; simultaneous manual catalog edits still depend on the database's existing uniqueness constraints. Test permissions, RLS and tenant isolation on staging before deployment. As documented below, the connected development database has unsafe tenant-membership permissions; do not deploy migrations there until those permissions and privileged functions have been reviewed and secured. Without the migration, the wizard reports that applying presets is unavailable.

Tax rates are percentages from 0 to 100. New items inherit the organization's default; existing item tax rates remain unchanged. Currency changes are blocked after invoices, purchases, or journal entries exist. Amounts use two decimal places for all currencies, including KWD. Saudi invoices use the existing ZATCA TLV QR format; other invoices use a generic JSON invoice-data QR, not a country-specific regulatory format.

## Subscriptions and super admin

Apply `supabase/migrations/20261208000005_subscriptions_super_admin.sql` after the regional migration (test on a backup or staging database first). It adds `subscription_status`, `subscription_ends_at` and `subscription_period` to `organizations`, and is safe to re-run.

- Access is derived from dates (`getSubscriptionState` in `src/utils/subscription.js`, mirrored by `organization_has_active_access()` in SQL). When the trial or subscription end date passes, the organization is soft-locked: no data is deleted, the app shows a renewal screen, and database triggers reject inserts, updates and deletes from that organization's users until it is renewed.
- Super admins are listed in `public.platform_admins` (seeded with `yassein589@gmail.com`) and recognised only when the matching Supabase auth e-mail is **confirmed**. Keep e-mail confirmation enabled so nobody can register that address first. Only super admins (through `admin_list_organizations()` and `admin_extend_subscription()`) can change subscription fields; tenants cannot extend themselves through the API.
- Renewals add 30 or 365 days to the current end date (or to today if already expired) and set the status to `active`. Extending a trial adds 15 days to `trial_ends_at` and keeps the status `trial`. Every action is recorded in `subscription_audit_log`.
- SQL editor and service-role sessions (no `auth.uid()`) bypass the lock and field protection.

### Branch capacities

Apply `supabase/migrations/20261220000021_enforce_branch_limits.sql` after the preceding migrations and test on staging before deploying the updated UI. Do not apply it to the documented unsafe development database until membership permissions and privileged functions are secured.

`organizations.branch_limit` is the authoritative, positive integer capacity: Basic (49 SAR/month) = 1, Standard (99 SAR/month) = 5, Comprehensive (149 SAR/month) = 15, expandable by an administrator. New trial workspaces default to 15. Existing organizations receive `max(15, existing branch count)`; reapplying the migration preserves configured limits. Existing branches remain usable, even after a capacity reduction.

The existing subscription status/period describes access dates, not a paid pricing tier. After confirming a purchase or upgrade, a trusted platform administrator must configure capacity in the SQL editor (or through the service role), using the verified organization ID:

```sql
UPDATE public.organizations SET branch_limit = 5 WHERE id = '<verified-organization-uuid>';
```

Use 1 for Basic, 5 for Standard, 15 for Comprehensive/trial, or an agreed expanded capacity. Tenants cannot raise their own limits. Renewing access dates does not change capacity.

The branch trigger locks the organization row before counting **all** its branches and rejects inserts or organization reassignment at capacity with `BRANCH_LIMIT_REACHED`, including direct API and privileged writes. Existing RLS and subscription guards remain in force. `get_branch_usage()` returns the complete count only to active organization members. Branch management shows usage, disables creation while loading or at capacity, and links to support for upgrades; the assistant also checks usage before creating a cash account. The database remains authoritative if requests race. Failed branch inserts attempt cash-account cleanup and explicitly report cleanup failures. Initial onboarding receives the trial default and its first branch is protected by the same trigger.

Saudi pricing cards, comparison, FAQ and structured offers advertise branches, not POS terminals. Basic includes ZATCA Phase 1 (QR); Phase 2 integration is planned for Standard and Comprehensive. Support is available during official business hours, with no 15-minute response guarantee.

Validate these changes with `node --test tests/branchLimits.test.js tests/seo.test.js tests/subscription.test.js tests/branchIsolation.test.js` and `npm run build`.

## Smart invoice OCR and anomaly detection

Apply `supabase/migrations/20261208000007_invoice_ocr_anomalies.sql` after the earlier migrations (test on a backup or staging database first; it is safe to re-run). It adds `attachment_url` to `purchase_invoices` and `journal_entries` (plus `vendor_name` / `vendor_invoice_number` on `journal_entries` so expense vouchers can be checked for duplicates), the `anomaly_alerts` table with RLS, the `get_expense_baseline`, `record_anomaly_alerts` and `review_anomaly_alert` functions, a private `invoice-attachments` Storage bucket, and a `post_purchase_invoice` that also stores the attachment path (older 9-argument calls keep working).

- **Reading invoices:** on the Purchases and Expenses screens use "Scan / upload an invoice with AI (OCR)" (the camera button opens the phone camera; the second button picks an image or PDF). The file is sent to Gemini (`gemini-2.5-flash`) and the form is pre-filled for the accountant to review. If reading fails or no key is set, the file is still attached and the form can be filled manually.
- **Gemini key:** add it under Organization settings → "AI invoice reading". It is stored only in this browser's local storage (never in the database). `VITE_GEMINI_API_KEY` is honoured for both invoice reading and the assistant in development and production builds alike. A production environment key is embedded in the client bundle and visible to users, so use a restricted key, not a secret. The invoice image is sent to Google when reading; a server-side proxy (e.g. a Supabase Edge Function) is the safer long-term option.
- **Attachments:** stored in the private `invoice-attachments` bucket under `<org_id>/<year>/…`; `attachment_url` holds that path and is opened through a short-lived signed link. Members can upload and read their own organization's files only; nothing can be edited or deleted by users. Photos are downscaled to at most 2000 px (JPEG) before upload.
- **Checks on every save:** (1) duplicate invoice number for the same supplier (also flagged when another supplier already used the number); (2) net amount more than 25% above the average of the same expense account and branch over the last 3 months (needs at least 3 earlier entries); (3) printed net + tax differs from the printed total, and the total that will be posted differs from the printed total. Warnings must be acknowledged by pressing save a second time; they are then stored in `anomaly_alerts`. Everyone can see open alerts, only the organization owner can mark them reviewed or dismissed.

## Bank & POS reconciliation

Apply `supabase/migrations/20261208000006_bank_reconciliation.sql` (after the two migrations above). The screen is under Finance → "Bank & POS reconciliation".

- Upload an `.xlsx`, `.xls` or `.csv` statement; columns are detected automatically and can be re-mapped (date, description, credit/debit or a signed net amount, optional direction reversal). Text dates are read day-first (`dd/mm/yyyy`).
- Matching is one-to-one by exact amount within ±3 days (configurable). A deposit that is slightly *lower* than the recorded sale (up to the configured commission %, default 3%) is a commission difference. Withdrawals only match exactly. Bank deposits that batch several sales into one amount are not split automatically; match them manually or leave them pending.
- "Settle differences & post commissions" calls `post_bank_reconciliation()`, which in one transaction saves the session and items and posts one entry (Dr commission expense / Cr bank). Each journal line and each statement row can be reconciled only once (unique indexes), so re-uploading a statement never double-posts. Reconciled journal lines cannot be edited or deleted afterwards.
- Writes go through the function only; users can read their own organization's sessions (RLS). Expired subscriptions cannot post.

## Consolidated branch P&L

The authenticated dashboard's "Consolidated branch P&L" compares posted journal movements by entry date and branch. Revenue is credit less debit on revenue accounts; expenses are debit less credit on expense accounts under code 5, grouped by their highest available account below 5. Sales invoices, purchase invoices, and expense vouchers contribute through their posted entries only, avoiding double counting; documents without posted entries are not included. Unassigned or unavailable branches are shown separately when all branches are selected.

The report supports date and multi-branch filters, UTF-8 BOM CSV export and A4 printing. It reads pages of up to 30,000 records per query and reports an error instead of returning partial results if that limit is reached; choose a shorter period in that case.

## Smart assistant

The smart assistant answers common accounting and system-usage questions locally. It only proposes a service or item for an explicit add request or a short name with a price; questions are not treated as item names, including when the optional Gemini classifier is enabled. A proposed item is saved only after confirmation, including when its price is supplied in a follow-up. Unknown questions receive help options, and requests for financial figures still use the existing live report. Local tax and ZATCA explanations are general guidance, not a substitute for checking the applicable rules.

## Branch access and financial reports

After securing membership permissions and applying the preceding migrations, test `supabase/migrations/20261219000020_branch_isolation.sql` on staging before deployment. It restricts direct invoice, purchase, journal and reconciliation access to permitted branches, including relevant definer-function writes and reconciliation reads. Anonymous direct access to those tables is revoked; service-role operations and public invoice links continue to use their existing privileged paths. Review other tables, RPCs and Storage policies separately: this migration does not establish branch isolation for every feature or attachment.

Owners and admins can assign existing members to a branch under Organization Settings → Users and branch permissions. A null assignment permits all branches; owners and admins have access to all branches regardless of assignment. Deleting a branch with assigned members is blocked until they are reassigned. Database permissions change immediately; affected users should refresh their session to update the branch picker.
Unlinked legacy memberships are no longer automatically claimed on login; they require a trusted administrator to link them securely. The existing onboarding flow also requires a separately secured membership-provisioning mechanism when direct membership writes are revoked.

The financial summary, income statement and trial balance can be filtered by branch, with revenue, expense, output VAT and net profit recalculated from posted journal lines. The VAT return retains its own branch and quarter filters. A restricted user's reports and branch picker show only the assigned branch.

Finance has separate Account statement and General ledger screens. The statement selects one ledger account and shows its opening, running and closing balances for the selected dates and branch; it is not a customer or supplier subledger. The ledger can show one account or all accounts, with a separate running balance for each. Both use posted journal entries, respect branch access, load all result pages and can be exported as CSV or printed. Report and document printing uses an isolated print layout; sales receipts retain their 80 mm option and vouchers retain A5 as an alternative to A4.

## Manual journal deletion

After applying `supabase/migrations/20261217000019_manual_journal_deletion.sql`, owners and admins can delete unlinked posted manual journal entries. The database checks the displayed snapshot and bank reconciliation again, stores the entry and lines in an owner/admin-only audit table, and deletes both atomically. Invoice-linked and other automatic entries cannot be deleted here. Reports reload when opened. Existing direct journal-table grants and other privileged functions are not changed by this migration and must also be reviewed to prevent bypassing these controls.

Test the migration and permissions on staging after the preceding migrations. It refuses to install when API users can directly modify organization memberships; that check does not replace a full review of membership policies, privileged functions, tenant isolation and subscription protections. Do not apply it to the documented unsafe development database without that review.

## Purchase invoice register

The register loads all purchase pages and supports printable previews and register printing. Existing purchases store a single subtotal and description, not itemized lines; previews identify this limitation. Duplicating copies the stored supplier, branch, accounts, amount and description into a new form with a new date and blank invoice number. Duplication is blocked when the current tax rate would change the recorded VAT.

Owners and admins can edit or delete a posted purchase through `20261216000016_purchase_invoice_mutations.sql`. The database function updates the linked journal entry atomically, rejects changed or bank-reconciled records, and retains an audit snapshot. It preserves the recorded tax and attachment unless explicitly changed. The migration deliberately refuses to run while API roles can modify organization memberships; membership policies, privileged functions, and subscription protections must be reviewed and secured first. Until the migration is applied, the interface reports that purchase mutations are unavailable. Do not apply it to a database with development-wide access policies.

## Sales invoice deletion

Owners and admins can delete sales invoices and their matching posted journal entries after applying `supabase/migrations/20261217000018_sales_invoice_deletion.sql` in sequence. The transaction keeps an owner/admin-only audit snapshot, rejects stale, inconsistent, missing, duplicate, or bank-reconciled entries, and respects subscription write guards. Purchase deletion uses the existing purchase mutation transaction. Direct API deletion from both invoice tables is revoked; integrations must use the respective functions. Reports reload when opened; deleting a sales invoice also invalidates its public sharing link. Purchase attachments remain in private storage.

Test on staging first. The sales migration refuses to install while API roles can directly modify organization memberships; this check does not replace a review of membership policies, privileged functions, existing table permissions, subscription protections, and tenant isolation. Do not deploy on the documented unsafe development database before that review. Deletion is intended for test or unposted documents; consult applicable tax rules and prefer a credit note for submitted or linked invoices.

## Daily WhatsApp summary

Apply `supabase/migrations/20261216000013_daily_whatsapp_summary.sql` after the preceding migrations, testing first on a staging database. Settings are stored separately from the organization row so their phone numbers and delivery log are restricted by RLS to organization owners and admins. The feature is initially disabled. Owners and admins can preview today's data, send manually via WhatsApp, and save up to two Saudi or Egyptian mobile numbers, a message language and a send time.

- Sales are taken from invoices linked to posted entries; payment breakdowns use invoice totals including VAT and distinguish cash, card, transfer, installments, credit and other methods. Revenue and expense totals come from posted ledger lines and profit is revenue minus expenses, **not cash flow**. Manual revenue can therefore make accounting revenue differ from invoice sales. Unbalanced entries and inconsistent invoice totals cause an error rather than a partial summary. Unassigned movements are shown separately.
- The report groups by **journal entry date**. Current POS code derives that date from UTC; invoices created around local midnight may therefore appear on the neighboring accounting date. Historical records are not rewritten. Riyadh and Cairo time determine today's date and the scheduled minute; at 00:00 the summary covers the previous date, at other times it covers the current date. If Cairo advances past midnight for daylight saving, the 00:00 summary runs at the first local minute of the new day. Other countries are not supported.
- Manual delivery opens a `wa.me` link with the full multiline message; the user must confirm sending in WhatsApp. This shares the recipient number and financial summary with WhatsApp.

### Automatic delivery setup

Automatic delivery is **not active merely because the switch is enabled**. An administrator must complete the following:

1. Obtain user consent and an approved Meta WhatsApp Cloud API **body-only** template, with exactly one positional text parameter (`{{1}}`), no header, footer or buttons, and approved Arabic and English language variants under the same template name. The parameter contains the complete summary on one line (Meta template parameters cannot contain line breaks); the template supplies any fixed surrounding text. The parameter and complete expanded template must fit Meta's 32,768-character body-only limit. Delivery fails explicitly instead of truncating the summary.
2. Deploy the function with a recent Supabase CLI using `supabase functions deploy send-daily-whatsapp-summary --use-api --project-ref <project-ref>`. The `--use-api` option is required because the function shares aggregation code from `src/services`. `supabase/config.toml` disables JWT verification for this function only; it authenticates requests using the scheduler secret below instead.
3. Configure Supabase Edge Function secrets: `WHATSAPP_API_URL` (the HTTPS `graph.facebook.com/<version>/<phone-number-id>/messages` endpoint), `WHATSAPP_API_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE_AR`, `WHATSAPP_TEMPLATE_LANGUAGE_EN`, and a random `DAILY_SUMMARY_CRON_SECRET` of at least 32 characters. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Never put these secrets in the client or source control. The API endpoint must be the Meta Graph host; redirects are rejected.
4. Configure a trusted scheduler to POST to the deployed function **every minute**, with the secret in the `x-cron-secret` header. For Supabase Cron, enable `pg_cron`, `pg_net` and Vault, store the function URL and scheduler secret in Vault, then create the job below as a database administrator. Replace neither secret with a literal in the job text.

```sql
SELECT cron.schedule('daily-whatsapp-summary', '* * * * *', $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'daily_summary_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'daily_summary_cron_secret')
    ),
    body := '{}'::jsonb
  );
$$);
```

Monitor the HTTP response and function logs; scheduling the SQL call alone does not establish that delivery succeeded. The function runs only at the configured local minute and ignores expired subscriptions. A unique organization/date/recipient-slot claim prevents repeated scheduler invocations from resending. A network timeout, provider 5xx, or interrupted run has an **unknown** outcome; failed, unknown and stuck `sending` claims are not retried automatically, to avoid duplicates. Check Meta and the restricted delivery log before any operator-initiated retry. Provider acceptance (`sent`) is not proof of delivery or reading. Summary preparation and configuration failures return HTTP 500/503 and require scheduler monitoring. No message content, phone number or token is written to the delivery log.

## Invoice sharing via WhatsApp

The POS success panel, invoice list and receipt include a share button. A mobile number is normalized for Saudi Arabia or Egypt; if missing or invalid it can be entered without saving it. For unpaid or partially paid invoices, the sender must manually confirm the outstanding amount and due date for that message. They are **not saved or posted**; this application does not currently track partial settlements or invoice due dates. WhatsApp opens for the sender to confirm delivery. Sharing a link or message sends its contents to WhatsApp.

The customer-facing `/invoice/<token>` page requires no login. A token is created on first sharing and remains valid until an administrator revokes it or the invoice is deleted; the page reflects later invoice edits, not an immutable snapshot. Anyone with the link can see that invoice, so share it only with the intended recipient. Customer phone numbers and unrelated invoice fields are not returned by the public function. The Vercel configuration adds `no-store`, `no-referrer` and `noindex` headers; equivalent protections and an SPA fallback are required on other hosts. Older invoice QR codes may be reconstructed from current organization details and are labelled accordingly.

**Deployment is intentionally blocked on the currently connected database.** Before applying `supabase/migrations/20261216000014_invoice_whatsapp_sharing.sql`, apply the preceding migrations (including `20261213000008_branch_invoice_editing.sql`) and have a database administrator secure and test tenant isolation in staging. The current development policies grant broad invoice and membership access; this feature does not alter those existing permissions or repair onboarding. The migration fails before making changes unless RLS is enabled, anonymous direct invoice access is removed, and direct `anon`/`authenticated` membership writes and invoice truncation are denied. A restrictive authenticated invoice policy is then added, and the public `get_shared_invoice` function returns only a limited projection for the supplied token; there is no public table-reading policy.

These automated checks are **not a complete security audit**: administrators must also review all existing `SECURITY DEFINER` functions, grants and onboarding flows to ensure nobody can forge organization membership or bypass invoice isolation. Test two distinct tenants and anonymous access before release. Authorized members call `issue_invoice_share_token`; the database generates the random token. To revoke a compromised link, an administrator must clear that invoice's `share_token`; there is currently no revocation button. Do not deploy or distribute links until the prerequisite security review is complete.

## Fatoora Phase 2 backend and onboarding

The confirmed implementation scope is a backend **foundation**, not a complete certified signer. Existing POS issuance, the five-tag Phase 1 TLV QR and receipt printing are unchanged; Phase 2 submission is an explicit, separate operation. The Saudi seven-step wizard can request a real compliance CSID for one selected branch at a time. Choose sandbox, simulation or production, paste an externally generated **public PKCS#10 CSR** (PEM or Base64), and enter the portal's six-digit OTP. The selected EGS identifier supplies `common_name` and `serial_number` metadata; it must match the externally generated CSR/device identity. The CSR and OTP are sent to ZATCA, not saved in browser drafts. Never paste a private key: its generation, custody, CSR signing and subsequent invoice signing belong to a trusted server signer outside this foundation.

The `zatca-onboard` Edge Function verifies the bearer token with Supabase Auth, active owner/admin membership, branch ownership, Saudi country and subscription access. It calls `POST /compliance` with `OTP`, `Accept-Version: V2`, and `{ csr }` against the official developer-portal, simulation or core endpoint. Compliance request ID, CSID and secret are saved with the service role; only `{ status, egs_unit_id, environment }` returns to the browser. Issuance is **not** compliance verification or production activation. Definitively rejected OTP requests can be retried; concurrent requests and uncertain network outcomes require reconciliation instead of automatic re-issuance.

Apply `supabase/migrations/20261220000022_zatca_phase2_backend.sql` after the preceding migrations, including branch isolation. Deployment is **blocked on the documented unsafe connected database** until membership provisioning, tenant isolation, privileged functions and prior prerequisites are secured and reviewed. The migration rejects direct API membership-write privileges; this check is not a full security audit. Test on staging first. Credentials are stored in server-only columns, not encrypted by this migration; protect database backups and service-role credentials. Authenticated users have only column-level SELECT access to their permitted branch's status metadata. Neither secrets, raw responses, invoice XML nor signed artifacts are readable through their table grants.

Deploy both functions to the verified project with a recent Supabase CLI:

```sh
supabase functions deploy zatca-onboard --project-ref <verified-project-ref>
supabase functions deploy zatca-submit-invoice --project-ref <verified-project-ref>
```

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; never put the service role in a `VITE_` variable or the frontend. Gateway JWT verification is disabled for these two functions because each independently calls `auth.getUser(bearerToken)` before privileged operations. No scheduler secret, public certificate endpoint or anonymous submission is provided.

`zatca-submit-invoice` accepts only `{ invoice_id }`, verifies active membership and branch permissions, and uses the invoice's stored `items` JSON array. A service-only reservation RPC rechecks authorization under the invoice lock, selects its production-active EGS, and locks that EGS to allocate ICV/PIH. ICV crosses JSON as decimal text to preserve bigint precision. New units start at ICV 0 and PIH = Base64 of the raw SHA-256 digest of UTF-8 `"0"`. Repeat requests reuse the same log/UUID/ICV. An unresolved previous invoice blocks the next reservation; failed database transactions do not advance the counter.

The base UBL 2.1 draft includes supplier/buyer data, VAT totals, line items, UUID, ICV and PIH. It is **not** a validated ZATCA invoice: the trusted signer must complete mandatory national-address/buyer details, validate against ZATCA's XSD and business rules, calculate the canonical invoice hash with the required transforms, apply secp256k1 ECDSA/SHA-256 and XAdES, and add Phase 2 QR tags 6–9. Exempt/zero-rated tax categories and credit/debit notes are not implemented by this builder and fail explicitly. These limitations do not affect Phase 1 invoices.

Before submission, a trusted server operator must complete compliance checks and obtain the production CSID using ZATCA's onboarding process, then provision the production credentials and `production_active` status. Neither action is implemented by this foundation. A trusted signer validates that its signed XML/hash corresponds exactly to the reserved UUID/ICV/PIH and immutable invoice snapshot, then calls service-only `finalize_zatca_signature(p_log_id, p_signed_xml, p_invoice_hash)`. **That RPC trusts the caller's cryptographic validation; it does not implement or certify an XML signature verifier.** It atomically records the artifacts and advances PIH to the signed invoice's canonical hash. Never manually fabricate signing artifacts or mark a unit active to bypass these prerequisites.

Until artifacts exist, submission returns HTTP 202 with `status: pending` and `code: SIGNING_REQUIRED` and makes no Fatoora submission call. With trusted signed artifacts and a production-active unit, a one-time claim routes simplified/B2C invoices to `/invoices/reporting/single` and standard/B2B invoices to `/invoices/clearance/single`, using production CSID/secret Basic authentication and Base64 UTF-8 signed XML. Only explicit `REPORTED`/`CLEARED` responses count as acceptance; accepted invoices with warnings have `warning` status. Full responses remain in server-only logs. Timeouts, ambiguous responses or a failed result save are never automatically resent: reconcile them with the authority using the existing UUID/hash and a trusted operator before changing log state. A rejected, signed invoice still contributes its hash to the chain.

A Phase 2 reservation freezes its source invoice; share-token generation remains allowed, but edits and deletion are blocked to preserve the audit chain. Phase 1 invoices without logs remain editable under existing rules. Retry the same invoice after signer provisioning rather than allocating a new identity.

The wizard still saves only non-secret choices locally, scoped to the organization and membership. The previous guide remains preparation-only (its copied JSON is not a CSR and its checkboxes are not passing test results), and retains optional cloud draft persistence through `20261216000015_zatca_onboarding_drafts.sql`. OTPs, CSIDs and secrets are never stored in browser drafts.

Run `node --test tests/zatcaPhase2.test.js tests/zatcaOnboarding.test.js tests/invoiceWhatsApp.test.js`, `deno check supabase/functions/zatca-onboard/index.ts supabase/functions/zatca-submit-invoice/index.ts`, and `npm run build`. Tests use mocked Fatoora responses and local PostgreSQL; they do not issue real certificates or demonstrate regulatory acceptance. Verify real sandbox onboarding with a valid matching CSR/OTP before any production deployment. Official references: [Fatoora developer manual](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf) and [invoice specifications](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/E-Invoice-specifications.aspx).

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
