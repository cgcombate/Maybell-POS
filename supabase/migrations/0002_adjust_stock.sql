-- 0002_adjust_stock.sql
-- Day 2: atomic stock adjustments.
-- All stock changes must go through this RPC. Never UPDATE branch_inventory from the app.

create or replace function public.adjust_stock(
  p_branch_id uuid,
  p_product_id uuid,
  p_delta integer,
  p_reason text,
  p_notes text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_role public.user_role;
  v_new_qty integer;
  v_notes text;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select role into v_role
  from public.profiles
  where id = v_caller and coalesce(is_active, true);

  if v_role is distinct from 'admin' then
    raise exception 'Only admins can adjust stock';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'Adjustment quantity must be a non-zero integer';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Adjustment reason is required';
  end if;

  if not exists (select 1 from public.branches where id = p_branch_id) then
    raise exception 'Unknown branch %', p_branch_id;
  end if;

  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'Unknown product %', p_product_id;
  end if;

  -- Atomic upsert: the row lock serialises concurrent adjustments.
  insert into public.branch_inventory as bi (branch_id, product_id, quantity, updated_at)
  values (p_branch_id, p_product_id, p_delta, now())
  on conflict (branch_id, product_id)
  do update set
    quantity = bi.quantity + excluded.quantity,
    updated_at = now()
  returning bi.quantity into v_new_qty;

  if v_new_qty < 0 then
    raise exception 'Adjustment would make stock negative (product %, branch %)',
      p_product_id, p_branch_id;
  end if;

  -- ledger.reason is the enum 'adjustment'; keep the free-text reason with the notes.
  v_notes := btrim(p_reason);
  if p_notes is not null and btrim(p_notes) <> '' then
    v_notes := v_notes || ' | ' || btrim(p_notes);
  end if;

  insert into public.inventory_ledger (
    branch_id, product_id, delta, balance_after, reason, reference_id, created_by, notes
  ) values (
    p_branch_id, p_product_id, p_delta, v_new_qty, 'adjustment', null, v_caller, v_notes
  );

  return v_new_qty;
end;
$$;

revoke all on function public.adjust_stock(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;
