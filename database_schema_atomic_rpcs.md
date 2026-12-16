# SCHEMA.md — PostgreSQL Schema, RPCs & RLS

Run these blocks in Supabase SQL Editor in order. This is the single source of truth for the database.

---

## Step 1: Enums & Core Tables

```sql
-- Enums
CREATE TYPE user_role AS ENUM ('admin', 'cashier');
CREATE TYPE ledger_reason AS ENUM ('sale', 'void', 'transfer_out', 'transfer_in', 'adjustment', 'initial');
CREATE TYPE transfer_status AS ENUM ('pending', 'in_transit', 'received', 'cancelled');
CREATE TYPE sale_status AS ENUM ('completed', 'voided', 'pending');
CREATE TYPE payment_method AS ENUM ('cash', 'card', 'ewallet', 'other');

-- 1. Branches (Main Warehouse + Retail Stores)
CREATE TABLE branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  is_warehouse BOOLEAN DEFAULT FALSE,
  address TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. User Profiles (extends auth.users)
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'cashier',
  branch_id UUID REFERENCES branches(id),
  pin_hash TEXT, -- Hashed 4-6 digit PIN for admin overrides
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Categories & Suppliers
CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  contact_info TEXT
);

-- 4. Products (Global Catalog)
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  barcode TEXT UNIQUE,
  name TEXT NOT NULL,
  category_id UUID REFERENCES categories(id),
  supplier_id UUID REFERENCES suppliers(id),
  unit TEXT NOT NULL DEFAULT 'pcs',
  cost_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  min_stock_level INT NOT NULL DEFAULT 5,
  image_url TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Branch Inventory (Current Stock per Branch)
CREATE TABLE branch_inventory (
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  quantity INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (branch_id, product_id)
);

-- 6. Inventory Ledger (Immutable Audit Trail)
CREATE TABLE inventory_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  product_id UUID NOT NULL REFERENCES products(id),
  delta INT NOT NULL, -- negative for deductions, positive for additions
  balance_after INT NOT NULL,
  reason ledger_reason NOT NULL,
  reference_id UUID, -- sale_id or transfer_id
  created_by UUID REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Cash Shifts
CREATE TABLE cash_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  cashier_id UUID NOT NULL REFERENCES profiles(id),
  opened_at TIMESTAMPTZ DEFAULT now(),
  closed_at TIMESTAMPTZ,
  starting_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
  expected_cash NUMERIC(12,2),
  counted_cash NUMERIC(12,2),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed'))
);

-- 8. Sales & Sale Items
CREATE TABLE sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no TEXT UNIQUE NOT NULL,
  branch_id UUID NOT NULL REFERENCES branches(id),
  cashier_id UUID NOT NULL REFERENCES profiles(id),
  shift_id UUID REFERENCES cash_shifts(id),
  subtotal NUMERIC(12,2) NOT NULL,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL,
  payment_method payment_method NOT NULL DEFAULT 'cash',
  amount_tendered NUMERIC(12,2),
  change_due NUMERIC(12,2),
  status sale_status NOT NULL DEFAULT 'completed',
  voided_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  cost_price NUMERIC(12,2) NOT NULL,
  line_total NUMERIC(12,2) NOT NULL
);

-- 9. Stock Transfers & Items
CREATE TABLE stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no TEXT UNIQUE NOT NULL,
  from_branch_id UUID NOT NULL REFERENCES branches(id),
  to_branch_id UUID NOT NULL REFERENCES branches(id),
  status transfer_status NOT NULL DEFAULT 'pending',
  created_by UUID REFERENCES profiles(id),
  received_by UUID REFERENCES profiles(id),
  dispatched_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);

CREATE TABLE stock_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  quantity INT NOT NULL CHECK (quantity > 0)
);
```

---

## Step 2: Performance Indexes

```sql
CREATE INDEX idx_products_barcode ON products(barcode);
CREATE INDEX idx_products_name ON products(name);
CREATE INDEX idx_ledger_branch_product ON inventory_ledger(branch_id, product_id, created_at DESC);
CREATE INDEX idx_sales_branch_date ON sales(branch_id, created_at DESC);
CREATE INDEX idx_transfers_status ON stock_transfers(status);
```

---

## Step 3: Atomic RPC Functions (Anti-Race-Condition)

```sql
-- 1. Process Sale Atomically
CREATE OR REPLACE FUNCTION process_sale(
  p_branch_id UUID,
  p_cashier_id UUID,
  p_shift_id UUID,
  p_receipt_no TEXT,
  p_payment_method payment_method,
  p_tax_amount NUMERIC,
  p_discount_amount NUMERIC,
  p_amount_tendered NUMERIC,
  p_items JSONB -- [{"product_id": "uuid", "quantity": 2, "unit_price": 100.00}]
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_sale_id UUID;
  v_item JSONB;
  v_prod_id UUID;
  v_qty INT;
  v_price NUMERIC;
  v_cost NUMERIC;
  v_curr_stock INT;
  v_subtotal NUMERIC := 0;
  v_total NUMERIC := 0;
BEGIN
  -- Compute subtotal
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_subtotal := v_subtotal + ((v_item->>'quantity')::INT * (v_item->>'unit_price')::NUMERIC);
  END LOOP;

  v_total := GREATEST(0, v_subtotal + p_tax_amount - p_discount_amount);

  -- Insert Sale Header
  INSERT INTO sales (
    receipt_no, branch_id, cashier_id, shift_id,
    subtotal, tax_amount, discount_amount, total_amount,
    payment_method, amount_tendered, change_due, status
  ) VALUES (
    p_receipt_no, p_branch_id, p_cashier_id, p_shift_id,
    v_subtotal, p_tax_amount, p_discount_amount, v_total,
    p_payment_method, p_amount_tendered,
    GREATEST(0, COALESCE(p_amount_tendered, v_total) - v_total),
    'completed'
  ) RETURNING id INTO v_sale_id;

  -- Lock & Deduct Stock per Item
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_prod_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'quantity')::INT;
    v_price := (v_item->>'unit_price')::NUMERIC;

    SELECT cost_price INTO v_cost FROM products WHERE id = v_prod_id;

    SELECT quantity INTO v_curr_stock
    FROM branch_inventory
    WHERE branch_id = p_branch_id AND product_id = v_prod_id
    FOR UPDATE;

    IF v_curr_stock IS NULL OR v_curr_stock < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_prod_id;
    END IF;

    UPDATE branch_inventory
    SET quantity = quantity - v_qty, updated_at = now()
    WHERE branch_id = p_branch_id AND product_id = v_prod_id;

    INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, cost_price, line_total)
    VALUES (v_sale_id, v_prod_id, v_qty, v_price, COALESCE(v_cost, 0), v_qty * v_price);

    INSERT INTO inventory_ledger (branch_id, product_id, delta, balance_after, reason, reference_id, created_by)
    VALUES (p_branch_id, v_prod_id, -v_qty, v_curr_stock - v_qty, 'sale', v_sale_id, p_cashier_id);
  END LOOP;

  RETURN v_sale_id;
END;
$$;

-- 2. Dispatch Stock Transfer (Deducts from Source -> In Transit)
CREATE OR REPLACE FUNCTION dispatch_transfer(p_transfer_id UUID, p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_transfer RECORD;
  v_item RECORD;
  v_curr_stock INT;
BEGIN
  SELECT * INTO v_transfer FROM stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF v_transfer.status <> 'pending' THEN
    RAISE EXCEPTION 'Transfer must be pending to dispatch';
  END IF;

  FOR v_item IN SELECT * FROM stock_transfer_items WHERE transfer_id = p_transfer_id LOOP
    SELECT quantity INTO v_curr_stock
    FROM branch_inventory
    WHERE branch_id = v_transfer.from_branch_id AND product_id = v_item.product_id
    FOR UPDATE;

    IF v_curr_stock IS NULL OR v_curr_stock < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient source stock for product %', v_item.product_id;
    END IF;

    UPDATE branch_inventory
    SET quantity = quantity - v_item.quantity, updated_at = now()
    WHERE branch_id = v_transfer.from_branch_id AND product_id = v_item.product_id;

    INSERT INTO inventory_ledger (branch_id, product_id, delta, balance_after, reason, reference_id, created_by)
    VALUES (v_transfer.from_branch_id, v_item.product_id, -v_item.quantity, v_curr_stock - v_item.quantity, 'transfer_out', p_transfer_id, p_user_id);
  END LOOP;

  UPDATE stock_transfers
  SET status = 'in_transit', dispatched_at = now()
  WHERE id = p_transfer_id;
END;
$$;

-- 3. Receive Stock Transfer (Adds to Destination -> Received)
CREATE OR REPLACE FUNCTION receive_transfer(p_transfer_id UUID, p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_transfer RECORD;
  v_item RECORD;
  v_new_stock INT;
BEGIN
  SELECT * INTO v_transfer FROM stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF v_transfer.status <> 'in_transit' THEN
    RAISE EXCEPTION 'Transfer must be in_transit to receive';
  END IF;

  FOR v_item IN SELECT * FROM stock_transfer_items WHERE transfer_id = p_transfer_id LOOP
    INSERT INTO branch_inventory (branch_id, product_id, quantity, updated_at)
    VALUES (v_transfer.to_branch_id, v_item.product_id, v_item.quantity, now())
    ON CONFLICT (branch_id, product_id)
    DO UPDATE SET quantity = branch_inventory.quantity + EXCLUDED.quantity, updated_at = now()
    RETURNING quantity INTO v_new_stock;

    INSERT INTO inventory_ledger (branch_id, product_id, delta, balance_after, reason, reference_id, created_by)
    VALUES (v_transfer.to_branch_id, v_item.product_id, v_item.quantity, v_new_stock, 'transfer_in', p_transfer_id, p_user_id);
  END LOOP;

  UPDATE stock_transfers
  SET status = 'received', received_by = p_user_id, received_at = now()
  WHERE id = p_transfer_id;
END;
$$;
```

---

## Step 4: Baseline Row-Level Security (RLS)

```sql
-- Helper function to get current user role
CREATE OR REPLACE FUNCTION get_user_role() RETURNS user_role AS $$
  SELECT role FROM profiles WHERE id = auth.uid();
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Enable RLS on key tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfers ENABLE ROW LEVEL SECURITY;

-- Profiles: Users read own; Admins manage all
CREATE POLICY "profiles_read" ON profiles FOR SELECT USING (id = auth.uid() OR get_user_role() = 'admin');
CREATE POLICY "profiles_admin_all" ON profiles FOR ALL USING (get_user_role() = 'admin');

-- Products: All authenticated read; Admins write
CREATE POLICY "products_read" ON products FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "products_admin_write" ON products FOR ALL USING (get_user_role() = 'admin');

-- Branch Inventory: Authenticated read; Admins write (Cashiers mutate only via RPC)
CREATE POLICY "inventory_read" ON branch_inventory FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "inventory_admin_write" ON branch_inventory FOR ALL USING (get_user_role() = 'admin');

-- Sales: Cashiers read own branch sales; Admins read all
CREATE POLICY "sales_read" ON sales FOR SELECT USING (
  get_user_role() = 'admin' OR cashier_id = auth.uid()
);

-- Transfers: Admin only
CREATE POLICY "transfers_admin_all" ON stock_transfers FOR ALL USING (get_user_role() = 'admin');
```