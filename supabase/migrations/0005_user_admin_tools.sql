-- 0005_user_admin_tools.sql
-- Day 6: secure self-service update of the admin override PIN.
-- Apply after 0001_init.sql and 0003_pos_void_and_pin.sql.
-- Idempotent: safe to run repeatedly in the Supabase SQL Editor.

create or replace function public.update_admin_pin(p_new_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schema text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_admin() then
    raise exception 'Only admins can update the admin PIN';
  end if;

  if p_new_pin is null or p_new_pin !~ '^[0-9]{4,6}$' then
    raise exception 'Admin PIN must be 4 to 6 numeric digits';
  end if;

  select n.nspname
    into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_schema is null then
    raise exception 'pgcrypto extension is required for admin PIN hashing';
  end if;

  execute format(
    'update public.profiles set admin_pin_hash = %I.crypt($1, %I.gen_salt(''bf'')) where id = auth.uid()',
    v_schema,
    v_schema
  ) using p_new_pin;
end;
$$;

revoke all on function public.update_admin_pin(text) from public, anon;
grant execute on function public.update_admin_pin(text) to authenticated;
