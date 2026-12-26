import { NextResponse, type NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/session";

const ADMIN_PREFIXES = [
  "/dashboard",
  "/inventory",
  "/transfers",
  "/users",
  "/reports",
  "/settings",
];

function isAdminPath(pathname: string) {
  return ADMIN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function homeFor(role: "admin" | "cashier") {
  return role === "admin" ? "/dashboard" : "/pos";
}

/**
 * Next 16 renamed middleware to proxy. Responsibilities:
 *  - refresh the Supabase session cookies
 *  - redirect unauthenticated users to /login
 *  - block cashiers from admin-only areas
 */
export async function proxy(request: NextRequest) {
  const { response, user, role, deactivated } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  const isLogin = pathname === "/login";

  // Unauthenticated: only /login is reachable.
  if (!user) {
    if (isLogin) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  // Authenticated but no active profile row: force the login screen to explain.
  if (!role) {
    const errorCode = deactivated ? "deactivated" : "profile";
    if (isLogin && request.nextUrl.searchParams.get("error") === errorCode) {
      return response;
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("error", errorCode);
    return NextResponse.redirect(url);
  }

  // Signed in: /login and / both bounce to the role home.
  if (isLogin || pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = homeFor(role);
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Cashiers cannot reach admin areas.
  if (role === "cashier" && isAdminPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/pos";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except Next internals, static assets and files with extensions.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
