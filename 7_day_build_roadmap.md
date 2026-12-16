# ROADMAP.md — 7-Day Vertical-Slice Plan (Backend & Core Logic First)

Build strictly in this order. Complete and test each slice before moving to the next. **Keep UI barebones until Day 6–7.**

## Day 1: Foundation, Auth & Database
- [ ] Run `SETUP.md` and apply `SCHEMA.md` to Supabase.
- [ ] Seed 2 branches (`Main Warehouse`, `Branch 1`), 1 `admin`, 1 `cashier`, and 10 sample products.
- [ ] Implement Supabase SSR auth middleware (`src/middleware.ts`):
  - Redirect unauthenticated users to `/login`.
  - Block `cashier` from `/dashboard`, `/inventory`, `/transfers`, `/users`, `/reports`.
- [ ] Generate `src/types/database.ts`.

## Day 2: Inventory & Product Management (Admin)
- [ ] Server Actions (`src/actions/inventory.ts`): Create/Edit/Deactivate product, list products with branch stock counts.
- [ ] Implement `adjust_stock` RPC + Server Action (for initial stock, damaged, or lost items).
- [ ] Low-stock query (`quantity <= min_stock_level`).

## Day 3: Cashier POS Engine & Shifts
- [ ] `src/store/useCartStore.ts` (Zustand): add item, increment/decrement, remove, hold/park cart, compute subtotal/tax/discount/total.
- [ ] `src/actions/shifts.ts`: Open shift (starting cash) & Close shift (reconcile expected vs. counted cash).
- [ ] `src/actions/sales.ts`: Product search (by barcode/SKU/name) + `completeSale` calling `process_sale` RPC.
- [ ] Admin PIN verification action for voiding a sale (`void_sale` RPC).

## Day 4: Stock Transfer Module (Admin)
- [ ] `src/actions/transfers.ts`: Create pending transfer, `dispatch_transfer` RPC, `receive_transfer` RPC, cancel pending transfer.
- [ ] Verify ledger entries (`transfer_out` and `transfer_in`) match stock balances across both branches.

## Day 5: Admin Dashboard Queries & Reports
- [ ] Dashboard KPI queries (with branch filter + date range):
  - Today / 7-day / 30-day sales totals & order counts.
  - Top-selling products & low-stock alerts.
  - Total inventory valuation (`SUM(quantity * cost_price)`).
- [ ] Subscribe to Supabase Realtime on `sales` and `branch_inventory` for live dashboard updates.
- [ ] CSV export helper for Sales & Inventory reports.

## Day 6–7: UI Polish & Hardware Integration (Later Phase)
- [ ] Apply Tailwind + `shadcn/ui` + `Recharts` matching the reference mockups.
- [ ] Add `80mm` thermal receipt print layout (`@media print`).
- [ ] Test USB barcode scanner auto-focus + keyboard shortcuts (`F2` search, `F9` checkout).