# React + Vite

## Public website

The landing page and the public `/privacy` and `/terms` pages share their contact information and footer in `src/components/PublicSite.jsx`. Update the WhatsApp number, support email, plan prices, and legal text when business details change. Add the legal entity, commercial registration, address, and social links once confirmed, and obtain legal review of the privacy policy and terms before publication.

The public `/demo` route is a separate, read-only preview using fictional in-memory data. It does not create a workspace or access the database; it is not the authenticated dashboard. Landing-page industry scenarios are illustrative and must not be presented as customer testimonials without verified permission.

`npm run build` prerenders the public SEO routes in Arabic and English (`/en/`); the three blog articles are Arabic-only. Keep `src/seo/metadata.js`, the article routes and `public/sitemap.xml` in sync. The market switcher stores its selection locally; Egyptian invoices support configurable VAT but do not integrate with the Egyptian e-invoicing platform.

## Regional settings

Apply the complete `supabase/migrations/20261208000004_regional_settings.sql` migration before deploying the regional-settings UI. It updates organizations, snapshots invoice currency and country, protects against changing currency after financial activity, and updates purchase tax posting. Verify the migration on a backup or staging database first.

Tax rates are percentages from 0 to 100. New items inherit the organization's default; existing item tax rates remain unchanged. Currency changes are blocked after invoices, purchases, or journal entries exist. Amounts use two decimal places for all currencies, including KWD. Saudi invoices use the existing ZATCA TLV QR format; other invoices use a generic JSON invoice-data QR, not a country-specific regulatory format.

## Subscriptions and super admin

Apply `supabase/migrations/20261208000005_subscriptions_super_admin.sql` after the regional migration (test on a backup or staging database first). It adds `subscription_status`, `subscription_ends_at` and `subscription_period` to `organizations`, and is safe to re-run.

- Access is derived from dates (`getSubscriptionState` in `src/utils/subscription.js`, mirrored by `organization_has_active_access()` in SQL). When the trial or subscription end date passes, the organization is soft-locked: no data is deleted, the app shows a renewal screen, and database triggers reject inserts, updates and deletes from that organization's users until it is renewed.
- Super admins are listed in `public.platform_admins` (seeded with `yassein589@gmail.com`) and recognised only when the matching Supabase auth e-mail is **confirmed**. Keep e-mail confirmation enabled so nobody can register that address first. Only super admins (through `admin_list_organizations()` and `admin_extend_subscription()`) can change subscription fields; tenants cannot extend themselves through the API.
- Renewals add 30 or 365 days to the current end date (or to today if already expired) and set the status to `active`. Extending a trial adds 15 days to `trial_ends_at` and keeps the status `trial`. Every action is recorded in `subscription_audit_log`.
- SQL editor and service-role sessions (no `auth.uid()`) bypass the lock and field protection.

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

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
