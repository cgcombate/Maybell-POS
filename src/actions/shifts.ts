"use server";

import { revalidatePath } from "next/cache";

import { createClient, getCurrentProfile } from "@/lib/supabase/server";
import { closeShiftSchema, openShiftSchema } from "@/lib/validators/shifts";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";

const POS_PATH = "/pos";

export type ShiftView = {
  id: string;
  branch_id: string;
  cashier_id: string;
  opened_at: string | null;
  starting_cash: number;
  status: string;
};

export type ClosedShiftSummary = {
  shiftId: string;
  expectedCash: number;
  countedCash: number;
  variance: number;
};

function toShiftView(row: {
  id: string;
  branch_id: string;
  cashier_id: string;
  opened_at: string | null;
  starting_cash: number;
  status: string;
}): ShiftView {
  return {
    id: row.id,
    branch_id: row.branch_id,
    cashier_id: row.cashier_id,
    opened_at: row.opened_at,
    starting_cash: Number(row.starting_cash),
    status: row.status,
  };
}

export async function getActiveShift(): Promise<ActionResult<ShiftView | null>> {
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("cash_shifts")
      .select("id, branch_id, cashier_id, opened_at, starting_cash, status")
      .eq("cashier_id", profile.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    return { ok: true, data: data ? toShiftView(data) : null };
  } catch (error) {
    return actionError(error);
  }
}

/** Opens a cash shift for the signed-in cashier with their starting float. */
export async function openShift(input: unknown): Promise<ActionResult<ShiftView>> {
  const parsed = openShiftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };
    if (!profile.branch_id) return { ok: false, error: "Your account has no branch assigned" };

    const supabase = await createClient();
    const { data: existing, error: existingError } = await supabase
      .from("cash_shifts")
      .select("id")
      .eq("cashier_id", profile.id)
      .eq("status", "open")
      .limit(1)
      .maybeSingle();

    if (existingError) return { ok: false, error: existingError.message };
    if (existing) return { ok: false, error: "You already have an open shift" };

    const { data, error } = await supabase
      .from("cash_shifts")
      .insert({
        branch_id: profile.branch_id,
        cashier_id: profile.id,
        starting_cash: parsed.data.starting_cash,
        status: "open",
      })
      .select("id, branch_id, cashier_id, opened_at, starting_cash, status")
      .single();

    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Shift was not created" };

    revalidatePath(POS_PATH);
    return { ok: true, data: toShiftView(data) };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Closes the cashier's open shift. Expected cash = starting float + completed
 * cash sales on this shift (voided sales are excluded).
 */
export async function closeShift(input: unknown): Promise<ActionResult<ClosedShiftSummary>> {
  const parsed = closeShiftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: "Not authenticated" };

    const supabase = await createClient();
    const { data: shift, error: shiftError } = await supabase
      .from("cash_shifts")
      .select("id, starting_cash, status")
      .eq("cashier_id", profile.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (shiftError) return { ok: false, error: shiftError.message };
    if (!shift) return { ok: false, error: "No open shift to close" };

    const { data: cashSales, error: salesError } = await supabase
      .from("sales")
      .select("total_amount")
      .eq("shift_id", shift.id)
      .eq("status", "completed")
      .eq("payment_method", "cash");

    if (salesError) return { ok: false, error: salesError.message };

    const cashTotal = (cashSales ?? []).reduce(
      (sum, row) => sum + Number(row.total_amount),
      0,
    );
    const expectedCash =
      Math.round((Number(shift.starting_cash) + cashTotal + Number.EPSILON) * 100) / 100;
    const countedCash = Math.round((parsed.data.counted_cash + Number.EPSILON) * 100) / 100;
    const variance = Math.round((countedCash - expectedCash + Number.EPSILON) * 100) / 100;

    const { data: closed, error: closeError } = await supabase
      .from("cash_shifts")
      .update({
        closed_at: new Date().toISOString(),
        expected_cash: expectedCash,
        counted_cash: countedCash,
        status: "closed",
      })
      .eq("id", shift.id)
      .eq("cashier_id", profile.id)
      .eq("status", "open")
      .select("id")
      .maybeSingle();

    if (closeError) return { ok: false, error: closeError.message };
    if (!closed) return { ok: false, error: "Shift could not be closed" };

    revalidatePath(POS_PATH);
    return {
      ok: true,
      data: { shiftId: closed.id, expectedCash, countedCash, variance },
    };
  } catch (error) {
    return actionError(error);
  }
}
