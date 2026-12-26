import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { getPublicEnv, getServiceRoleKey } from "@/lib/env";
import type { Database, Tables } from "@/types/database";

/**
 * Request-scoped Supabase client for Server Components, Server Actions and
 * Route Handlers. Uses the anon key + the caller's auth cookies, so all RLS
 * policies apply.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = getPublicEnv();

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where cookies are read-only.
          // The proxy/middleware refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Service-role client. Bypasses RLS — server-only. Use only for trusted
 * maintenance tasks (seeding, admin PIN checks, reports that must see all
 * branches). Never import from a client component.
 */
export function createAdminClient() {
  const { url } = getPublicEnv();

  return createSupabaseClient<Database>(url, getServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Profile = Tables<"profiles">;

export type AccountStatus = {
  profile: Profile | null;
  deactivated: boolean;
};

/**
 * Resolves the signed-in account state, distinguishing a deactivated profile
 * from a missing profile or an unauthenticated visitor.
 */
export async function getAccountStatus(): Promise<AccountStatus> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { profile: null, deactivated: false };

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) return { profile: null, deactivated: false };
  if (profile.is_active === false) return { profile: null, deactivated: true };

  return { profile, deactivated: false };
}

/** Returns the signed-in user's profile, or null when unauthenticated/inactive. */
export async function getCurrentProfile(): Promise<Profile | null> {
  const { profile } = await getAccountStatus();
  return profile;
}

/** Throws when the caller is not an active admin. For use in Server Actions. */
export async function requireAdmin(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile || profile.role !== "admin") {
    throw new Error("Forbidden: admin access required");
  }

  return profile;
}
