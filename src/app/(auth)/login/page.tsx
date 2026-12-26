import { redirect } from "next/navigation";

import { LoginForm } from "./login-form";
import { getCurrentProfile } from "@/lib/supabase/server";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error, next } = await searchParams;
  const profile = await getCurrentProfile();

  if (profile) redirect(profile.role === "admin" ? "/dashboard" : "/pos");

  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : undefined;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm rounded-md border border-slate-300 bg-white p-6">
        <div className="mb-5">
          <h1 className="text-base font-semibold tracking-tight text-slate-900">
            Maybell POS
          </h1>
          <p className="mt-1 text-xs text-slate-500">Sign in to continue</p>
        </div>
        {error === "deactivated" ? (
          <p
            role="alert"
            className="mb-4 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            Your account has been deactivated.
          </p>
        ) : null}
        {error === "profile" ? (
          <p
            role="alert"
            className="mb-4 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            Your account has no active profile. Ask an admin to set up your profile, then
            sign in again.
          </p>
        ) : null}
        <LoginForm next={safeNext} />
      </div>
    </main>
  );
}
