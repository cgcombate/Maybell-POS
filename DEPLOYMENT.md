# Maybell POS — Production Deployment & Store Handover Guide

This guide covers deploying **Maybell POS** to Vercel, configuring Supabase for production, setting up 80mm thermal receipt printers at store counters, and onboarding real branches and staff.

---

## 1. Supabase Database & Migrations

Before deploying the web app, ensure your production Supabase project has all SQL migrations applied in exact order via the **Supabase SQL Editor** (or `supabase db push`):

1. `supabase/migrations/0001_init.sql` — Core tables, indexes, atomic RPCs, and baseline RLS
2. `supabase/migrations/0002_adjust_stock.sql` — Atomic `adjust_stock` RPC
3. `supabase/migrations/0003_pos_void_and_pin.sql` — Admin PIN hashing (`verify_admin_pin`), `void_sale` RPC, and cashier shift policies
4. `supabase/migrations/0004_dashboard_realtime.sql` — Supabase Realtime publication for `sales`, `branch_inventory`, and `stock_transfers`
5. `supabase/migrations/0005_user_admin_tools.sql` — Self-service `update_admin_pin` RPC
6. `supabase/migrations/0006_rls_hardening.sql` — Blocks direct PostgREST `INSERT`/`UPDATE`/`DELETE` on `branch_inventory` so all stock changes flow through atomic RPCs
7. `supabase/migrations/0007_admin_data_management.sql` — `safe_delete_product` / `safe_delete_branch` history guards and the guarded Admin-PIN `admin_reset_store_data` RPC
8. `supabase/migrations/0008_security_hardening_v2.sql` — PIN attempt throttling (`pin_verification_attempts`, 5 failures → 15-minute lockout), authoritative pricing and open-shift checks in `process_sale`, Admin-PIN-verified `void_sale` and `admin_reset_store_data`, atomic `close_cash_shift` RPC, and removal of the cashier `cash_shifts` UPDATE policy

> [!IMPORTANT]
> Do **not** run `supabase/seed.sql` in production if you are setting up live store data from scratch. Create real branches and staff accounts during onboarding instead.
>
> Migration `0008_security_hardening_v2.sql` is idempotent and can be re-run safely in the Supabase SQL Editor. Validate the deployment with `node --env-file=.env.local scripts/verify-day9-hardening.ts` after applying it.

---

## 2. Vercel Environment Variables

In your Vercel project (**Settings → Environment Variables**), configure the following for **Production** (and **Preview** if using staging branches):

| Variable | Visibility | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Your Supabase Project URL (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Your Supabase `anon` / `publishable` key (enforces RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Your Supabase `service_role` key. Used only on the server for staff creation/listing and Auth ban/unban on `/users`, branch/overview receipt lookups, and `/settings`. **Never** prefix with `NEXT_PUBLIC_`. |

Do **not** add `TEST_ADMIN_*`, `TEST_CASHIER_*`, or local-only verification helpers to Vercel production.

> [!NOTE]
> Deactivating a staff account on `/users` sets `profiles.is_active = false` and bans the Supabase Auth user (`ban_duration = 876000h`); reactivating lifts the ban. If the Auth update fails, the profile change is rolled back and an error is shown. Deactivated users are also signed out and shown `"Your account has been deactivated."` by the proxy and sign-in action.

---

## 3. Supabase Auth URL & Redirect Setup

In your **Supabase Dashboard → Authentication → URL Configuration**:

1. **Site URL:** Set to your production Vercel domain, e.g.:
   ```text
   https://pos.yourdomain.com
   ```
2. **Redirect URLs:** Add your production URLs (and preview wildcard if applicable):
   ```text
   https://pos.yourdomain.com/**
   https://*.vercel.app/**
   ```
3. **Email Auth Settings:** Under **Authentication → Providers → Email**, keep email/password enabled. Because staff accounts are created by admins via `/users` (`email_confirm: true`), public sign-up can be disabled (**Authentication → Sign In / Providers → Allow new users to sign up: OFF**).

---

## 4. Counter Hardware Setup (80mm Thermal Receipt Printers & Scanners)

Maybell POS formats receipts at an exact `80mm` width (`@page { size: 80mm auto; margin: 0; }`) and hides all browser UI chrome during printing.

### Browser Print Dialog Settings (Chrome / Edge at the Counter)
When printing the first receipt at each register, open **More settings** in the system/browser print dialog and configure:
- **Destination:** Select your 80mm thermal receipt printer (e.g. Epson TM-T82 / Xprinter / Star TSP100).
- **Paper size:** `80mm` (or `80mm x 297mm` / `Roll Paper 80mm` depending on the printer driver).
- **Margins:** `None`.
- **Scale:** `Default` (`100%`).
- **Options → Headers and footers:** **Unchecked** (prevents URLs, timestamps, and page numbers from printing on the receipt).
- **Options → Background graphics:** Optional (receipts use crisp black-on-white monospace text).

> [!TIP]
> Chrome/Edge remembers these per-printer settings on the counter PC after the first print. For one-click silent printing on dedicated Windows counters, launch Chrome/Edge with `--kiosk-printing`.

### USB Barcode Scanners
- Most USB barcode scanners act as HID keyboards and end each scan with an `Enter` keystroke (`CR`/`LF`), which automatically adds the scanned SKU/barcode to the POS cart.
- **Keyboard shortcuts:**
  - `F2` — Focus/select the barcode & product search box.
  - `F9` — Complete sale (when no modal dialog is open).

---

## 5. First-Time Store Onboarding Checklist

Complete these steps immediately after your first production deployment:

- [ ] **1. Create the initial Admin account:**
  - In Supabase Dashboard → **Authentication → Users → Add user**, create the store owner's account (mark **Auto Confirm User**).
  - Insert/update their row in `public.profiles` with `role = 'admin'`, `is_active = true`, and a temporary `admin_pin_hash` if needed, OR sign in and set the Admin PIN on `/users`.
- [ ] **2. Change the default `1234` Admin PIN (Critical):**
  - If any seeded/test admin account exists with the default `1234` override PIN, sign in as that admin, open **`/users`**, click **`Update My Admin PIN`**, and set a private 4–6 digit numeric PIN.
  - Disable or delete any test/seed accounts (`admin@maybell.local`, `cashier@maybell.local`) before opening the store.
- [ ] **3. Create real branches (Warehouse & Retail Stores):**
  - Add your real warehouse and retail store branches in `public.branches` (set `is_warehouse = true` for the main warehouse and assign unique short branch `code` values).
- [ ] **4. Add staff accounts (`/users`):**
  - Use **`Add Staff Member`** on `/users` to create cashier and manager/admin logins, assigning each cashier to their store `branch_id`.
- [ ] **5. Load catalog & opening inventory (`/inventory` & `/transfers`):**
  - Create categories, suppliers, and products on `/inventory`.
  - Record opening stock counts using **Adjust Stock** (never edit `branch_inventory` manually—every stock movement is recorded in `inventory_ledger`).
  - Use **`Stock Transfers`** (`/transfers`) to dispatch stock from the warehouse and receive it at retail branches.
- [ ] **6. Review `/settings` reset scopes (Danger Zone):**
  - Open **`/settings`** to manage branches and review the read-only database overview. The Admin-PIN-guarded Danger Zone offers two strictly scoped reset operations, each requiring the exact typed confirmation phrase:
    - **`transactions_only` (`RESET TRANSACTIONS`):** Clears sales, sale items, stock transfers, inventory ledger, cash shifts, and branch inventory counts; keeps branches, staff logins, and products.
    - **`transactions_and_products` (`RESET FULL STORE`):** Clears the transaction data plus the entire product catalog; keeps only branches and staff logins.
  - Never run either reset against a live store unless you intend to erase that data; take a Supabase database backup first.
- [ ] **7. Run a counter dry run:**
  - Open a test shift on `/pos`, print a test `80mm` receipt to verify printer alignment, void the test sale using the new Admin PIN, and close the shift (closed atomically via `close_cash_shift`, which records expected cash, counted cash, variance, and optional notes). Confirm the closed shift appears under **`Reports → Sales & Shift Reconciliation → Cash Shifts Audit`**.
- [ ] **8. Confirm hardening controls:**
  - Verify a cashier cannot directly update `cash_shifts` via PostgREST, client-tampered `unit_price` values are ignored (the database charges `products.selling_price`), discounts without a valid Admin PIN are rejected, and five wrong Admin PIN attempts lock the account for 15 minutes. `node --env-file=.env.local scripts/verify-day9-hardening.ts` automates checks 1–3 (it requires `SUPABASE_SERVICE_ROLE_KEY` locally only to clean up test PIN attempt rows).
