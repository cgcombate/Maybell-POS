"use server";

import { revalidatePath } from "next/cache";

import { createClient, requireAdmin } from "@/lib/supabase/server";
import {
  createTransferSchema,
  transferIdSchema,
} from "@/lib/validators/transfers";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";

const TRANSFERS_PATH = "/transfers";

/**
 * Creates a pending transfer. No stock moves here: stock only changes when
 * `dispatch_transfer` / `receive_transfer` run.
 */
export async function createTransfer(
  input: unknown,
): Promise<ActionResult<{ transferId: string }>> {
  const parsed = createTransferSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await requireAdmin();
    const supabase = await createClient();

    const referenceNo = `TR-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const { data: transfer, error: headerError } = await supabase
      .from("stock_transfers")
      .insert({
        reference_no: referenceNo,
        from_branch_id: parsed.data.from_branch_id,
        to_branch_id: parsed.data.to_branch_id,
        notes: parsed.data.notes ?? null,
        created_by: profile.id,
        status: "pending",
      })
      .select("id")
      .single();

    if (headerError) return { ok: false, error: headerError.message };
    if (!transfer) return { ok: false, error: "Transfer was not created" };

    const { error: itemsError } = await supabase.from("stock_transfer_items").insert(
      parsed.data.items.map((item) => ({
        transfer_id: transfer.id,
        product_id: item.product_id,
        quantity: item.quantity,
      })),
    );

    if (itemsError) {
      // Best-effort cleanup so we never leave a header without lines.
      await supabase.from("stock_transfers").delete().eq("id", transfer.id);
      return { ok: false, error: itemsError.message };
    }

    revalidatePath(TRANSFERS_PATH);
    return { ok: true, data: { transferId: transfer.id } };
  } catch (error) {
    return actionError(error);
  }
}

/** Deducts stock from the source branch inside the database transaction. */
export async function dispatchTransfer(input: unknown): Promise<ActionResult> {
  const parsed = transferIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await requireAdmin();
    const supabase = await createClient();

    const { error } = await supabase.rpc("dispatch_transfer", {
      p_transfer_id: parsed.data.transfer_id,
      p_user_id: profile.id,
    });

    if (error) return { ok: false, error: error.message };

    revalidatePath(TRANSFERS_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Adds stock to the destination branch inside the database transaction. */
export async function receiveTransfer(input: unknown): Promise<ActionResult> {
  const parsed = transferIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await requireAdmin();
    const supabase = await createClient();

    const { error } = await supabase.rpc("receive_transfer", {
      p_transfer_id: parsed.data.transfer_id,
      p_user_id: profile.id,
    });

    if (error) return { ok: false, error: error.message };

    revalidatePath(TRANSFERS_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Cancels a transfer only while it is still pending (no stock has moved). */
export async function cancelTransfer(input: unknown): Promise<ActionResult> {
  const parsed = transferIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("stock_transfers")
      .update({ status: "cancelled" })
      .eq("id", parsed.data.transfer_id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Only pending transfers can be cancelled" };

    revalidatePath(TRANSFERS_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}
