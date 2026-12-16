-- 0003_pos_void_and_pin.sql
-- Day 3: admin PIN overrides, atomic void_sale, and cashier shift policies.
-- Apply after 0001_init.sql and 0002_adjust_stock.sql.

-- ============================================================
-- Step 1: Admin PIN storage
-- ============================================================

-- profiles.pin_hash already exists (0001). Add a dedicated override PIN so the
-- login PIN (if any) is never reused for approvals.
alter table public.profiles
  add column if not exists admin_pin_hash text;

-- Seed the default override PIN 1234 for the seeded admin only when no PIN has
-- been set. pgcrypto may live in public or extensions depending on the project,
-- so resolve its schema at runtime.
do $$
declare
  v_schema text;
begin
  select n.nspname
    into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_schema is null then
    raise exception 'pgcrypto extension is required for admin PIN hashing';
  end if;

  execute format($sql$
    update public.profiles p
    set admin_pin_hash = %I.crypt('1234', %I.gen_salt('bf'))
    from auth.users u
    where u.id = p.id
      and u.email = 'admin@maybell.local'
      and p.admin_pin_hash is null
  $sql$, v_schema, v_schema);
end;
$$;

-- ============================================================
-- Step 2: PIN verification helper (server-side only)
-- ============================================================

-- Returns the approving admin's id, or null when the PIN does not match.
-- Never exposes admin_pin_hash to the client.
create or replace function public.verify_admin_pin(p_pin text, p_admin_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin record;
  v_schema text;
  v_ok boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_pin is null or btrim(p_pin) = '' then
    return null;
  end if;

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
      return v_admin.id;
    end if;
  end loop;

  return null;
end;
$$;

-- ============================================================
-- Step 3: Atomic void_sale
-- ============================================================

create or replace function public.void_sale(
  p_sale_id uuid,
  p_reason text,
  p_approved_by uuid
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
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  if v_reason is null then
    raise exception 'Void reason is required';
  end if;

  -- The approver must be an active admin.
  if p_approved_by is null or not exists (
    select 1
    from public.profiles
    where id = p_approved_by
      and role = 'admin'
      and coalesce(is_active, true)
  ) then
    raise exception 'A valid admin approver is required to void a sale';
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
  set status = 'voided', voided_by = p_approved_by
  where id = p_sale_id;

  return p_sale_id;
end;
$$;

-- ============================================================
-- Step 4: Cashier shift RLS (open/close their own shift)
-- ============================================================

drop policy if exists "shifts_cashier_insert" on public.cash_shifts;
create policy "shifts_cashier_insert" on public.cash_shifts
  for insert
  with check (
    cashier_id = auth.uid()
    and branch_id = public.get_user_branch()
    and status = 'open'
  );

drop policy if exists "shifts_cashier_update" on public.cash_shifts;
create policy "shifts_cashier_update" on public.cash_shifts
  for update
  using (cashier_id = auth.uid() and status = 'open')
  with check (
    cashier_id = auth.uid()
    and branch_id = public.get_user_branch()
    and status in ('open', 'closed')
  );

-- ============================================================
-- Step 5: Grants
-- ============================================================

revoke all on function public.void_sale(uuid, text, uuid) from public, anon;
grant execute on function public.void_sale(uuid, text, uuid) to authenticated;

revoke all on function public.verify_admin_pin(text, uuid) from public, anon;
grant execute on function public.verify_admin_pin(text, uuid) to authenticated;
