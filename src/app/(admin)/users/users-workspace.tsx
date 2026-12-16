"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { KeyRound, Pencil, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { UserRole } from "@/types/database";

import { AdminPinForm, StaffForm } from "./users-forms";

export type BranchView = { id: string; name: string; code: string };

export type StaffView = {
  id: string;
  fullName: string;
  email: string | null;
  role: UserRole;
  branchId: string | null;
  branchName: string | null;
  isActive: boolean;
  isSelf: boolean;
};

type DialogState =
  | { type: "create" }
  | { type: "edit"; id: string }
  | { type: "pin" }
  | null;

export function UsersWorkspace({
  branches,
  staff,
  currentUserId,
  emailNotice,
}: {
  branches: BranchView[];
  staff: StaffView[];
  currentUserId: string;
  emailNotice: string | null;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const closeDialog = useCallback(() => setDialog(null), []);

  const handleSaved = useCallback(
    (message: string) => {
      setDialog(null);
      setNotice(message);
      router.refresh();
    },
    [router],
  );

  const editingStaff =
    dialog?.type === "edit"
      ? (staff.find((member) => member.id === dialog.id) ?? null)
      : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Users</h2>
          <span className="text-xs tabular-nums text-slate-500">
            {staff.length} staff account{staff.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              setNotice(null);
              setDialog({ type: "create" });
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Staff Member
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setNotice(null);
              setDialog({ type: "pin" });
            }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Update My Admin PIN
          </Button>
        </div>
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
        >
          {notice}
        </p>
      ) : null}

      {emailNotice ? (
        <p
          role="status"
          className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          {emailNotice}
        </p>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Staff Directory</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">
            {staff.filter((member) => member.isActive).length} active
          </span>
        </CardHeader>

        {staff.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">
            No staff accounts found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Assigned Branch</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell>
                      <div className="font-medium text-slate-900">
                        {member.fullName}
                        {member.isSelf ? (
                          <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                            (you)
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {member.id.slice(0, 8)}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                      {member.email ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={member.role === "admin" ? "info" : "neutral"}>
                        {member.role === "admin" ? "Admin" : "Cashier"}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-slate-700">
                      {member.branchName ?? "Unassigned"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={member.isActive ? "success" : "danger"}>
                        {member.isActive ? "Active" : "Disabled"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setNotice(null);
                            setDialog({ type: "edit", id: member.id });
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog
        open={dialog?.type === "create"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Add Staff Member"
        description="Creates a confirmed Supabase Auth account and staff profile."
      >
        {dialog?.type === "create" ? (
          <StaffForm
            key="create"
            mode="create"
            branches={branches}
            currentUserId={currentUserId}
            onCancel={closeDialog}
            onSaved={handleSaved}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "edit"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Edit Staff Member"
        description={editingStaff?.email ?? editingStaff?.fullName}
      >
        {dialog?.type === "edit" && editingStaff ? (
          <StaffForm
            key={editingStaff.id}
            mode="edit"
            staff={editingStaff}
            branches={branches}
            currentUserId={currentUserId}
            onCancel={closeDialog}
            onSaved={handleSaved}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "pin"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Update My Admin PIN"
        description="4–6 numeric digits for admin override approvals."
      >
        {dialog?.type === "pin" ? (
          <AdminPinForm onCancel={closeDialog} onSaved={handleSaved} />
        ) : null}
      </Dialog>
    </div>
  );
}
