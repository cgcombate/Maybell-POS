# AGENTS.md — POS System Coding Rules

Read this file before modifying any code. Follow these rules strictly to avoid regressions, race conditions, and wasted tokens.

## 1. Tech Stack (Locked)
- **Framework:** Next.js (App Router) + TypeScript (`strict: true`)
- **Database & Auth:** Supabase (PostgreSQL + Auth + Realtime)
- **State Management:** `zustand` (for Cashier POS cart only)
- **Validation:** `zod` (all API inputs & form payloads)
- **Styling (Phase 2):** Tailwind CSS + `shadcn/ui` + `Recharts` (keep UI minimal/unstyled until UI phase)

## 2. Hard Architecture Rules (DO NOT VIOLATE)
1. **No Client-Side Stock Math:** NEVER read `quantity`, subtract in JS/TS, and `UPDATE`. All stock mutations (`sale`, `void`, `transfer_out`, `transfer_in`, `adjustment`) MUST call PostgreSQL RPC functions (`process_sale`, `dispatch_transfer`, `receive_transfer`, `adjust_stock`) defined in `SCHEMA.md`.
2. **Inventory Ledger is the Source of Truth:** Every stock change MUST insert a row into `inventory_ledger` inside the same database transaction as the `branch_inventory` update.
3. **Strict Role Separation:**
   - `admin`: Full access to all branches, inventory, transfers, users, and reports.
   - `cashier`: Restricted to their assigned `branch_id`. Can ONLY read products/branch stock, create sales, hold carts, and open/close their own cash shift.
   - Enforce permissions via Supabase RLS AND server-side checks in API routes / Server Actions.
4. **POS Cart Stays Client-Side:** Keep the active POS cart in `zustand` (`src/store/useCartStore.ts`). Do NOT hit the database on every item scan or quantity click. Only call the backend on product search and final checkout (`process_sale`).
5. **PIN Override for Sensitive Actions:** Voids, returns, and manual discounts > 0% require verifying an `admin` PIN via a server-side endpoint before executing.

## 3. Token-Saving Conventions
- **Do not rewrite entire files** when making small edits; output targeted diffs or only the modified functions.
- **Keep files small and modular:**
  - `src/lib/supabase/client.ts` (browser client)
  - `src/lib/supabase/server.ts` (server client)
  - `src/types/database.ts` (generated Supabase types — do not hand-write duplicates)
  - `src/actions/` (Server Actions grouped by domain: `inventory.ts`, `sales.ts`, `transfers.ts`, `shifts.ts`)
- **No premature UI polish:** During the backend/logic phase, build barebones functional pages/components to verify data flow. Styling happens later.
- **No mock data in production routes:** Always query Supabase directly. Use `supabase/seed.sql` for test data.

## 4. Definition of Done (Per Task)
- TypeScript compiles with zero errors (`npm run typecheck`).
- Zod validates all incoming payloads.
- Database mutations are atomic (RPC) and respect RLS.
- Edge cases handled: insufficient stock, duplicate barcode, invalid branch ID, unauthenticated access.