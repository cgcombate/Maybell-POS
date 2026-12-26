import { redirect } from "next/navigation";

import { getAccountStatus } from "@/lib/supabase/server";

export default async function Home() {
  const { profile, deactivated } = await getAccountStatus();

  if (!profile) redirect(deactivated ? "/login?error=deactivated" : "/login");

  redirect(profile.role === "admin" ? "/dashboard" : "/pos");
}
