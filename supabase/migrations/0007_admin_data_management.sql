-- 0007_admin_data_management.sql
-- Day 8: admin-only safe deletions and guarded store resets.
-- Apply after 0001_init.sql, 0002_adjust_stock.sql, 0003_pos_void_and_pin.sql,
-- and 0006_rls_hardening.sql.
-- Idempotent: safe to run repeatedly in the Supabase SQL Editor.
--
-- Every function is SECURITY DEFINER, pins search_path to '', verifies the
-- caller is an authenticated active admin, and is granted to authenticated
-- only. Stock/transaction resets bypass 0006's RPC-only RLS by running inside
-- these audited database functions instead of direct PostgREST writes.

-- ============================================================
-- 1. Safe product deletion
-- ============================================================

create or replace function public.safe_delete_product(p_product_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_admin() then
    raise exception 'Forbidden: admin access required';
  end if;

  if p_product_id is null then
    raise exception 'Product id is required';
  end if;

  select id
    into v_product_id
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found';
  end if;

  if exists (select 1 from public.sale_items where product_id = p_product_id)
     or exists (
       select 1 from public.stock_transfer_items where product_id = p_product_id
     ) then
    raise exception 'PRODUCT_HAS_HISTORY: Archive this product instead of deleting it.';
  end if;

  -- Unreferenced product: clear its stock/ledger rows, then delete the product.
  delete from public.inventory_ledger where product_id = p_product_id;
  delete from public.branch_inventory where product_id = p_product_id;
  delete from public.products where id = p_product_id;

  return v_product_id;
end;
$$;

-- ============================================================
-- 2. Safe branch deletion
-- ============================================================

create or replace function public.safe_delete_branch(p_branch_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_admin() then
    raise exception 'Forbidden: admin access required';
  end if;

  if p_branch_id is null then
    raise exception 'Branch id is required';
  end if;

  select id
    into v_branch_id
  from public.branches
  where id = p_branch_id
  for update;

  if not found then
    raise exception 'Branch not found';
  end if;

  if (select count(*) from public.branches) <= 1 then
    raise exception 'Cannot delete the last remaining branch.';
  end if;

  if exists (select 1 from public.profiles where branch_id = p_branch_id) then
    raise exception 'Cannot delete branch: staff members are still assigned to it. Reassign them first.';
  end if;

  if exists (select 1 from public.sales where branch_id = p_branch_id) then
    raise exception 'Cannot delete branch: sales history references this branch.';
  end if;

  if exists (select 1 from public.cash_shifts where branch_id = p_branch_id) then
    raise exception 'Cannot delete branch: cash shift records reference this branch.';
  end if;

  if exists (
    select 1
    from public.stock_transfers
    where from_branch_id = p_branch_id or to_branch_id = p_branch_id
  ) then
    raise exception 'Cannot delete branch: stock transfers reference this branch.';
  end if;

  if exists (
    select 1
    from public.branch_inventory
    where branch_id = p_branch_id
      and quantity <> 0
  ) then
    raise exception 'Cannot delete branch: it still holds non-zero stock quantities.';
  end if;

  -- No transactional/staff/stock references remain; clear zero-stock residue.
  delete from public.inventory_ledger where branch_id = p_branch_id;
  delete from public.branch_inventory where branch_id = p_branch_id;
  delete from public.branches where id = p_branch_id;

  return v_branch_id;
end;
$$;

-- ============================================================
-- 3. Guarded store data reset (admin PIN required)
-- ============================================================

create or replace function public.admin_reset_store_data(
  p_admin_pin text,
  p_scope text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_hash text;
  v_schema text;
  v_pin_ok boolean := false;
  v_sale_items int := 0;
  v_sales int := 0;
  v_transfer_items int := 0;
  v_transfers int := 0;
  v_ledger int := 0;
  v_inventory int := 0;
  v_shifts int := 0;
  v_products int := 0;
  v_reset_at timestamptz := now();
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_admin() then
    raise exception 'Forbidden: admin access required';
  end if;

  if p_scope is null or p_scope not in ('transactions_only', 'transactions_and_products') then
    raise exception 'Invalid reset scope: %', coalesce(p_scope, 'null');
  end if;

  select admin_pin_hash
    into v_hash
  from public.profiles
  where id = v_caller
    and role = 'admin'
    and coalesce(is_active, true);

  if not found or v_hash is null then
    raise exception 'Admin PIN is not configured for this account';
  end if;

  if p_admin_pin is null or btrim(p_admin_pin) = '' then
    raise exception 'INVALID_ADMIN_PIN: Admin PIN is required';
  end if;

  select n.nspname
    into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_schema is null then
    raise exception 'pgcrypto extension is required for admin PIN verification';
  end if;

  execute format('select %I.crypt($1, $2) = $2', v_schema)
    into v_pin_ok
    using p_admin_pin, v_hash;

  if coalesce(v_pin_ok, false) is not true then
    raise exception 'INVALID_ADMIN_PIN: Invalid admin PIN';
  end if;

  -- Serialise destructive clearing against concurrent sales/transfers.
  lock table
    public.sale_items,
    public.sales,
    public.stock_transfer_items,
    public.stock_transfers,
    public.inventory_ledger,
    public.branch_inventory,
    public.cash_shifts
  in access exclusive mode;

  delete from public.sale_items;
  get diagnostics v_sale_items = row_count;

  delete from public.sales;
  get diagnostics v_sales = row_count;

  delete from public.stock_transfer_items;
  get diagnostics v_transfer_items = row_count;

  delete from public.stock_transfers;
  get diagnostics v_transfers = row_count;

  delete from public.inventory_ledger;
  get diagnostics v_ledger = row_count;

  delete from public.branch_inventory;
  get diagnostics v_inventory = row_count;

  delete from public.cash_shifts;
  get diagnostics v_shifts = row_count;

  if p_scope = 'transactions_and_products' then
    lock table public.products in access exclusive mode;

    delete from public.products;
    get diagnostics v_products = row_count;
  end if;

  return jsonb_build_object(
    'scope', p_scope,
    'reset_at', v_reset_at,
    'cleared', jsonb_build_object(
      'sale_items', v_sale_items,
      'sales', v_sales,
      'stock_transfer_items', v_transfer_items,
      'stock_transfers', v_transfers,
      'inventory_ledger', v_ledger,
      'branch_inventory', v_inventory,
      'cash_shifts', v_shifts,
      'products', v_products
    ),
    'kept', case
      when p_scope = 'transactions_only'
        then jsonb_build_array('branches', 'profiles', 'products')
      else jsonb_build_array('branches', 'profiles')
    end
  );
end;
$$;

-- ============================================================
-- 4. Function grants
-- ============================================================

revoke all on function public.safe_delete_product(uuid) from public, anon;
grant execute on function public.safe_delete_product(uuid) to authenticated;

revoke all on function public.safe_delete_branch(uuid) from public, anon;
grant execute on function public.safe_delete_branch(uuid) to authenticated;

revoke all on function public.admin_reset_store_data(text, text) from public, anon;
grant execute on function public.admin_reset_store_data(text, text) to authenticated;
