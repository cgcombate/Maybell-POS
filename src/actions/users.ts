"use server";

import { revalidatePath } from "next/cache";

import {
  createAdminClient,
  createClient,
  requireAdmin,
} from "@/lib/supabase/server";
import {
  adminPinSchema,
  createStaffSchema,
  updateStaffSchema,
} from "@/lib/validators/users";
import { actionError, firstIssue, type ActionResult } from "@/types/actions";

const USERS_PATH = "/users";

type DbError = { message: string; code?: string };

function dbError(error: DbError, fallback: string): string {
  if (error.code === "23505") return "That email or account already exists";
  if (error.code === "23503") return "The selected branch no longer exists";
  return error.message || fallback;
}

/**
 * Creates an Auth user with the service-role client, then upserts the matching
 * profiles row. The service-role key never leaves the server.
 */
export async function createStaffUser(
  input: unknown,
): Promise<ActionResult<{ userId: string }>> {
  const parsed = createStaffSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();

    let admin;
    try {
      admin = createAdminClient();
    } catch {
      return {
        ok: false,
        error:
          "Staff creation requires SUPABASE_SERVICE_ROLE_KEY in .env.local (server-only).",
      };
    }

    const { data: authData, error: authError } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.full_name },
    });

    if (authError) return { ok: false, error: authError.message };
    if (!authData.user) return { ok: false, error: "Auth user was not created" };

    const { error: profileError } = await admin.from("profiles").upsert(
      {
        id: authData.user.id,
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        branch_id: parsed.data.branch_id ?? null,
        is_active: parsed.data.is_active,
      },
      { onConflict: "id" },
    );

    if (profileError) {
      // Avoid leaving an auth user without a profile.
      await admin.auth.admin.deleteUser(authData.user.id).catch(() => undefined);
      return {
        ok: false,
        error: dbError(profileError, "Staff profile was not created"),
      };
    }

    revalidatePath(USERS_PATH);
    return { ok: true, data: { userId: authData.user.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateStaffUser(input: unknown): Promise<ActionResult> {
  const parsed = updateStaffSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    const current = await requireAdmin();

    if (parsed.data.id === current.id) {
      if (parsed.data.role !== "admin") {
        return { ok: false, error: "You cannot demote your own signed-in account" };
      }
      if (!parsed.data.is_active) {
        return { ok: false, error: "You cannot disable your own signed-in account" };
      }
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .update({
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        branch_id: parsed.data.branch_id ?? null,
        is_active: parsed.data.is_active,
      })
      .eq("id", parsed.data.id)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: dbError(error, "Staff member was not updated") };
    }
    if (!data) return { ok: false, error: "Staff member not found" };

    revalidatePath(USERS_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Rehashes the signed-in admin's 4–6 digit override PIN via pgcrypto. */
export async function changeAdminPin(input: unknown): Promise<ActionResult> {
  const parsed = adminPinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  try {
    await requireAdmin();
    const supabase = await createClient();

    const { error } = await supabase.rpc("update_admin_pin", {
      p_new_pin: parsed.data.new_pin,
    });

    if (error) {
      if (/update_admin_pin|schema cache/i.test(error.message)) {
        return {
          ok: false,
          error:
            "The update_admin_pin function is missing. Run supabase/migrations/0005_user_admin_tools.sql in Supabase.",
        };
      }
      return { ok: false, error: error.message };
    }

    revalidatePath(USERS_PATH);
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}
