-- 0008_security_hardening_v2.sql
-- Production hardening: PIN attempt throttling, authoritative sale pricing and
-- shift validation, atomic shift closing, and removal of cashier shift UPDATE.
-- Apply after 0001_init.sql through 0007_admin_data_management.sql.
-- Idempotent: safe to run repeatedly in the Supabase SQL Editor.
--
-- Note on PIN throttling: failed PIN attempts must survive the request that
-- rejected them. PostgreSQL rolls back all writes when a function raises an
-- exception, so the hardened RPCs record the failed attempt first and then
-- return NULL (instead of raising) for an incorrect PIN. A subsequent attempt
-- while locked raises a clear "Too many incorrect PIN attempts" error.
-- Missing/blank PINs are rejected immediately and are not counted as attempts.

-- ============================================================
-- 1. Internal PIN attempt throttle store
-- ============================================================

create table if not exists public.pin_verification_attempts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.pin_verification_attempts enable row level security;

-- Internal table: no client policies or privileges.
revoke all on table public.pin_verification_attempts from public, anon, authenticated;
grant all on table public.pin_verification_attempts to service_role;

-- Raised when the caller is currently locked out of PIN entry.
create or replace function public.assert_pin_not_locked(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked_until timestamptz;
  v_minutes int;
begin
  if p_user_id is null then
    return;
  end if;

  select locked_until
    into v_locked_until
  from public.pin_verification_attempts
  where user_id = p_user_id;

  if v_locked_until is not null and v_locked_until > now() then
    v_minutes := greatest(
      1,
      ceil(extract(epoch from (v_locked_until - now())) / 60.0)::int
    );
    raise exception
      'Too many incorrect PIN attempts. PIN entry is locked for % more minute(s).',
      v_minutes;
  end if;
end;
$$;

-- Records one incorrect PIN attempt. After 5 consecutive failures the caller
-- is locked out for 15 minutes and the counter starts fresh for the next cycle.
create or replace function public.record_pin_failure(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts int;
  v_locked_until timestamptz;
begin
  if p_user_id is null then
    return;
  end if;

  insert into public.pin_verification_attempts (user_id, failed_attempts, locked_until, updated_at)
  values (p_user_id, 0, null, now())
  on conflict (user_id) do nothing;

  select failed_attempts, locked_until
    into v_attempts, v_locked_until
  from public.pin_verification_attempts
  where user_id = p_user_id
  for update;

  -- A previous lock that has already expired starts a new counting cycle.
  if v_locked_until is not null and v_locked_until <= now() then
    v_attempts := 0;
    v_locked_until := null;
  end if;

  v_attempts := coalesce(v_attempts, 0) + 1;

  if v_attempts >= 5 then
    update public.pin_verification_attempts
    set failed_attempts = 5,
        locked_until = now() + interval '15 minutes',
        updated_at = now()
    where user_id = p_user_id;
  else
    update public.pin_verification_attempts
    set failed_attempts = v_attempts,
        locked_until = null,
        updated_at = now()
    where user_id = p_user_id;
  end if;
end;
$$;

-- Resets the counter after a valid PIN.
create or replace function public.record_pin_success(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;

  delete from public.pin_verification_attempts
  where user_id = p_user_id;
end;
$$;

revoke all on function public.assert_pin_not_locked(uuid) from public, anon, authenticated;
revoke all on function public.record_pin_failure(uuid) from public, anon, authenticated;
revoke all on function public.record_pin_success(uuid) from public, anon, authenticated;

-- ============================================================
-- 2. Throttled verify_admin_pin
-- ============================================================

create or replace function public.verify_admin_pin(p_pin text, p_admin_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_admin record;
  v_schema text;
  v_ok boolean;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if p_pin is null or btrim(p_pin) = '' then
    return null;
  end if;

  perform public.assert_pin_not_locked(v_caller);

  select n.nspname
    into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_schema is null then
    raise exception 'pgcrypto extension is required for admin PIN verification';
  end if;

  for v_admin in
    select id, admin_pin_hash
    from public.profiles
    where role = 'admin'
      and coalesce(is_active, true)
      and admin_pin_hash is not null
      and (p_admin_id is null or id = p_admin_id)
    order by created_at
  loop
    execute format('select %I.crypt($1, $2) = $2', v_schema)
      into v_ok
      using p_pin, v_admin.admin_pin_hash;

    if coalesce(v_ok, false) then
      perform public.record_pin_success(v_caller);
      return v_admin.id;
    end if;
  end loop;

  perform public.record_pin_failure(v_caller);
  return null;
end;
$$;

revoke all on function public.verify_admin_pin(text, uuid) from public, anon;
grant execute on function public.verify_admin_pin(text, uuid) to authenticated;

-- ============================================================
-- 3. Hardened process_sale
-- ============================================================

drop function if exists public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb);
drop function if exists public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb, text);

create function public.process_sale(
  p_branch_id uuid,
  p_cashier_id uuid,
  p_shift_id uuid,
  p_receipt_no text,
  p_payment_method public.payment_method,
  p_tax_amount numeric,
  p_discount_amount numeric,
  p_amount_tendered numeric,
  p_items jsonb,
  p_discount_admin_pin text default null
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
  v_discount numeric := coalesce(p_discount_amount, 0);
  v_total numeric := 0;
  v_caller uuid := auth.uid();
  v_is_admin boolean := public.is_admin();
  v_shift record;
  v_approver uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if p_cashier_id is null or p_branch_id is null then
    raise exception 'Branch and cashier are required';
  end if;

  if p_cashier_id <> v_caller and not v_is_admin then
    raise exception 'Not authorized to sell as another user';
  end if;

  if not v_is_admin and p_branch_id is distinct from public.get_user_branch() then
    raise exception 'Not authorized for branch %', p_branch_id;
  end if;

  -- Every sale must attach to an open shift for this branch. Cashiers may only
  -- sell on their own shift; an active admin may operate the branch's shift.
  if p_shift_id is null then
    raise exception 'An open cash shift is required before completing a sale';
  end if;

  select *
    into v_shift
  from public.cash_shifts
  where id = p_shift_id
  for update;

  if not found then
    raise exception 'Cash shift % not found', p_shift_id;
  end if;

  if v_shift.status <> 'open' then
    raise exception 'Cash shift % is not open', p_shift_id;
  end if;

  if v_shift.branch_id is distinct from p_branch_id then
    raise exception 'Cash shift % does not belong to branch %', p_shift_id, p_branch_id;
  end if;

  if not v_is_admin and v_shift.cashier_id is distinct from v_caller then
    raise exception 'Cash shift % does not belong to the signed-in cashier', p_shift_id;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Sale must contain at least one item';
  end if;

  -- Validate items and compute subtotal from authoritative product prices.
  -- Client-supplied unit prices are ignored.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_prod_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::int;

    if v_prod_id is null or v_qty is null or v_qty <= 0 then
      raise exception 'Invalid quantity for product %', coalesce(v_prod_id::text, 'unknown');
    end if;

    select selling_price, cost_price
      into v_price, v_cost
    from public.products
    where id = v_prod_id
      and is_active = true
    for share;

    if not found then
      raise exception 'Product % is not available for sale', v_prod_id;
    end if;

    if v_price is null or v_price < 0 then
      raise exception 'Product % has an invalid selling price', v_prod_id;
    end if;

    v_subtotal := v_subtotal + (v_qty * v_price);
  end loop;

  v_subtotal := round(v_subtotal, 2);

  if v_discount < 0 then
    raise exception 'Discount cannot be negative';
  end if;

  if v_discount > v_subtotal then
    raise exception 'Discount cannot exceed the subtotal';
  end if;

  if v_discount > 0 then
    if p_discount_admin_pin is null or btrim(p_discount_admin_pin) = '' then
      raise exception 'Admin PIN is required for discounts';
    end if;

    v_approver := public.verify_admin_pin(p_discount_admin_pin);
    if v_approver is null then
      -- Failed PIN attempt is recorded; return without raising so the counter
      -- commits. No sale is created.
      return null;
    end if;
  end if;

  -- Tax is intentionally disabled for this phase; always force 0.
  v_total := greatest(0, round(v_subtotal - v_discount, 2));

  insert into public.sales (
    receipt_no, branch_id, cashier_id, shift_id,
    subtotal, tax_amount, discount_amount, total_amount,
    payment_method, amount_tendered, change_due, status
  ) values (
    p_receipt_no, p_branch_id, p_cashier_id, p_shift_id,
    v_subtotal, 0, v_discount, v_total,
    p_payment_method, p_amount_tendered,
    greatest(0, coalesce(p_amount_tendered, v_total) - v_total),
    'completed'
  ) returning id into v_sale_id;

  -- Lock & deduct stock per item using the same authoritative prices.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_prod_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::int;

    select selling_price, cost_price
      into v_price, v_cost
    from public.products
    where id = v_prod_id
      and is_active = true;

    if not found then
      raise exception 'Product % is not available for sale', v_prod_id;
    end if;

    select quantity
      into v_curr_stock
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
    values (v_sale_id, v_prod_id, v_qty, v_price, coalesce(v_cost, 0), round(v_qty * v_price, 2));

    insert into public.inventory_ledger (
      branch_id, product_id, delta, balance_after, reason, reference_id, created_by
    ) values (
      p_branch_id, v_prod_id, -v_qty, v_curr_stock - v_qty, 'sale', v_sale_id, p_cashier_id
    );
  end loop;

  return v_sale_id;
end;
$$;

revoke all on function public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb, text) from public, anon;
grant execute on function public.process_sale(uuid, uuid, uuid, text, public.payment_method, numeric, numeric, numeric, jsonb, text) to authenticated;

-- ============================================================
-- 4. Hardened void_sale (admin PIN verified server-side)
-- ============================================================

drop function if exists public.void_sale(uuid, text, uuid);
drop function if exists public.void_sale(uuid, text, uuid, text);

create function public.void_sale(
  p_sale_id uuid,
  p_reason text,
  p_approved_by uuid,
  p_admin_pin text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_sale record;
  v_item record;
  v_new_qty int;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_approver uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if v_reason is null then
    raise exception 'Void reason is required';
  end if;

  if p_admin_pin is null or btrim(p_admin_pin) = '' then
    raise exception 'A valid admin approver PIN is required to void a sale';
  end if;

  -- The approver is derived from a valid active-admin PIN, never trusted from
  -- the caller. The PIN check is throttled per caller.
  v_approver := public.verify_admin_pin(p_admin_pin);
  if v_approver is null then
    -- Failed PIN attempt is recorded; return without raising so the counter
    -- commits. No sale is voided.
    return null;
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id
  for update;

  if not found then
    raise exception 'Sale % not found', p_sale_id;
  end if;

  if v_sale.status <> 'completed' then
    raise exception 'Sale % is already %', p_sale_id, v_sale.status;
  end if;

  if not public.is_admin() and v_sale.branch_id is distinct from public.get_user_branch() then
    raise exception 'Not authorized to void sales for branch %', v_sale.branch_id;
  end if;

  -- Restore every sold line and record the matching ledger restoration.
  for v_item in
    select product_id, quantity
    from public.sale_items
    where sale_id = p_sale_id
    order by product_id
  loop
    insert into public.branch_inventory as bi (branch_id, product_id, quantity, updated_at)
    values (v_sale.branch_id, v_item.product_id, v_item.quantity, now())
    on conflict (branch_id, product_id)
    do update set
      quantity = bi.quantity + excluded.quantity,
      updated_at = now()
    returning bi.quantity into v_new_qty;

    insert into public.inventory_ledger (
      branch_id, product_id, delta, balance_after, reason, reference_id, created_by, notes
    ) values (
      v_sale.branch_id, v_item.product_id, v_item.quantity, v_new_qty,
      'void', p_sale_id, v_caller, v_reason
    );
  end loop;

  update public.sales
  set status = 'voided', voided_by = v_approver
  where id = p_sale_id;

  return p_sale_id;
end;
$$;

revoke all on function public.void_sale(uuid, text, uuid, text) from public, anon;
grant execute on function public.void_sale(uuid, text, uuid, text) to authenticated;

-- ============================================================
-- 5. Remove cashier direct UPDATE on cash_shifts; add close_cash_shift RPC
-- ============================================================

alter table public.cash_shifts
  add column if not exists notes text;

drop policy if exists "shifts_cashier_update" on public.cash_shifts;
-- Cashiers may still open their own shift (shifts_cashier_insert), but all
-- closing must go through the audited close_cash_shift RPC below.

create or replace function public.close_cash_shift(
  p_shift_id uuid,
  p_counted_cash numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_shift record;
  v_cash_sales numeric := 0;
  v_expected numeric := 0;
  v_counted numeric := 0;
  v_variance numeric := 0;
  v_closed_at timestamptz := now();
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if p_shift_id is null then
    raise exception 'Shift id is required';
  end if;

  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Counted cash must be a non-negative amount';
  end if;

  select *
    into v_shift
  from public.cash_shifts
  where id = p_shift_id
  for update;

  if not found then
    raise exception 'Cash shift % not found', p_shift_id;
  end if;

  if v_shift.status <> 'open' then
    raise exception 'Cash shift % is already %', p_shift_id, v_shift.status;
  end if;

  if v_shift.cashier_id is distinct from v_caller and not public.is_admin() then
    raise exception 'Not authorized to close cash shift %', p_shift_id;
  end if;

  select coalesce(sum(total_amount), 0)
    into v_cash_sales
  from public.sales
  where shift_id = p_shift_id
    and status = 'completed'
    and payment_method = 'cash';

  v_expected := round(coalesce(v_shift.starting_cash, 0) + v_cash_sales, 2);
  v_counted := round(p_counted_cash, 2);
  v_variance := round(v_counted - v_expected, 2);

  update public.cash_shifts
  set status = 'closed',
      closed_at = v_closed_at,
      expected_cash = v_expected,
      counted_cash = v_counted,
      notes = nullif(btrim(coalesce(p_notes, '')), '')
  where id = p_shift_id;

  return jsonb_build_object(
    'shift_id', p_shift_id,
    'expected_cash', v_expected,
    'counted_cash', v_counted,
    'variance', v_variance,
    'closed_at', v_closed_at
  );
end;
$$;

revoke all on function public.close_cash_shift(uuid, numeric, text) from public, anon;
grant execute on function public.close_cash_shift(uuid, numeric, text) to authenticated;

-- ============================================================
-- 6. Throttled admin_reset_store_data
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
  v_approver uuid;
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

  if not exists (
    select 1
    from public.profiles
    where id = v_caller
      and role = 'admin'
      and coalesce(is_active, true)
      and admin_pin_hash is not null
  ) then
    raise exception 'Admin PIN is not configured for this account';
  end if;

  if p_admin_pin is null or btrim(p_admin_pin) = '' then
    raise exception 'INVALID_ADMIN_PIN: Admin PIN is required';
  end if;

  v_approver := public.verify_admin_pin(p_admin_pin, v_caller);
  if v_approver is null then
    -- Failed PIN attempt is recorded; return a structured error without raising
    -- so the throttle counter commits. Nothing is deleted.
    return jsonb_build_object(
      'ok', false,
      'error', 'INVALID_ADMIN_PIN',
      'message', 'Invalid admin PIN'
    );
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
    'ok', true,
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

revoke all on function public.admin_reset_store_data(text, text) from public, anon;
grant execute on function public.admin_reset_store_data(text, text) to authenticated;

-- Ask PostgREST to refresh its schema cache after signature changes.
notify pgrst, 'reload schema';
