"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  createAdminClient,
  createClient,
  getCurrentProfile,
} from "@/lib/supabase/server";
import {
  completeSaleSchema,
  verifyAdminPinSchema,
  voidSaleSchema,
} from "@/lib/validators/sales";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";
import type { Json } from "@/types/database";
import type {
  OtherBranchStock,
  PosProduct,
  RecentSale,
  SaleReceipt,
} from "@/types/pos";

const POS_PATH = "/pos";

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Verifies an admin override PIN server-side. Returns the approving admin's id.
 * The hash never leaves the database.
 */
export async function verifyAdminPin(
  input: unknown,
): Promise<ActionResult<{ adminId: string }>> {
  const parsed = verifyAdminPinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("verify_admin_pin", {
      p_pin: parsed.data.pin,
    });

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Invalid admin PIN" };

    return { ok: true, data: { adminId: data } };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Checkout. Stock is NEVER computed here — `process_sale` locks
 * branch_inventory rows, deducts stock and writes inventory_ledger atomically.
 * Branch, cashier and active shift come from the session, not the client.
 * Discounts require a verified admin PIN.
 */
export async function completeSale(input: unknown): Promise<
  ActionResult<{ saleId: string; shiftId: string; approvedBy: string | null }>
> {
  const parsed = completeSaleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };
    if (!profile.branch_id) return { ok: false, error: "Your account has no branch assigned" };

    const supabase = await createClient();

    // Sales must attach to the cashier's open shift.
    const { data: activeShift, error: shiftError } = await supabase
      .from("cash_shifts")
      .select("id")
      .eq("cashier_id", profile.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (shiftError) return { ok: false, error: shiftError.message };
    if (!activeShift) {
      return { ok: false, error: "Open a cash shift before completing a sale" };
    }

    if (parsed.data.shift_id && parsed.data.shift_id !== activeShift.id) {
      return { ok: false, error: "The submitted shift is no longer open" };
    }

    // Manual discounts always require an admin PIN override.
    let approvedBy: string | null = null;
    if (parsed.data.discount_amount > 0) {
      if (!parsed.data.admin_pin) {
        return { ok: false, error: "Discounts require an admin PIN" };
      }

      const { data: approver, error: pinError } = await supabase.rpc("verify_admin_pin", {
        p_pin: parsed.data.admin_pin,
      });
      if (pinError) return { ok: false, error: pinError.message };
      if (!approver) return { ok: false, error: "Invalid admin PIN" };
      approvedBy = approver;
    }

    // Server-side sanity check for cash tenders (process_sale still recomputes totals).
    const subtotal = round2(
      parsed.data.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
    );
    const total = Math.max(
      0,
      round2(subtotal + parsed.data.tax_amount - parsed.data.discount_amount),
    );
    if (
      parsed.data.payment_method === "cash" &&
      parsed.data.amount_tendered != null &&
      parsed.data.amount_tendered < total
    ) {
      return { ok: false, error: "Cash tendered is less than the total due" };
    }

    const receiptNo = `S-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const { data, error } = await supabase.rpc("process_sale", {
      p_branch_id: profile.branch_id,
      p_cashier_id: profile.id,
      p_shift_id: activeShift.id,
      p_receipt_no: receiptNo,
      p_payment_method: parsed.data.payment_method,
      p_tax_amount: parsed.data.tax_amount,
      p_discount_amount: parsed.data.discount_amount,
      p_amount_tendered: parsed.data.amount_tendered ?? total,
      p_items: parsed.data.items as unknown as Json,
    });

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Sale was not created" };

    revalidatePath(POS_PATH);
    return { ok: true, data: { saleId: data, shiftId: activeShift.id, approvedBy } };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Voids a completed sale. The admin PIN is re-verified here and the approver's
 * id is passed to the atomic `void_sale` RPC, which restores stock and writes
 * the ledger restoration rows.
 */
export async function voidSale(input: unknown): Promise<
  ActionResult<{ saleId: string; approvedBy: string }>
> {
  const parsed = voidSaleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };

    const supabase = await createClient();
    const { data: approver, error: pinError } = await supabase.rpc("verify_admin_pin", {
      p_pin: parsed.data.admin_pin,
    });

    if (pinError) return { ok: false, error: pinError.message };
    if (!approver) return { ok: false, error: "Invalid admin PIN" };

    const { data, error } = await supabase.rpc("void_sale", {
      p_sale_id: parsed.data.sale_id,
      p_reason: parsed.data.reason,
      p_approved_by: approver,
    });

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Sale was not voided" };

    revalidatePath(POS_PATH);
    return { ok: true, data: { saleId: data, approvedBy: approver } };
  } catch (error) {
    return actionError(error);
  }
}

// ---------------------------------------------------------------------------
// Read-only POS queries
// ---------------------------------------------------------------------------

/** Active catalog with live stock counts for the cashier's assigned branch. */
export async function getPosCatalog(): Promise<ActionResult<PosProduct[]>> {
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };
    if (!profile.branch_id) return { ok: false, error: "Your account has no branch assigned" };

    const supabase = await createClient();
    const [productsResult, inventoryResult, categoriesResult] = await Promise.all([
      supabase
        .from("products")
        .select("id, sku, barcode, name, category_id, unit, selling_price")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("branch_inventory")
        .select("product_id, quantity")
        .eq("branch_id", profile.branch_id),
      supabase.from("categories").select("id, name"),
    ]);

    const loadError =
      productsResult.error ?? inventoryResult.error ?? categoriesResult.error;
    if (loadError) return { ok: false, error: loadError.message };

    const stock = new Map(
      (inventoryResult.data ?? []).map((row) => [row.product_id, row.quantity]),
    );
    const categoryNames = new Map(
      (categoriesResult.data ?? []).map((row) => [row.id, row.name]),
    );

    const catalog: PosProduct[] = (productsResult.data ?? []).map((product) => ({
      id: product.id,
      sku: product.sku,
      barcode: product.barcode,
      name: product.name,
      categoryName: categoryNames.get(product.category_id ?? "") ?? "Uncategorized",
      unit: product.unit,
      selling_price: Number(product.selling_price),
      stock: stock.get(product.id) ?? 0,
    }));

    return { ok: true, data: catalog };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Read-only stock counts for every branch other than the cashier's own.
 * Used to tell a customer whether a sister branch has an item without
 * allowing any cross-branch edits.
 */
export async function getOtherBranchStock(): Promise<ActionResult<OtherBranchStock[]>> {
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };
    if (!profile.branch_id) return { ok: false, error: "Your account has no branch assigned" };

    const supabase = await createClient();
    const [branchesResult, inventoryResult] = await Promise.all([
      supabase
        .from("branches")
        .select("id, name, code")
        .neq("id", profile.branch_id)
        .order("name"),
      supabase.from("branch_inventory").select("branch_id, product_id, quantity"),
    ]);

    const loadError = branchesResult.error ?? inventoryResult.error;
    if (loadError) return { ok: false, error: loadError.message };

    const rows = branchesResult.data ?? [];
    const quantitiesByBranch = new Map<string, Record<string, number>>();
    for (const branch of rows) quantitiesByBranch.set(branch.id, {});
    for (const row of inventoryResult.data ?? []) {
      const bucket = quantitiesByBranch.get(row.branch_id);
      if (bucket) bucket[row.product_id] = row.quantity;
    }

    const data: OtherBranchStock[] = rows.map((branch) => ({
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.code,
      quantities: quantitiesByBranch.get(branch.id) ?? {},
    }));

    return { ok: true, data };
  } catch (error) {
    return actionError(error);
  }
}

const limitSchema = z.number().int().min(1).max(100).default(25);

/** Recent sales for the cashier's branch (for reprint and void). */
export async function getRecentBranchSales(limitInput?: unknown): Promise<ActionResult<RecentSale[]>> {
  const parsedLimit = limitSchema.safeParse(limitInput ?? 25);
  if (!parsedLimit.success) return { ok: false, error: firstIssue(parsedLimit.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };
    if (!profile.branch_id) return { ok: false, error: "Your account has no branch assigned" };

    // Service-role read scoped to the caller's branch so the register can see
    // branch receipts, not just ones rung up on this login.
    const admin = createAdminClient();
    const { data: salesRows, error: salesError } = await admin
      .from("sales")
      .select("id, receipt_no, created_at, total_amount, payment_method, status, cashier_id")
      .eq("branch_id", profile.branch_id)
      .order("created_at", { ascending: false })
      .limit(parsedLimit.data);

    if (salesError) return { ok: false, error: salesError.message };

    const sales = salesRows ?? [];
    if (sales.length === 0) return { ok: true, data: [] };

    const saleIds = sales.map((sale) => sale.id);
    const cashierIds = Array.from(new Set(sales.map((sale) => sale.cashier_id)));

    const [itemsResult, profilesResult] = await Promise.all([
      admin.from("sale_items").select("sale_id, quantity").in("sale_id", saleIds),
      admin.from("profiles").select("id, full_name").in("id", cashierIds),
    ]);

    if (itemsResult.error) return { ok: false, error: itemsResult.error.message };
    if (profilesResult.error) return { ok: false, error: profilesResult.error.message };

    const itemCounts = new Map<string, number>();
    for (const row of itemsResult.data ?? []) {
      itemCounts.set(row.sale_id, (itemCounts.get(row.sale_id) ?? 0) + row.quantity);
    }
    const names = new Map(
      (profilesResult.data ?? []).map((row) => [row.id, row.full_name]),
    );

    const data: RecentSale[] = sales.map((sale) => ({
      id: sale.id,
      receipt_no: sale.receipt_no,
      created_at: sale.created_at,
      total_amount: Number(sale.total_amount),
      payment_method: sale.payment_method,
      status: sale.status,
      cashierName: names.get(sale.cashier_id) ?? "Unknown",
      itemCount: itemCounts.get(sale.id) ?? 0,
    }));

    return { ok: true, data };
  } catch (error) {
    return actionError(error);
  }
}

const saleIdSchema = z.uuid();

/** Full receipt payload for printing or reprinting a branch sale. */
export async function getSaleReceipt(saleIdInput: unknown): Promise<ActionResult<SaleReceipt>> {
  const parsed = saleIdSchema.safeParse(saleIdInput);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };

    const admin = createAdminClient();
    const { data: sale, error: saleError } = await admin
      .from("sales")
      .select("*")
      .eq("id", parsed.data)
      .maybeSingle();

    if (saleError) return { ok: false, error: saleError.message };
    if (!sale) return { ok: false, error: "Sale not found" };

    if (profile.role !== "admin" && sale.branch_id !== profile.branch_id) {
      return { ok: false, error: "Not authorized to view this sale" };
    }

    const [branchResult, itemsResult, cashierResult, voiderResult] = await Promise.all([
      admin.from("branches").select("name, code, address").eq("id", sale.branch_id).maybeSingle(),
      admin
        .from("sale_items")
        .select("product_id, quantity, unit_price, line_total")
        .eq("sale_id", sale.id),
      admin.from("profiles").select("full_name").eq("id", sale.cashier_id).maybeSingle(),
      sale.voided_by
        ? admin.from("profiles").select("full_name").eq("id", sale.voided_by).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const loadError =
      branchResult.error ?? itemsResult.error ?? cashierResult.error ?? voiderResult.error;
    if (loadError) return { ok: false, error: loadError.message };

    const items = itemsResult.data ?? [];
    const productIds = Array.from(new Set(items.map((item) => item.product_id)));
    const { data: products, error: productsError } =
      productIds.length > 0
        ? await admin.from("products").select("id, sku, name").in("id", productIds)
        : { data: [], error: null };
    if (productsError) return { ok: false, error: productsError.message };

    const productMap = new Map((products ?? []).map((product) => [product.id, product]));

    const receipt: SaleReceipt = {
      id: sale.id,
      receipt_no: sale.receipt_no,
      created_at: sale.created_at,
      branchName: branchResult.data?.name ?? "Branch",
      branchCode: branchResult.data?.code ?? "",
      branchAddress: branchResult.data?.address ?? null,
      cashierName: cashierResult.data?.full_name ?? "Cashier",
      status: sale.status,
      payment_method: sale.payment_method,
      subtotal: Number(sale.subtotal),
      tax_amount: Number(sale.tax_amount),
      discount_amount: Number(sale.discount_amount),
      total_amount: Number(sale.total_amount),
      amount_tendered: sale.amount_tendered == null ? null : Number(sale.amount_tendered),
      change_due: sale.change_due == null ? null : Number(sale.change_due),
      voidedByName: voiderResult.data?.full_name ?? null,
      items: items.map((item) => ({
        productName: productMap.get(item.product_id)?.name ?? "Unknown product",
        sku: productMap.get(item.product_id)?.sku ?? "",
        quantity: item.quantity,
        unit_price: Number(item.unit_price),
        line_total: Number(item.line_total),
      })),
    };

    return { ok: true, data: receipt };
  } catch (error) {
    return actionError(error);
  }
}
