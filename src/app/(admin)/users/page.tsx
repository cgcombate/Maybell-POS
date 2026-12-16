import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import {
  createAdminClient,
  createClient,
  getCurrentProfile,
} from "@/lib/supabase/server";

import { UsersWorkspace, type StaffView } from "./users-workspace";

type BranchRow = { id: string; name: string; code: string };

export default async function UsersPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");

  const supabase = await createClient();
  const [branchesResult, profilesResult] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    supabase
      .from("profiles")
      .select("id, full_name, role, branch_id, is_active")
      .order("full_name"),
  ]);

  const loadError = branchesResult.error ?? profilesResult.error;
  if (loadError) {
    return (
      <Card className="p-4">
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          Could not load users: {loadError.message}
        </p>
      </Card>
    );
  }

  const branches = (branchesResult.data ?? []) as BranchRow[];
  const profiles = profilesResult.data ?? [];

  const emailMap = new Map<string, string>();
  let emailNotice: string | null = null;

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    emailNotice =
      "SUPABASE_SERVICE_ROLE_KEY is not configured on the server, so staff emails are hidden and new accounts cannot be created.";
  } else {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (error) {
        emailNotice = `Could not load staff emails: ${error.message}`;
      } else {
        for (const user of data.users) {
          if (user.email) emailMap.set(user.id, user.email);
        }
      }
    } catch (error) {
      emailNotice = `Could not load staff emails: ${
        error instanceof Error ? error.message : String(error)
      }`;
    }
  }

  const branchMap = new Map(branches.map((branch) => [branch.id, branch.name]));
  const staff: StaffView[] = profiles.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    email: emailMap.get(row.id) ?? null,
    role: row.role,
    branchId: row.branch_id,
    branchName: row.branch_id
      ? (branchMap.get(row.branch_id) ?? "Unknown branch")
      : null,
    isActive: row.is_active !== false,
    isSelf: row.id === profile.id,
  }));

  return (
    <UsersWorkspace
      branches={branches}
      staff={staff}
      currentUserId={profile.id}
      emailNotice={emailNotice}
    />
  );
}
