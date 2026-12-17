"use server";

import { revalidatePath } from "next/cache";

import { createClient, requireAdmin } from "@/lib/supabase/server";
import {
  archiveProductSchema,
  categorySchema,
  createProductSchema,
  deleteProductSchema,
  stockAdjustmentSchema,
  supplierSchema,
  updateProductSchema,
} from "@/lib/validators/inventory";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";

const INVENTORY_PATH = "/inventory";

type DbError = { message: string; code?: string };

function dbError(error: DbError, duplicateMessage = "That value already exists"): string {
  if (error.code === "23505") return duplicateMessage;
  if (error.code === "23503") return "The selected category or supplier no longer exists";
  return error.message;
}

export async function createProduct(
  input: unknown,
): Promise<ActionResult<{ productId: string }>> {
  const parsed = createProductSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("products")
      .insert(parsed.data)
      .select("id")
      .single();

    if (error) {
      return { ok: false, error: dbError(error, "That SKU or barcode already exists") };
    }
    if (!data) return { ok: false, error: "Product was not created" };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { productId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateProduct(
  input: unknown,
): Promise<ActionResult<{ productId: string }>> {
  const parsed = updateProductSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { id, ...patch } = parsed.data;
    const { data, error } = await supabase
      .from("products")
      .update(patch)
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: dbError(error, "That SKU or barcode already exists") };
    }
    if (!data) return { ok: false, error: "Product not found" };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { productId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

/** Soft delete: archived products stay in the catalog for historical sales. */
export async function archiveProduct(input: unknown): Promise<ActionResult> {
  const parsed = archiveProductSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("products")
      .update({ is_active: false })
      .eq("id", parsed.data.id)
      .select("id")
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Product not found" };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function createCategory(
  input: unknown,
): Promise<ActionResult<{ categoryId: string }>> {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("categories")
      .insert(parsed.data)
      .select("id")
      .single();

    if (error) {
      return { ok: false, error: dbError(error, "That category already exists") };
    }
    if (!data) return { ok: false, error: "Category was not created" };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { categoryId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function createSupplier(
  input: unknown,
): Promise<ActionResult<{ supplierId: string }>> {
  const parsed = supplierSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("suppliers")
      .insert(parsed.data)
      .select("id")
      .single();

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Supplier was not created" };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { supplierId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * The ONLY stock write path in the app. The database function verifies the
 * caller is an admin, upserts branch_inventory, rejects negative balances and
 * writes the inventory_ledger row in the same transaction.
 */
export async function adjustStock(
  input: unknown,
): Promise<ActionResult<{ balance: number }>> {
  const parsed = stockAdjustmentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("adjust_stock", {
      p_branch_id: parsed.data.branch_id,
      p_product_id: parsed.data.product_id,
      p_delta: parsed.data.delta,
      p_reason: parsed.data.reason,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) return { ok: false, error: error.message };

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { balance: data } };
  } catch (error) {
    return actionError(error);
  }
}

export type DeleteProductResult =
  | { ok: true; data: { productId: string } }
  | { ok: false; error: string; hasHistory: boolean };

/**
 * Hard-deletes an unused product via the admin-only safe_delete_product RPC.
 * Products referenced by sales or transfer history are rejected so the UI can
 * offer Archive / Deactivate instead.
 */
export async function deleteProduct(input: unknown): Promise<DeleteProductResult> {
  const parsed = deleteProductSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssue(parsed.error), hasHistory: false };
  }

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("safe_delete_product", {
      p_product_id: parsed.data.id,
    });

    if (error) {
      if (/safe_delete_product|schema cache|does not exist/i.test(error.message)) {
        return {
          ok: false,
          hasHistory: false,
          error:
            "The safe_delete_product function is missing. Run supabase/migrations/0007_admin_data_management.sql in Supabase SQL Editor.",
        };
      }
      const hasHistory = /PRODUCT_HAS_HISTORY/i.test(error.message);
      return { ok: false, error: error.message, hasHistory };
    }

    revalidatePath(INVENTORY_PATH);
    return { ok: true, data: { productId: data ?? parsed.data.id } };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unexpected error",
      hasHistory: false,
    };
  }
}

// ---------------------------------------------------------------------------
// Form actions (useActionState) — thin wrappers around the programmatic API.
// ---------------------------------------------------------------------------

export type InventoryFormState = { error: string | null; message: string | null };

function readText(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" ? value : null;
}

function readOptionalText(formData: FormData, key: string): string | null {
  const value = readText(formData, key)?.trim();
  return value ? value : null;
}

function productFormInput(formData: FormData) {
  return {
    id: readOptionalText(formData, "id") ?? undefined,
    name: readText(formData, "name") ?? "",
    sku: readText(formData, "sku") ?? "",
    barcode: readOptionalText(formData, "barcode"),
    category_id: readOptionalText(formData, "category_id"),
    supplier_id: readOptionalText(formData, "supplier_id"),
    unit: readText(formData, "unit") ?? "pcs",
    cost_price: readText(formData, "cost_price") ?? 0,
    selling_price: readText(formData, "selling_price") ?? 0,
    min_stock_level: readText(formData, "min_stock_level") ?? 5,
    is_active: formData.get("is_active") === "on",
  };
}

function toFormState(result: ActionResult<unknown>, message: string): InventoryFormState {
  return result.ok ? { error: null, message } : { error: result.error, message: null };
}

export async function createProductFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(await createProduct(productFormInput(formData)), "Product created");
}

export async function updateProductFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(await updateProduct(productFormInput(formData)), "Product updated");
}

export async function archiveProductFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(
    await archiveProduct({ id: readOptionalText(formData, "id") }),
    "Product archived",
  );
}

export async function createCategoryFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(
    await createCategory({ name: readText(formData, "name") ?? "" }),
    "Category created",
  );
}

export async function createSupplierFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(
    await createSupplier({
      name: readText(formData, "name") ?? "",
      contact_info: readOptionalText(formData, "contact_info"),
    }),
    "Supplier created",
  );
}

export async function adjustStockFormAction(
  _prev: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  return toFormState(
    await adjustStock({
      branch_id: readText(formData, "branch_id"),
      product_id: readText(formData, "product_id"),
      delta: readText(formData, "delta"),
      reason: readText(formData, "reason"),
      notes: readOptionalText(formData, "notes"),
    }),
    "Stock adjusted",
  );
}
