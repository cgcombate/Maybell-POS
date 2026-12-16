import { redirect } from "next/navigation";

import { getCurrentProfile } from "@/lib/supabase/server";

export default async function Home() {
  const profile = await getCurrentProfile();

  if (!profile) redirect("/login");

  redirect(profile.role === "admin" ? "/dashboard" : "/pos");
}
