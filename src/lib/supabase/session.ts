import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getPublicEnv } from "@/lib/env";
import type { Database, UserRole } from "@/types/database";

export interface SessionInfo {
  response: NextResponse;
  user: { id: string; email?: string } | null;
  role: UserRole | null;
  deactivated: boolean;
}

/**
 * Refreshes the Supabase auth cookies for this request and resolves the
 * caller's role from `profiles`. Used by src/proxy.ts (Next 16's renamed
 * middleware) so the role guard always sees a fresh session.
 */
export async function updateSession(request: NextRequest): Promise<SessionInfo> {
  let response = NextResponse.next({ request });
  const { url, anonKey } = getPublicEnv();

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { response, user: null, role: null, deactivated: false };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .maybeSingle();

  const deactivated = Boolean(profile && profile.is_active === false);
  const role = profile && profile.is_active !== false ? profile.role : null;

  return { response, user: { id: user.id, email: user.email }, role, deactivated };
}
