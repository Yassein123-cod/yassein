# React + Vite

## Regional settings

Apply the complete `supabase/migrations/20261208000004_regional_settings.sql` migration before deploying the regional-settings UI. It updates organizations, snapshots invoice currency and country, protects against changing currency after financial activity, and updates purchase tax posting. Verify the migration on a backup or staging database first.

Tax rates are percentages from 0 to 100. New items inherit the organization's default; existing item tax rates remain unchanged. Currency changes are blocked after invoices, purchases, or journal entries exist. Amounts use two decimal places for all currencies, including KWD. Saudi invoices use the existing ZATCA TLV QR format; other invoices use a generic JSON invoice-data QR, not a country-specific regulatory format.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
