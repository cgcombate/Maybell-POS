-- 0006_rls_hardening.sql
-- Day 7: enforce RPC-only stock mutations on branch_inventory.
-- Drops the direct admin write policy so neither cashiers nor admins can
-- INSERT, UPDATE, or DELETE branch_inventory directly via PostgREST.
-- All stock changes must go through atomic SECURITY DEFINER RPCs
-- (process_sale, void_sale, adjust_stock, dispatch_transfer, receive_transfer).
-- Idempotent: safe to run repeatedly in the Supabase SQL Editor.

drop policy if exists "inventory_admin_write" on public.branch_inventory;
