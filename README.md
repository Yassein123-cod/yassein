# React + Vite

## Regional settings

Apply the complete `supabase/migrations/20261208000004_regional_settings.sql` migration before deploying the regional-settings UI. It updates organizations, snapshots invoice currency and country, protects against changing currency after financial activity, and updates purchase tax posting. Verify the migration on a backup or staging database first.

Tax rates are percentages from 0 to 100. New items inherit the organization's default; existing item tax rates remain unchanged. Currency changes are blocked after invoices, purchases, or journal entries exist. Amounts use two decimal places for all currencies, including KWD. Saudi invoices use the existing ZATCA TLV QR format; other invoices use a generic JSON invoice-data QR, not a country-specific regulatory format.

## Subscriptions and super admin

Apply `supabase/migrations/20261208000005_subscriptions_super_admin.sql` after the regional migration (test on a backup or staging database first). It adds `subscription_status`, `subscription_ends_at` and `subscription_period` to `organizations`, and is safe to re-run.

- Access is derived from dates (`getSubscriptionState` in `src/utils/subscription.js`, mirrored by `organization_has_active_access()` in SQL). When the trial or subscription end date passes, the organization is soft-locked: no data is deleted, the app shows a renewal screen, and database triggers reject inserts, updates and deletes from that organization's users until it is renewed.
- Super admins are listed in `public.platform_admins` (seeded with `yassein589@gmail.com`) and recognised only when the matching Supabase auth e-mail is **confirmed**. Keep e-mail confirmation enabled so nobody can register that address first. Only super admins (through `admin_list_organizations()` and `admin_extend_subscription()`) can change subscription fields; tenants cannot extend themselves through the API.
- Renewals add 30 or 365 days to the current end date (or to today if already expired) and set the status to `active`. Extending a trial adds 15 days to `trial_ends_at` and keeps the status `trial`. Every action is recorded in `subscription_audit_log`.
- SQL editor and service-role sessions (no `auth.uid()`) bypass the lock and field protection.

## Bank & POS reconciliation

Apply `supabase/migrations/20261208000006_bank_reconciliation.sql` (after the two migrations above). The screen is under Finance → "Bank & POS reconciliation".

- Upload an `.xlsx`, `.xls` or `.csv` statement; columns are detected automatically and can be re-mapped (date, description, credit/debit or a signed net amount, optional direction reversal). Text dates are read day-first (`dd/mm/yyyy`).
- Matching is one-to-one by exact amount within ±3 days (configurable). A deposit that is slightly *lower* than the recorded sale (up to the configured commission %, default 3%) is a commission difference. Withdrawals only match exactly. Bank deposits that batch several sales into one amount are not split automatically; match them manually or leave them pending.
- "Settle differences & post commissions" calls `post_bank_reconciliation()`, which in one transaction saves the session and items and posts one entry (Dr commission expense / Cr bank). Each journal line and each statement row can be reconciled only once (unique indexes), so re-uploading a statement never double-posts. Reconciled journal lines cannot be edited or deleted afterwards.
- Writes go through the function only; users can read their own organization's sessions (RLS). Expired subscriptions cannot post.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
