import { redirect } from "next/navigation";

import { getCurrentProfile } from "@/lib/supabase/server";

import { AdminShell } from "./admin-shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Server-side role check in addition to the proxy guard.
  const profile = await getCurrentProfile();

  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/pos");

  return (
    <AdminShell fullName={profile.full_name} role={profile.role}>
      {children}
    </AdminShell>
  );
}
