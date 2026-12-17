"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import {
  Database,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";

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
import type { ResetScope } from "@/lib/validators/settings";

import {
  BranchForm,
  DeleteBranchDialog,
  ResetStoreDialog,
} from "./settings-forms";

export type BranchSettingsView = {
  id: string;
  name: string;
  code: string;
  address: string | null;
  isWarehouse: boolean;
  staffCount: number;
  activeSkuCount: number;
};

export type DatabaseOverview = {
  branches: number;
  products: number;
  completedSales: number;
  voidedSales: number;
  cashShifts: number;
  transfers: number;
};

type DialogState =
  | { type: "branch-create" }
  | { type: "branch-edit"; id: string }
  | { type: "branch-delete"; id: string }
  | { type: "reset"; scope: ResetScope }
  | null;

const OVERVIEW_ITEMS: Array<{
  key: keyof DatabaseOverview;
  label: string;
}> = [
  { key: "branches", label: "Branches" },
  { key: "products", label: "Products" },
  { key: "completedSales", label: "Completed Sales" },
  { key: "voidedSales", label: "Voided Sales" },
  { key: "cashShifts", label: "Cash Shifts" },
  { key: "transfers", label: "Transfers" },
];

export function SettingsWorkspace({
  branches,
  overview,
}: {
  branches: BranchSettingsView[];
  overview: DatabaseOverview;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const closeDialog = useCallback(() => setDialog(null), []);

  const handleDone = useCallback(
    (message: string) => {
      setDialog(null);
      setNotice(message);
      router.refresh();
    },
    [router],
  );

  const editingBranch =
    dialog?.type === "branch-edit"
      ? (branches.find((branch) => branch.id === dialog.id) ?? null)
      : null;
  const deletingBranch =
    dialog?.type === "branch-delete"
      ? (branches.find((branch) => branch.id === dialog.id) ?? null)
      : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Settings</h2>
          <span className="text-xs tabular-nums text-slate-500">
            {branches.length} branch{branches.length === 1 ? "" : "es"}
          </span>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setNotice(null);
            setDialog({ type: "branch-create" });
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Branch
        </Button>
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
        >
          {notice}
        </p>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Store Branches</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">
            {branches.length} total
          </span>
        </CardHeader>

        {branches.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">
            No branches configured.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Name</TableHead>
                  <TableHead>Address / Code</TableHead>
                  <TableHead className="text-right">Staff</TableHead>
                  <TableHead className="text-right">Active Stock SKUs</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.map((branch) => (
                  <TableRow key={branch.id}>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-900">
                          {branch.name}
                        </span>
                        {branch.isWarehouse ? (
                          <Badge variant="info">Warehouse</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs text-slate-700">
                        {branch.address ?? "—"}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {branch.code}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">
                      {branch.staffCount}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">
                      {branch.activeSkuCount}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setNotice(null);
                            setDialog({ type: "branch-edit", id: branch.id });
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setNotice(null);
                            setDialog({ type: "branch-delete", id: branch.id });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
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

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" />
              Database Overview
            </span>
          </CardTitle>
          <span className="text-xs text-slate-500">Read-only counts</span>
        </CardHeader>
        <dl className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6">
          {OVERVIEW_ITEMS.map((item) => (
            <div key={item.key} className="bg-white px-3 py-2.5">
              <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                {item.label}
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-semibold leading-tight tabular-nums text-slate-900">
                {overview[item.key]}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <section className="space-y-3 rounded-md border border-red-200 bg-red-50/40 p-3">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div>
            <h2 className="text-sm font-semibold text-red-800">Danger Zone</h2>
            <p className="text-xs text-red-700">
              Destructive resets require an exact confirmation phrase and your
              current admin override PIN. This cannot be undone.
            </p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-md border border-red-200 bg-white p-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Reset Transactions &amp; Stock Counts
            </h3>
            <p className="text-xs text-slate-600">
              Clears all sales, sale items, stock transfers, inventory ledger
              entries, cash shifts, and branch stock counts.
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              Keeps branches, staff logins, and products.
            </p>
            <div className="pt-1">
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setNotice(null);
                  setDialog({ type: "reset", scope: "transactions_only" });
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset transactions
              </Button>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-red-200 bg-white p-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Full Store Reset (Transactions + Products)
            </h3>
            <p className="text-xs text-slate-600">
              Clears everything in the transaction reset plus the entire product
              catalog.
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              Keeps only branches and staff logins.
            </p>
            <div className="pt-1">
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setNotice(null);
                  setDialog({ type: "reset", scope: "transactions_and_products" });
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset full store
              </Button>
            </div>
          </div>
        </div>
      </section>

      <Dialog
        open={dialog?.type === "branch-create"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Add Branch"
        description="Create a store or warehouse location."
      >
        {dialog?.type === "branch-create" ? (
          <BranchForm
            key="create"
            mode="create"
            onCancel={closeDialog}
            onDone={handleDone}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "branch-edit"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Edit Branch"
        description={editingBranch?.code}
      >
        {dialog?.type === "branch-edit" && editingBranch ? (
          <BranchForm
            key={editingBranch.id}
            mode="edit"
            branch={editingBranch}
            onCancel={closeDialog}
            onDone={handleDone}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "branch-delete"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title="Delete Branch"
        description={deletingBranch?.code}
      >
        {dialog?.type === "branch-delete" && deletingBranch ? (
          <DeleteBranchDialog
            key={deletingBranch.id}
            branch={deletingBranch}
            onCancel={closeDialog}
            onDone={handleDone}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "reset"}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title={
          dialog?.type === "reset" && dialog.scope === "transactions_and_products"
            ? "Full Store Reset"
            : "Reset Transactions & Stock Counts"
        }
        description="Admin override PIN required. This action is permanent."
      >
        {dialog?.type === "reset" ? (
          <ResetStoreDialog
            key={dialog.scope}
            scope={dialog.scope}
            onCancel={closeDialog}
            onDone={handleDone}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
