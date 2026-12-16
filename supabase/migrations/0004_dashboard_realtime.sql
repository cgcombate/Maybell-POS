-- 0004_dashboard_realtime.sql
-- Day 5: publish dashboard tables to Supabase Realtime.
-- Idempotent: safe to run repeatedly in the Supabase SQL Editor.

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sales'
  ) then
    alter publication supabase_realtime add table public.sales;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'branch_inventory'
  ) then
    alter publication supabase_realtime add table public.branch_inventory;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'stock_transfers'
  ) then
    alter publication supabase_realtime add table public.stock_transfers;
  end if;
end;
$$;
