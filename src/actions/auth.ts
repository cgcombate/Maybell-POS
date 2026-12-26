"use server";

import { redirect } from "next/navigation";

import { createClient, getAccountStatus } from "@/lib/supabase/server";
import { signInSchema } from "@/lib/validators/auth";
import { firstIssue, type ActionResult } from "@/types/actions";
import type { UserRole } from "@/types/database";

export type SignInState = { error: string | null };

const DEACTIVATED_MESSAGE = "Your account has been deactivated.";

function homeFor(role: UserRole) {
  return role === "admin" ? "/dashboard" : "/pos";
}

function isDeactivatedAuthError(message: string) {
  return /banned|deactivated/i.test(message);
}

/** Programmatic sign-in. Returns the role so callers can route the user. */
export async function signIn(input: unknown): Promise<ActionResult<{ role: UserRole }>> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return {
      ok: false,
      error: isDeactivatedAuthError(error.message) ? DEACTIVATED_MESSAGE : error.message,
    };
  }

  const { profile, deactivated } = await getAccountStatus();
  if (deactivated) {
    await supabase.auth.signOut();
    return { ok: false, error: DEACTIVATED_MESSAGE };
  }
  if (!profile) {
    await supabase.auth.signOut();
    return { ok: false, error: "No active profile is linked to this account." };
  }

  return { ok: true, data: { role: profile.role } };
}

/** Form action for /login (useActionState). Redirects on success. */
export async function signInAction(
  _prevState: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") || undefined,
  });

  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return {
      error: isDeactivatedAuthError(error.message) ? DEACTIVATED_MESSAGE : error.message,
    };
  }

  const { profile, deactivated } = await getAccountStatus();
  if (deactivated) {
    await supabase.auth.signOut();
    return { error: DEACTIVATED_MESSAGE };
  }
  if (!profile) {
    await supabase.auth.signOut();
    return { error: "No active profile is linked to this account." };
  }

  redirect(parsed.data.next ?? homeFor(profile.role));
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
