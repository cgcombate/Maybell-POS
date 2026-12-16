# Maybell POS — Client Setup & Store Operations Guide

This guide walks you step-by-step through configuring your company data, branches, Administrator account, Cashier accounts, product catalog, opening inventory, and counter hardware so **Maybell POS** is ready for daily store operations.

---

## Setup Order Overview

1. Verify Supabase database migrations and Auth settings
2. Create your company **Branches** (Warehouse & Retail Stores)
3. Set up the first **Admin** account & change the Admin Override PIN
4. Create **Cashier** and additional **Admin** accounts in the POS web app
5. Add **Categories**, **Suppliers**, **Products**, and **Opening Stock**
6. **Transfer** stock from your warehouse to retail branches
7. Configure **80mm thermal receipt printer** & **barcode scanner** at the counter
8. Run a daily **Cash Shift** dry run

---

## Step 1: Verify Database & Auth Configuration

Before adding company data (if not already done by your developer):

1. Open your **Supabase Dashboard → SQL Editor** and ensure all migrations in `supabase/migrations/` have been run in order:
   - `0001_init.sql`
   - `0002_adjust_stock.sql`
   - `0003_pos_void_and_pin.sql`
   - `0004_dashboard_realtime.sql`
   - `0005_user_admin_tools.sql`
   - `0006_rls_hardening.sql`
2. Open **Supabase Dashboard → Authentication → URL Configuration**:
   - Set **Site URL** to your live app URL (e.g., `https://maybell-pos.vercel.app`).
   - Add `https://maybell-pos.vercel.app/**` to **Redirect URLs**.
3. Under **Authentication → Providers → Email** (or Sign In settings), turn **Allow new users to sign up** **OFF** so only admins can create staff accounts from inside the POS.

---

## Step 2: Set Up Company Branches (Warehouse & Stores)

Branches are stored in the `public.branches` table and are managed in **Supabase Dashboard** (either **Table Editor → `branches`** or **SQL Editor**).

Each branch needs:
- **`name`**: Display name (e.g. `Main Warehouse`, `SM North Branch`, `Makati Store`)
- **`code`**: Unique short code (e.g. `MAIN`, `SMN`, `MKT`)
- **`is_warehouse`**: `true` for central warehouse(s), `false` for retail store counters
- **`address`**: Branch address shown on printed 80mm customer receipts and transfer slips

### Option A: Using Supabase Table Editor
1. Go to **Supabase Dashboard → Table Editor → `branches`**.
2. Click **Insert row** for your warehouse and each retail branch.

### Option B: Using Supabase SQL Editor
```sql
insert into public.branches (name, code, is_warehouse, address)
values
  ('Main Warehouse', 'MAIN', true, '123 Warehouse Ave, Quezon City'),
  ('Main Store', 'STR1', false, '456 Rizal St, Makati City')
on conflict (code) do update
  set name = excluded.name,
      is_warehouse = excluded.is_warehouse,
      address = excluded.address;
```

> [!NOTE]
> If sample/test branches were seeded earlier (`BR1`, etc.) and have no real transactions yet, remove them after creating your real branches and reassigning staff.

---

## Step 3: Create the First Admin Account & Set Your Admin PIN

You need at least one **Admin** account in Supabase first so you can sign in to Maybell POS and manage everything else from the web UI.

1. In **Supabase Dashboard → Authentication → Users**, click **Add user → Create new user**:
   - Enter the store owner/manager's **Email** and **Password**.
   - Check **Auto Confirm User**.
   - Click **Create user** and copy the new user's **UUID** (`User UID`).
2. In **Supabase Dashboard → SQL Editor**, link their profile as `admin` (replace the UUID, name, and branch code):
   ```sql
   insert into public.profiles (id, full_name, role, branch_id, is_active)
   values (
     'PASTE-USER-UUID-HERE',
     'Store Owner Name',
     'admin',
     (select id from public.branches where code = 'MAIN'),
     true
   )
   on conflict (id) do update
     set full_name = excluded.full_name,
         role = 'admin',
         branch_id = excluded.branch_id,
         is_active = true;
   ```
3. Open your live Maybell POS URL (`/login`) and sign in with the Admin email and password. You will be redirected to **`/dashboard`**.
4. **Set Your Admin Override PIN:**
   - Click **Users** in the left sidebar (`/users`).
   - Click **`Update My Admin PIN`**.
   - Enter a private **4–6 digit numeric PIN** (used at the register to approve discounts and void sales) and save.

> [!IMPORTANT]
> If any test/seed accounts (`admin@maybell.local` with default PIN `1234`, or `cashier@maybell.local`) were created during setup, **change the PIN immediately** and **deactivate or delete** those test accounts in **`/users`** (and Supabase Auth) before going live.

---

## Step 4: Create Cashiers & Additional Staff (`/users`)

Once signed in as Admin, create all remaining staff accounts directly in the Maybell POS web app:

1. Go to **Users** in the left sidebar (`/users`).
2. Click **`Add Staff Member`**.
3. Fill in:
   - **Full name**: Staff member's display name (appears on receipts and shift reports)
   - **Email**: Login email for this staff member
   - **Temporary password**: At least 6 characters
   - **Role**:
     - **`cashier`**: Restricted strictly to `/pos` and their assigned branch. Cannot access `/dashboard`, `/inventory`, `/transfers`, `/users`, or `/reports`.
     - **`admin`**: Full access to all branches, inventory, transfers, users, and reports.
   - **Assigned Branch**: **Required for all cashiers.** Select the exact store branch where this cashier operates.
   - **Active account**: Checked (`true`).
4. Click **Create**.

### Managing Existing Staff
- Click **`Edit`** on any staff row to update their name, role, assigned branch, or uncheck **Active** to immediately block sign-in for a former employee without deleting historical sales/shift records.
- If a new **Admin** needs approval authority for register voids/discounts, have them sign in and set their own PIN via **`Users → Update My Admin PIN`**.

---

## Step 5: Set Up Categories, Suppliers, Products & Opening Stock (`/inventory`)

1. Go to **Inventory** in the left sidebar (`/inventory`).
2. **Add Categories & Suppliers:**
   - Click **`+ Category / Supplier`**.
   - Create your product categories (e.g., `Beverages`, `Snacks`, `Apparel`) and suppliers.
3. **Add Products:**
   - Click **`+ Product`** and fill in:
     - **Name**: Product title shown on POS & receipts
     - **SKU**: Unique internal code (e.g., `BEV-001`)
     - **Barcode**: EAN/UPC barcode (optional, enables USB barcode scanning)
     - **Category** & **Supplier**
     - **Unit**: e.g. `pcs`, `box`, `kg`, `btl`
     - **Min stock**: Low-stock alert threshold
     - **Cost price** (used for inventory valuation & margin reports) & **Selling price** (register price)
4. **Enter Opening Stock (Never edit database stock directly):**
   - Click **`Adjust Stock`** (top right, or on a specific product row).
   - Select the **Branch** (e.g., `Main Warehouse` or a store branch), **Product**, positive **Quantity change** (e.g., `+100`), **Reason** (e.g., `Initial stock`), and optional notes.
   - Every adjustment automatically updates `branch_inventory` and logs an entry in `inventory_ledger`.

> [!TIP]
> To remove a discontinued item from the active POS register without breaking past sales history, edit the product and **Archive** it.

---

## Step 6: Distribute Stock Between Branches (`/transfers`)

To move inventory from `Main Warehouse` to a retail store:

1. Go to **Stock Transfers** (`/transfers`).
2. Click **`New Transfer`**, choose **From Branch** (`Main Warehouse`), **To Branch** (e.g., `Main Store`), add product lines and quantities, and create the transfer (`pending`).
3. Click **`Dispatch`** when stock physically leaves the warehouse (`pending` → `in_transit`; deducts source branch stock).
4. Print the **Transfer Slip** if needed for the delivery driver.
5. Click **`Receive`** when the store confirms arrival (`in_transit` → `received`; adds destination branch stock).

---

## Step 7: Counter Hardware Setup (Printer & Barcode Scanner)

### 80mm Thermal Receipt Printer
When printing the first receipt at a store computer (Chrome or Edge):
1. Click **Print 80mm Receipt** in the receipt modal.
2. Expand **More settings**:
   - **Destination:** Your 80mm thermal printer
   - **Paper size:** `80mm` (or `80mm x 297mm` / `Roll Paper 80mm`)
   - **Margins:** `None`
   - **Scale:** `Default` (`100%`)
   - **Headers and footers:** **Unchecked**
3. Print once; the browser remembers these settings for future receipts.

### USB Barcode Scanner & Keyboard Shortcuts
- Configure your USB scanner to send an **`Enter` (`CR`) suffix** after each scan (default on most scanners).
- On `/pos`, the scan/search input auto-focuses when a shift opens. Scanning a barcode immediately adds 1 unit to the cart.
- Shortcuts: **`F2`** focuses the search/scan box; **`F9`** completes the sale.

---

## Step 8: Daily Store Operations Workflow

### Cashier Daily Shift (`/pos`)
1. **Sign In:** Cashier logs in at `/login` and is taken to `/pos` for their assigned branch.
2. **Open Shift:** Enter the **Starting Cash Float (₱)** in the drawer and click **Open Shift**.
3. **Ring Up Sales:**
   - Scan barcodes or search by SKU/name to add items.
   - Use **Hold Cart** / **Parked** chips to pause and resume a customer's order while serving another customer.
   - Manual **Discounts** require entering an **Admin PIN**.
   - Select **Payment** (`Cash`, `Card`, `E-Wallet`, `Other`). For cash, enter **Cash Tendered** to calculate change due, then click **Complete Sale (F9)**.
   - Print the **80mm Receipt** from the receipt dialog (or reprint anytime from **Recent Receipts**).
4. **Voiding a Mistake:** Open **Recent Receipts**, click **Void** on the receipt, enter a reason and an **Admin PIN**. Stock is automatically restored to the branch.
5. **Close Shift:** Click **Close Shift** in the top bar, count the physical cash in the drawer, enter **Counted Cash in Drawer (₱)**, and submit. The system displays **Expected Cash** (`starting float + completed cash sales`, excluding voids), **Counted Cash**, and **Variance**.

### Admin Daily Review (`/dashboard` & `/reports`)
- Monitor live branch revenue, top-selling products, and low-stock alerts on **`/dashboard`**.
- Open **`/reports`** to audit:
  - **Sales & Shift Reconciliation:** Verify each cashier's closed shift variance (`Balanced`, `Over`, or `Short`).
  - **Inventory Valuation:** Check branch cost value, retail value, and potential margin.
  - **Inventory Ledger Audit:** Trace every `sale`, `void`, `adjustment`, `transfer_out`, and `transfer_in` movement.
- Use **Export CSV** or browser print (`A4`) on `/reports` for accounting records.
