import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import {
  createAdminClient,
  createClient,
  getAccountStatus,
} from "@/lib/supabase/server";

import { UsersWorkspace, type StaffView } from "./users-workspace";

type BranchRow = { id: string; name: string; code: string };

export default async function UsersPage() {
  const { profile, deactivated } = await getAccountStatus();
  if (!profile) redirect(deactivated ? "/login?error=deactivated" : "/login");

  const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const supabase = await createClient();

  const [branchesResult, profilesResult, authUsersOutcome] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    supabase
      .from("profiles")
      .select("id, full_name, role, branch_id, is_active")
      .order("full_name"),
    hasServiceRole
      ? createAdminClient()
          .auth.admin.listUsers({ page: 1, perPage: 1000 })
          .catch((error: unknown) => ({
            data: null,
            error: { message: error instanceof Error ? error.message : String(error) },
          }))
      : Promise.resolve(null),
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

  if (!hasServiceRole) {
    emailNotice =
      "SUPABASE_SERVICE_ROLE_KEY is not configured on the server, so staff emails are hidden and new accounts cannot be created.";
  } else if (authUsersOutcome?.error) {
    emailNotice = `Could not load staff emails: ${authUsersOutcome.error.message}`;
  } else if (authUsersOutcome?.data) {
    for (const user of authUsersOutcome.data.users) {
      if (user.email) emailMap.set(user.id, user.email);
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
