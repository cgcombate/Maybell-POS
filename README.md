# Maybell POS

A multi-branch Point-of-Sale (POS) and inventory management web application built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS**, **Zustand**, **Zod**, **Recharts**, and **Supabase** (PostgreSQL + Auth + Realtime).

---

## Key Capabilities

### Role-Based Access (`src/proxy.ts` + Server Checks + RLS)
- **Admin (`/dashboard`, `/inventory`, `/transfers`, `/users`, `/reports`, `/settings`):**
  - **Dashboard (`/dashboard`):** Live-refreshing KPIs (Net Revenue, Completed Transactions, Average Ticket, Voided Sales, Low-Stock SKUs, Open Transfers), daily sales trend chart, branch/payment breakdown, low-stock alerts, top-selling products, and recent transactions with branch & date-range filters (`Today`, `7 Days`, `30 Days`).
  - **Inventory (`/inventory`):** Global product catalog, categories, suppliers, per-branch stock visibility, product archiving, and atomic stock adjustments (`adjust_stock` RPC) with immutable ledger history.
  - **Stock Transfers (`/transfers`):** Inter-branch warehouse-to-store and store-to-store transfers (`pending` → `in_transit` → `received` / `cancelled`) backed by `dispatch_transfer` and `receive_transfer` RPCs, plus printable A4 transfer slips.
  - **Users (`/users`):** Staff directory, creating/editing admin and cashier accounts (`SUPABASE_SERVICE_ROLE_KEY`), branch assignments, account activation/deactivation (deactivation also bans the Supabase Auth user), and self-service Admin Override PIN updates (`update_admin_pin` RPC).
  - **Reports (`/reports`):** Sales & Shift Cash Reconciliation (expected vs. counted cash & variance), Inventory Valuation by Branch (cost, retail, potential margin), Inventory Ledger Audit, printable A4 reports, and CSV export.
  - **Settings (`/settings`):** Branch management, read-only database overview, and an Admin-PIN-guarded Danger Zone reset:
    - **`transactions_only` ("Reset transactions"):** Clears sales, sale items, stock transfers, inventory ledger, cash shifts, and branch stock counts; keeps branches, staff logins, and products. Requires the exact phrase `RESET TRANSACTIONS` and the current Admin PIN.
    - **`transactions_and_products` ("Reset full store"):** Clears everything in the transaction reset plus the entire product catalog; keeps only branches and staff logins. Requires the exact phrase `RESET FULL STORE` and the current Admin PIN.
- **Cashier (`/pos`):**
  - **Shift Gate:** Requires opening a cash shift with a starting float before ringing up sales, and reconciles expected vs. counted cash on shift close.
  - **POS Register:** Client-side Zustand cart (`src/store/pos-cart.ts`) with localStorage persistence, hold/park & resume carts, USB barcode scanner auto-add (`Enter`), keyboard shortcuts (`F2` search focus, `F9` checkout), read-only sister-branch stock lookup, and Cash/Card/E-Wallet/Other payment support.
  - **Admin PIN Overrides:** Server-verified 4–6 digit Admin PIN (`verify_admin_pin` RPC) required for manual discounts (verified inside `process_sale`), sale voids (`void_sale` RPC, which atomically restores branch stock), and store resets. Five consecutive wrong PIN attempts lock the caller out for 15 minutes; a valid PIN resets the counter.
  - **80mm Thermal Receipts:** Print-ready `80mm` receipt layout (`@media print` hides all browser UI chrome).

---

## Architecture & Security Guarantees

1. **No Client-Side Stock Math:** All stock mutations (`process_sale`, `void_sale`, `adjust_stock`, `dispatch_transfer`, `receive_transfer`) execute inside atomic `SECURITY DEFINER` PostgreSQL RPCs with `FOR UPDATE` row locks.
2. **Direct `branch_inventory` Writes Blocked:** Row-Level Security (`0006_rls_hardening.sql`) drops direct write policies on `branch_inventory` so neither `cashier` nor `admin` can `INSERT`, `UPDATE`, or `DELETE` stock rows directly via PostgREST.
3. **Authoritative Pricing & Shift Integrity:** `process_sale` ignores client-supplied `unit_price`, reads active product `selling_price` from the database, forces `tax_amount = 0`, and requires an open shift owned by the calling cashier (or operated by an active admin) for the matching branch. Direct cashier `UPDATE` on `cash_shifts` is blocked; shifts close atomically via the `close_cash_shift` RPC.
4. **Immutable Audit Trail:** Every stock change writes a corresponding row to `inventory_ledger` inside the same database transaction.
5. **Strict Role Separation:** Enforced across Next.js 16 Proxy (`src/proxy.ts`), Server Layout/Action guards (`requireAdmin`, `getCurrentProfile`), and Supabase RLS policies. Deactivated accounts (`profiles.is_active = false`) are rejected/signed out with "Your account has been deactivated." and are banned in Supabase Auth.

---

## Tech Stack

- **Framework:** Next.js `16.5.2` (App Router, Turbopack), React `19.3.1`, TypeScript `5` (`strict: true`)
- **Database & Auth:** Supabase (`@supabase/supabase-js`, `@supabase/ssr`)
- **State & Validation:** `zustand` (POS cart), `zod` (all action & form inputs)
- **UI & Charts:** Tailwind CSS `v4`, `lucide-react`, `recharts`
- **Testing:** Node native test scripts (`scripts/verify-day*.ts`) + Playwright E2E (`scripts/e2e-day*.mjs`)

---

## Project Structure

```text
├── src/
│   ├── proxy.ts                  # Next.js 16 session refresh & role/route guard
│   ├── actions/                  # Server Actions (auth, inventory, sales, shifts, transfers, users)
│   ├── app/
│   │   ├── (auth)/login/         # Sign-in page
│   │   ├── (admin)/              # Admin shell & dashboard, inventory, transfers, users, reports, settings
│   │   └── (cashier)/pos/        # Cashier POS register, shift gate & 80mm receipt print layout
│   ├── components/ui/            # Reusable UI primitives
│   ├── lib/
│   │   ├── queries/              # Dashboard & report aggregation queries
│   │   ├── supabase/             # Browser, server, and proxy session Supabase clients
│   │   └── validators/           # Zod validation schemas
│   ├── store/pos-cart.ts         # Zustand POS cart + parked carts store
│   └── types/                    # Generated Supabase types & domain types
├── supabase/
│   ├── migrations/               # 0001_init.sql through 0008_security_hardening_v2.sql
│   └── seed.sql                  # Optional sample seed data for dev/testing
├── scripts/                      # Database verification & Playwright E2E scripts
├── instruction.md                # Client onboarding & store setup manual
└── DEPLOYMENT.md                 # Production deployment & counter hardware guide
```

---

## Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure `.env.local`:**
   Copy `.env.example` to `.env.local` and fill in your Supabase credentials:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   ```
   For running automated test scripts locally, also add `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`, `TEST_CASHIER_EMAIL`, and `TEST_CASHIER_PASSWORD` (optional `TEST_ADMIN_PIN`; seeded test admin PIN defaults to `1234` in verification scripts).

3. **Apply Database Migrations:**
   Execute the files in `supabase/migrations/` in exact numeric order (`0001_init.sql`, `0002_adjust_stock.sql`, `0003_pos_void_and_pin.sql`, `0004_dashboard_realtime.sql`, `0005_user_admin_tools.sql`, `0006_rls_hardening.sql`, `0007_admin_data_management.sql`, `0008_security_hardening_v2.sql`) in the Supabase SQL Editor. Migration `0008` is idempotent and adds PIN attempt throttling, authoritative sale pricing, atomic `close_cash_shift`, and removal of cashier `cash_shifts` updates.

4. **Run the dev server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Verification & Checks

```bash
npm run typecheck
npm run lint
npm run build

# Live Supabase RLS & security audit
node --env-file=.env.local scripts/verify-day7-security.ts

# Day 9 hardening checks (shift UPDATE block, price tampering, discount PIN, lockout)
node --env-file=.env.local scripts/verify-day9-hardening.ts

# Full store shift Playwright E2E (add --watch for headed slow-motion view)
node scripts/e2e-day7-full-store.mjs

# Responsive layout & route audit
node scripts/e2e-responsiveness.mjs
```

---

## Documentation

- **[instruction.md](./instruction.md)** — Client guide for setting up company branches, admin/cashier accounts, Admin PIN, products, stock, and daily store operations.
- **[DEPLOYMENT.md](./DEPLOYMENT.md)** — Vercel deployment, environment variables, Supabase Auth URLs, and 80mm thermal printer configuration.
