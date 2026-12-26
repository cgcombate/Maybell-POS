"use server";

import { revalidatePath } from "next/cache";

import { createClient, requireAdmin } from "@/lib/supabase/server";
import {
  createBranchSchema,
  deleteBranchSchema,
  resetStoreDataSchema,
  updateBranchSchema,
} from "@/lib/validators/settings";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";

const SETTINGS_PATH = "/settings";

type DbError = { message: string; code?: string };

function rpcError(error: DbError, fnName: string): string {
  if (
    new RegExp(`${fnName}|schema cache|could not find the function`, "i").test(
      error.message,
    )
  ) {
    return `The ${fnName} function is missing. Run the database migrations in supabase/migrations/ (0001 through 0008) in Supabase SQL Editor.`;
  }
  return error.message;
}

function revalidateStorePaths() {
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/transfers");
  revalidatePath("/reports");
}

export async function createBranch(
  input: unknown,
): Promise<ActionResult<{ branchId: string }>> {
  const parsed = createBranchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("branches")
      .insert({
        name: parsed.data.name,
        code: parsed.data.code,
        address: parsed.data.address ?? null,
        is_warehouse: parsed.data.is_warehouse,
      })
      .select("id")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "That branch code already exists" };
      }
      return { ok: false, error: error.message };
    }
    if (!data) return { ok: false, error: "Branch was not created" };

    revalidateStorePaths();
    return { ok: true, data: { branchId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateBranch(
  input: unknown,
): Promise<ActionResult<{ branchId: string }>> {
  const parsed = updateBranchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("branches")
      .update({
        name: parsed.data.name,
        address: parsed.data.address ?? null,
      })
      .eq("id", parsed.data.id)
      .select("id")
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Branch not found" };

    revalidateStorePaths();
    return { ok: true, data: { branchId: data.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function deleteBranch(input: unknown): Promise<ActionResult<undefined>> {
  const parsed = deleteBranchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { error } = await supabase.rpc("safe_delete_branch", {
      p_branch_id: parsed.data.id,
    });

    if (error) return { ok: false, error: rpcError(error, "safe_delete_branch") };

    revalidateStorePaths();
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export type ResetStoreSummary = {
  scope: string;
  reset_at: string;
  cleared: Record<string, number>;
  kept: string[];
};

/**
 * Guarded data reset. The database function validates the admin PIN against
 * the caller's admin_pin_hash before deleting anything.
 */
export async function resetStoreData(
  input: unknown,
): Promise<ActionResult<ResetStoreSummary>> {
  const parsed = resetStoreDataSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("admin_reset_store_data", {
      p_admin_pin: parsed.data.admin_pin,
      p_scope: parsed.data.scope,
    });

    if (error) {
      return { ok: false, error: rpcError(error, "admin_reset_store_data") };
    }

    const payload = (data ?? null) as unknown as
      | (ResetStoreSummary & { ok?: boolean; error?: string; message?: string })
      | null;

    if (!payload || payload.ok === false || typeof payload.error === "string") {
      return {
        ok: false,
        error:
          typeof payload?.message === "string" ? payload.message : "Invalid admin PIN",
      };
    }

    revalidateStorePaths();
    return { ok: true, data: payload };
  } catch (error) {
    return actionError(error);
  }
}
