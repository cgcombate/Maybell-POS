"use server";

import { redirect } from "next/navigation";

import { createClient, getCurrentProfile } from "@/lib/supabase/server";
import { signInSchema } from "@/lib/validators/auth";
import { firstIssue, type ActionResult } from "@/types/actions";
import type { UserRole } from "@/types/database";

export type SignInState = { error: string | null };

function homeFor(role: UserRole) {
  return role === "admin" ? "/dashboard" : "/pos";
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

  if (error) return { ok: false, error: error.message };

  const profile = await getCurrentProfile();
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

  if (error) return { error: error.message };

  const profile = await getCurrentProfile();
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
