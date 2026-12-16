-- 0001_init.sql
-- Maybell POS — initial schema, atomic RPCs, RLS.
-- Source of truth: database_schema_atomic_rpcs.md (SCHEMA.md).
-- Run order: enums -> tables -> indexes -> helpers -> RPCs -> RLS -> grants.

create extension if not exists pgcrypto;

-- ============================================================
-- Step 1: Enums & Core Tables
-- ============================================================

create type public.user_role as enum ('admin', 'cashier');
create type public.ledger_reason as enum ('sale', 'void', 'transfer_out', 'transfer_in', 'adjustment', 'initial');
create type public.transfer_status as enum ('pending', 'in_transit', 'received', 'cancelled');
create type public.sale_status as enum ('completed', 'voided', 'pending');
create type public.payment_method as enum ('cash', 'card', 'ewallet', 'other');

-- 1. Branches (Main Warehouse + Retail Stores)
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique not null,
  is_warehouse boolean default false,
  address text,
  created_at timestamptz default now()
);

-- 2. User Profiles (extends auth.users)
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  role public.user_role not null default 'cashier',
  branch_id uuid references public.branches (id),
  pin_hash text,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- 3. Categories & Suppliers
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text unique not null
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_info text
);

-- 4. Products (Global Catalog)
create table public.products (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  barcode text unique,
  name text not null,
  category_id uuid references public.categories (id),
  supplier_id uuid references public.suppliers (id),
  unit text not null default 'pcs',
  cost_price numeric(12, 2) not null default 0,
  selling_price numeric(12, 2) not null default 0,
  min_stock_level int not null default 5,
  image_url text,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- 5. Branch Inventory (Current Stock per Branch)
create table public.branch_inventory (
  branch_id uuid references public.branches (id) on delete cascade,
  product_id uuid references public.products (id) on delete cascade,
  quantity int not null default 0,
  updated_at timestamptz default now(),
  primary key (branch_id, product_id)
);

-- 6. Inventory Ledger (Immutable Audit Trail)
create table public.inventory_ledger (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  product_id uuid not null references public.products (id),
  delta int not null,
  balance_after int not null,
  reason public.ledger_reason not null,
  reference_id uuid,
  created_by uuid references public.profiles (id),
  notes text,
  created_at timestamptz default now()
);

-- 7. Cash Shifts
create table public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  cashier_id uuid not null references public.profiles (id),
  opened_at timestamptz default now(),
  closed_at timestamptz,
  starting_cash numeric(12, 2) not null default 0,
  expected_cash numeric(12, 2),
  counted_cash numeric(12, 2),
  status text not null default 'open' check (status in ('open', 'closed'))
);

-- 8. Sales & Sale Items
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  receipt_no text unique not null,
  branch_id uuid not null references public.branches (id),
  cashier_id uuid not null references public.profiles (id),
  shift_id uuid references public.cash_shifts (id),
  subtotal numeric(12, 2) not null,
  tax_amount numeric(12, 2) not null default 0,
  discount_amount numeric(12, 2) not null default 0,
  total_amount numeric(12, 2) not null,
  payment_method public.payment_method not null default 'cash',
  amount_tendered numeric(12, 2),
  change_due numeric(12, 2),
  status public.sale_status not null default 'completed',
  voided_by uuid references public.profiles (id),
  created_at timestamptz default now()
);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity int not null check (quantity > 0),
  unit_price numeric(12, 2) not null,
  cost_price numeric(12, 2) not null,
  line_total numeric(12, 2) not null
);

-- 9. Stock Transfers & Items
create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  reference_no text unique not null,
  from_branch_id uuid not null references public.branches (id),
  to_branch_id uuid not null references public.branches (id),
  status public.transfer_status not null default 'pending',
  created_by uuid references public.profiles (id),
  received_by uuid references public.profiles (id),
  dispatched_at timestamptz,
  received_at timestamptz,
  notes text,
  created_at timestamptz default now(),
  constraint stock_transfers_distinct_branches check (from_branch_id <> to_branch_id)
);

create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity int not null check (quantity > 0)
);

-- ============================================================
-- Step 2: Performance Indexes
-- ============================================================

create index idx_products_barcode on public.products (barcode);
create index idx_products_name on public.products (name);
create index idx_ledger_branch_product on public.inventory_ledger (branch_id, product_id, created_at desc);
create index idx_sales_branch_date on public.sales (branch_id, created_at desc);
create index idx_transfers_status on public.stock_transfers (status);
-- Supporting FK lookups used by joins/RLS.
create index idx_sale_items_sale on public.sale_items (sale_id);
create index idx_stock_transfer_items_transfer on public.stock_transfer_items (transfer_id);
create index idx_profiles_branch on public.profiles (branch_id);
create index idx_cash_shifts_cashier on public.cash_shifts (cashier_id, status);

-- ============================================================
-- Step 3: Helper Functions (used by RPCs and RLS)
-- ============================================================

create or replace function public.get_user_role()
returns public.user_role
language sql
security definer
stable
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and coalesce(is_active, true)
  );
$$;

create or replace function public.get_user_branch()
returns uuid
language sql
security definer
stable
set search_path = ''
as $$
  select branch_id from public.profiles where id = auth.uid();
$$;

-- ============================================================
-- Step 4: Atomic RPC Functions (anti race condition)
-- ============================================================

-- 1. Process Sale Atomically
create or replace function public.process_sale(
  p_branch_id uuid,
  p_cashier_id uuid,
  p_shift_id uuid,
  p_receipt_no text,
  p_payment_method public.payment_method,
  p_tax_amount numeric,
  p_discount_amount numeric,
  p_amount_tendered numeric,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid;
  v_item jsonb;
  v_prod_id uuid;
  v_qty int;
  v_price numeric;
  v_cost numeric;
  v_curr_stock int;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if p_cashier_id <> v_caller and not public.is_admin() then
    raise exception 'Not authorized to sell as another user';
  end if;

  if not public.is_admin() and p_branch_id is distinct from public.get_user_branch() then
    raise exception 'Not authorized for branch %', p_branch_id;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Sale must contain at least one item';
  end if;

  -- Compute subtotal from the submitted lines.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_subtotal := v_subtotal
      + ((v_item ->> 'quantity')::int * (v_item ->> 'unit_price')::numeric);
  end loop;

  v_total := greatest(0, v_subtotal + coalesce(p_tax_amount, 0) - coalesce(p_discount_amount, 0));

  -- Insert Sale Header
  insert into public.sales (
    receipt_no, branch_id, cashier_id, shift_id,
    subtotal, tax_amount, discount_amount, total_amount,
    payment_method, amount_tendered, change_due, status
  ) values (
    p_receipt_no, p_branch_id, p_cashier_id, p_shift_id,
    v_subtotal, coalesce(p_tax_amount, 0), coalesce(p_discount_amount, 0), v_total,
    p_payment_method, p_amount_tendered,
    greatest(0, coalesce(p_amount_tendered, v_total) - v_total),
    'completed'
  ) returning id into v_sale_id;

  -- Lock & Deduct Stock per Item
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_prod_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::int;
    v_price := (v_item ->> 'unit_price')::numeric;

    if v_qty is null or v_qty <= 0 then
      raise exception 'Invalid quantity for product %', v_prod_id;
    end if;

    select cost_price into v_cost from public.products where id = v_prod_id;
    if not found then
      raise exception 'Unknown product %', v_prod_id;
    end if;

    select quantity into v_curr_stock
    from public.branch_inventory
    where branch_id = p_branch_id and product_id = v_prod_id
    for update;

    if v_curr_stock is null or v_curr_stock < v_qty then
      raise exception 'Insufficient stock for product %', v_prod_id;
    end if;

    update public.branch_inventory
    set quantity = quantity - v_qty, updated_at = now()
    where branch_id = p_branch_id and product_id = v_prod_id;

    insert into public.sale_items (sale_id, product_id, quantity, unit_price, cost_price, line_total)
    values (v_sale_id, v_prod_id, v_qty, v_price, coalesce(v_cost, 0), v_qty * v_price);

    insert into public.inventory_ledger (
      branch_id, product_id, delta, balance_after, reason, reference_id, created_by
    ) values (
      p_branch_id, v_prod_id, -v_qty, v_curr_stock - v_qty, 'sale', v_sale_id, p_cashier_id
    );
  end loop;

  return v_sale_id;
end;
$$;

-- 2. Dispatch Stock Transfer (deducts source -> in transit)
create or replace function public.dispatch_transfer(p_transfer_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer record;
  v_item record;
  v_curr_stock int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can dispatch transfers';
  end if;

  if p_user_id is distinct from auth.uid() then
    raise exception 'p_user_id must match the authenticated user';
  end if;

  select * into v_transfer
  from public.stock_transfers
  where id = p_transfer_id
  for update;

  if not found then
    raise exception 'Transfer % not found', p_transfer_id;
  end if;

  if v_transfer.status <> 'pending' then
    raise exception 'Transfer must be pending to dispatch';
  end if;

  for v_item in
    select * from public.stock_transfer_items where transfer_id = p_transfer_id
  loop
    select quantity into v_curr_stock
    from public.branch_inventory
    where branch_id = v_transfer.from_branch_id and product_id = v_item.product_id
    for update;

    if v_curr_stock is null or v_curr_stock < v_item.quantity then
      raise exception 'Insufficient source stock for product %', v_item.product_id;
    end if;

    update public.branch_inventory
    set quantity = quantity - v_item.quantity, updated_at = now()
    where branch_id = v_transfer.from_branch_id and product_id = v_item.product_id;

    insert into public.inventory_ledger (
      branch_id, product_id, delta, balance_after, reason, reference_id, created_by
    ) values (
      v_transfer.from_branch_id, v_item.product_id, -v_item.quantity,
      v_curr_stock - v_item.quantity, 'transfer_out', p_transfer_id, p_user_id
    );
  end loop;

  update public.stock_transfers
  set status = 'in_transit', dispatched_at = now()
  where id = p_transfer_id;
end;
$$;

-- 3. Receive Stock Transfer (adds to destination -> received)
create or replace function public.receive_transfer(p_transfer_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer record;
  v_item record;
  v_new_stock int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can receive transfers';
  end if;

  if p_user_id is distinct from auth.uid() then
    raise exception 'p_user_id must match the authenticated user';
  end if;

  select * into v_transfer
  from public.stock_transfers
  where id = p_transfer_id
  for update;

  if not found then
    raise exception 'Transfer % not found', p_transfer_id;
  end if;

  if v_transfer.status <> 'in_transit' then
    raise exception 'Transfer must be in_transit to receive';
  end if;

  for v_item in
    select * from public.stock_transfer_items where transfer_id = p_transfer_id
  loop
    insert into public.branch_inventory as bi (branch_id, product_id, quantity, updated_at)
    values (v_transfer.to_branch_id, v_item.product_id, v_item.quantity, now())
    on conflict (branch_id, product_id)
    do update set
      quantity = bi.quantity + excluded.quantity,
      updated_at = now()
    returning bi.quantity into v_new_stock;

    insert into public.inventory_ledger (
      branch_id, product_id, delta, balance_after, reason, reference_id, created_by
    ) values (
      v_transfer.to_branch_id, v_item.product_id, v_item.quantity,
      v_new_stock, 'transfer_in', p_transfer_id, p_user_id
    );
  end loop;

  update public.stock_transfers
  set status = 'received', received_by = p_user_id, received_at = now()
  where id = p_transfer_id;
end;
$$;

-- ============================================================
-- Step 5: Row-Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.branches enable row level security;
alter table public.categories enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.branch_inventory enable row level security;
alter table public.inventory_ledger enable row level security;
alter table public.cash_shifts enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;

-- Profiles: users read own; admins manage all
create policy "profiles_read" on public.profiles
  for select using (id = auth.uid() or public.get_user_role() = 'admin');
create policy "profiles_admin_all" on public.profiles
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Branches: authenticated read; admins write
create policy "branches_read" on public.branches
  for select using (auth.role() = 'authenticated');
create policy "branches_admin_write" on public.branches
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Categories / Suppliers: authenticated read; admins write
create policy "categories_read" on public.categories
  for select using (auth.role() = 'authenticated');
create policy "categories_admin_write" on public.categories
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

create policy "suppliers_read" on public.suppliers
  for select using (auth.role() = 'authenticated');
create policy "suppliers_admin_write" on public.suppliers
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Products: authenticated read; admins write
create policy "products_read" on public.products
  for select using (auth.role() = 'authenticated');
create policy "products_admin_write" on public.products
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Branch inventory: authenticated read; admins write (cashiers mutate only via RPC)
create policy "inventory_read" on public.branch_inventory
  for select using (auth.role() = 'authenticated');
create policy "inventory_admin_write" on public.branch_inventory
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Ledger: admins read all; cashiers read their own branch
create policy "ledger_read" on public.inventory_ledger
  for select using (public.get_user_role() = 'admin' or branch_id = public.get_user_branch());
-- Ledger is append-only via RPC (security definer); no client writes.

-- Cash shifts: cashier owns their shifts; admins manage all
create policy "shifts_read" on public.cash_shifts
  for select using (public.get_user_role() = 'admin' or cashier_id = auth.uid());
create policy "shifts_admin_all" on public.cash_shifts
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- Sales: cashiers read own sales; admins read all
create policy "sales_read" on public.sales
  for select using (public.get_user_role() = 'admin' or cashier_id = auth.uid());

-- Sale items: visible when the parent sale is visible
create policy "sale_items_read" on public.sale_items
  for select using (
    exists (
      select 1 from public.sales s
      where s.id = sale_items.sale_id
        and (public.get_user_role() = 'admin' or s.cashier_id = auth.uid())
    )
  );

-- Transfers: admin only
create policy "transfers_admin_all" on public.stock_transfers
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

create policy "transfer_items_admin_all" on public.stock_transfer_items
  for all using (public.get_user_role() = 'admin')
  with check (public.get_user_role() = 'admin');

-- ============================================================
-- Step 6: Function Permissions
-- ============================================================

revoke all on function public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb) from public, anon;
grant execute on function public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb) to authenticated;

revoke all on function public.dispatch_transfer(uuid, uuid) from public, anon;
grant execute on function public.dispatch_transfer(uuid, uuid) to authenticated;

revoke all on function public.receive_transfer(uuid, uuid) from public, anon;
grant execute on function public.receive_transfer(uuid, uuid) to authenticated;

revoke all on function public.get_user_role() from public, anon;
grant execute on function public.get_user_role() to authenticated;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

revoke all on function public.get_user_branch() from public, anon;
grant execute on function public.get_user_branch() to authenticated;
