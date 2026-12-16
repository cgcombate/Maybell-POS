-- supabase/seed.sql
-- Day 1 seed: 2 branches, 10 products, and profiles for two pre-created auth users.
-- Create the auth users FIRST in Supabase Dashboard -> Authentication -> Add user
-- (admin@maybell.local / cashier@maybell.local), then run this file.

insert into public.branches (name, code, is_warehouse, address)
values
  ('Main Warehouse', 'MAIN', true, 'Main Warehouse'),
  ('Branch 1', 'BR1', false, 'Retail Branch 1')
on conflict (code) do update set name = excluded.name;

insert into public.categories (name)
values ('Beverages'), ('Snacks'), ('Household'), ('Personal Care')
on conflict (name) do nothing;

insert into public.suppliers (name, contact_info)
values ('Default Supplier', 'supplier@maybell.local')
on conflict do nothing;

insert into public.products (sku, barcode, name, category_id, supplier_id, unit, cost_price, selling_price, min_stock_level)
values
  ('SKU-0001', '4800000000011', 'Bottled Water 500ml', (select id from public.categories where name = 'Beverages'), (select id from public.suppliers limit 1), 'pcs', 10.00, 15.00, 20),
  ('SKU-0002', '4800000000028', 'Cola 330ml', (select id from public.categories where name = 'Beverages'), (select id from public.suppliers limit 1), 'pcs', 20.00, 30.00, 20),
  ('SKU-0003', '4800000000035', 'Potato Chips 60g', (select id from public.categories where name = 'Snacks'), (select id from public.suppliers limit 1), 'pcs', 18.00, 28.00, 15),
  ('SKU-0004', '4800000000042', 'Chocolate Bar', (select id from public.categories where name = 'Snacks'), (select id from public.suppliers limit 1), 'pcs', 25.00, 40.00, 15),
  ('SKU-0005', '4800000000059', 'Instant Coffee 3-in-1', (select id from public.categories where name = 'Beverages'), (select id from public.suppliers limit 1), 'pcs', 7.00, 12.00, 30),
  ('SKU-0006', '4800000000066', 'Dish Soap 250ml', (select id from public.categories where name = 'Household'), (select id from public.suppliers limit 1), 'pcs', 45.00, 69.00, 10),
  ('SKU-0007', '4800000000073', 'Laundry Powder 1kg', (select id from public.categories where name = 'Household'), (select id from public.suppliers limit 1), 'pcs', 90.00, 135.00, 10),
  ('SKU-0008', '4800000000080', 'Toothpaste 100g', (select id from public.categories where name = 'Personal Care'), (select id from public.suppliers limit 1), 'pcs', 55.00, 85.00, 12),
  ('SKU-0009', '4800000000097', 'Shampoo Sachet', (select id from public.categories where name = 'Personal Care'), (select id from public.suppliers limit 1), 'pcs', 6.00, 10.00, 50),
  ('SKU-0010', '4800000000103', 'Canned Sardines 155g', (select id from public.categories where name = 'Snacks'), (select id from public.suppliers limit 1), 'pcs', 22.00, 35.00, 20)
on conflict (sku) do nothing;

-- Profiles: link to existing auth.users by email. Roles/branch assigned here.
insert into public.profiles (id, full_name, role, branch_id, is_active)
select u.id, 'Admin User', 'admin'::public.user_role, (select id from public.branches where code = 'MAIN'), true
from auth.users u
where u.email = 'admin@maybell.local'
on conflict (id) do update
  set full_name = excluded.full_name,
      role = excluded.role,
      branch_id = excluded.branch_id,
      is_active = true;

insert into public.profiles (id, full_name, role, branch_id, is_active)
select u.id, 'Cashier One', 'cashier'::public.user_role, (select id from public.branches where code = 'BR1'), true
from auth.users u
where u.email = 'cashier@maybell.local'
on conflict (id) do update
  set full_name = excluded.full_name,
      role = excluded.role,
      branch_id = excluded.branch_id,
      is_active = true;
