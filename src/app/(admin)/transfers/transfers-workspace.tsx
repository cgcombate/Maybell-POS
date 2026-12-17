"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import {
  ArrowRight,
  Eye,
  PackageCheck,
  Plus,
  Printer,
  Truck,
  XCircle,
} from "lucide-react";

import {
  cancelTransfer,
  dispatchTransfer,
  receiveTransfer,
} from "@/actions/transfers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { startNavigationProgress } from "@/components/ui/navigation-progress";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimePHT } from "@/lib/datetime";
import {
  TRANSFER_STATUS_META,
  TRANSFER_STATUS_TABS,
} from "@/lib/transfer-status";
import type { ActionResult } from "@/types/actions";
import type {
  BranchOption,
  ProductOption,
  StockMap,
  TransferStatusCounts,
  TransferStatusFilter,
  TransferView,
} from "@/types/transfers";

import { CreateTransferForm } from "./transfer-create-form";
import { TransferSlip } from "./transfer-slip";

function ErrorBanner({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
    >
      {message}
    </p>
  );
}

function NoticeBanner({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
    >
      {message}
    </p>
  );
}

function filterHref({
  branch,
  status,
  q,
}: {
  branch: string | null;
  status: TransferStatusFilter;
  q: string;
}) {
  const params = new URLSearchParams();
  if (branch) params.set("branch", branch);
  if (status !== "all") params.set("status", status);
  if (q.trim()) params.set("q", q.trim());
  const query = params.toString();
  return query ? `/transfers?${query}` : "/transfers";
}

export function TransfersWorkspace({
  branches,
  products,
  stock,
  transfers,
  statusCounts,
  selectedBranchId,
  selectedStatus,
  searchQuery,
}: {
  branches: BranchOption[];
  products: ProductOption[];
  stock: StockMap;
  transfers: TransferView[];
  statusCounts: TransferStatusCounts;
  selectedBranchId: string | null;
  selectedStatus: TransferStatusFilter;
  searchQuery: string;
}) {
  const router = useRouter();
  const [filterPending, startFilterTransition] = useTransition();

  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<TransferView | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TransferView | null>(null);
  const [cancelPending, setCancelPending] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runAction = useCallback(
    async (key: string, action: () => Promise<ActionResult>, successMessage: string) => {
      setPendingKey(key);
      setActionError(null);
      setNotice(null);
      const result = await action();
      setPendingKey(null);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setNotice(successMessage);
      router.refresh();
    },
    [router],
  );

  const handleDispatch = useCallback(
    (transfer: TransferView) => {
      void runAction(
        `dispatch:${transfer.id}`,
        () => dispatchTransfer({ transfer_id: transfer.id }),
        `Transfer ${transfer.referenceNo} dispatched. Source stock deducted.`,
      );
    },
    [runAction],
  );

  const handleReceive = useCallback(
    (transfer: TransferView) => {
      void runAction(
        `receive:${transfer.id}`,
        () => receiveTransfer({ transfer_id: transfer.id }),
        `Transfer ${transfer.referenceNo} received. Destination stock updated.`,
      );
    },
    [runAction],
  );

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget || cancelPending) return;
    setCancelPending(true);
    setCancelError(null);
    setActionError(null);
    setNotice(null);

    const result = await cancelTransfer({ transfer_id: cancelTarget.id });
    setCancelPending(false);

    if (!result.ok) {
      setCancelError(result.error);
      return;
    }

    const referenceNo = cancelTarget.referenceNo;
    setCancelTarget(null);
    setNotice(`Transfer ${referenceNo} cancelled.`);
    router.refresh();
  }, [cancelTarget, cancelPending, router]);

  const hasFilter = Boolean(selectedBranchId || searchQuery.trim() || selectedStatus !== "all");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Stock Transfers</h2>
          <span className="text-xs tabular-nums text-slate-500">
            {transfers.length} transfer{transfers.length === 1 ? "" : "s"} shown
          </span>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setNotice(null);
            setActionError(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          New Transfer
        </Button>
      </div>

      {actionError ? <ErrorBanner message={actionError} /> : null}
      {notice ? <NoticeBanner message={notice} /> : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          const branch = String(formData.get("branch") ?? "").trim() || null;
          const q = String(formData.get("q") ?? "").trim();
          startNavigationProgress();
          startFilterTransition(() => {
            router.push(
              filterHref({ branch, status: selectedStatus, q }),
              { scroll: false },
            );
          });
        }}
        className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2"
      >
        {selectedStatus !== "all" ? (
          <input type="hidden" name="status" value={selectedStatus} />
        ) : null}
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Branch
          <Select name="branch" defaultValue={selectedBranchId ?? ""} className="w-44">
            <option value="">All Branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} ({branch.code})
              </option>
            ))}
          </Select>
        </label>
        <label className="flex w-full min-w-0 items-center gap-2 text-xs font-medium text-slate-600 sm:w-auto sm:flex-1">
          Ref #
          <Input
            name="q"
            defaultValue={searchQuery}
            placeholder="Search transfer reference"
            className="w-full min-w-40 font-mono text-xs"
          />
        </label>
        <Button type="submit" size="sm" variant="secondary" loading={filterPending} loadingText="Filtering...">
          Apply
        </Button>
        {hasFilter ? (
          <Link
            href="/transfers"
            className="inline-flex h-7 items-center rounded px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            Clear
          </Link>
        ) : null}
      </form>

      <div className="flex flex-wrap items-center gap-1.5">
        {TRANSFER_STATUS_TABS.map((tab) => {
          const active = selectedStatus === tab.value;
          return (
            <Link
              key={tab.value}
              href={filterHref({
                branch: selectedBranchId,
                status: tab.value,
                q: searchQuery,
              })}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors",
                active
                  ? "border-blue-700 bg-blue-700 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "font-mono text-[11px] tabular-nums",
                  active ? "text-blue-100" : "text-slate-500",
                )}
              >
                {statusCounts[tab.value]}
              </span>
            </Link>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Transfers</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">
            {transfers.length} shown
          </span>
        </CardHeader>

        {transfers.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">
            No stock transfers match the current filter.
          </p>
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Ref #</TableHead>
                  <TableHead>From → To</TableHead>
                  <TableHead className="text-right">Items</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created At</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transfers.map((transfer) => {
                  const statusMeta = TRANSFER_STATUS_META[transfer.status];
                  const dispatchKey = `dispatch:${transfer.id}`;
                  const receiveKey = `receive:${transfer.id}`;
                  const busy = pendingKey !== null;

                  return (
                    <TableRow key={transfer.id}>
                      <TableCell>
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {transfer.referenceNo}
                        </div>
                        {transfer.notes ? (
                          <div
                            className="max-w-48 truncate text-[11px] text-slate-500"
                            title={transfer.notes}
                          >
                            {transfer.notes}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-medium text-slate-900">
                            {transfer.fromBranchName}
                          </span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="font-medium text-slate-900">
                            {transfer.toBranchName}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {transfer.fromBranchCode} → {transfer.toBranchCode}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="font-mono text-xs tabular-nums text-slate-900">
                          {transfer.items.length} line{transfer.items.length === 1 ? "" : "s"}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-slate-500">
                          {transfer.totalUnits} unit{transfer.totalUnits === 1 ? "" : "s"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-slate-600">
                        {formatDateTimePHT(transfer.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {transfer.status === "pending" ? (
                            <>
                              <Button
                                size="sm"
                                loading={pendingKey === dispatchKey}
                                loadingText="Dispatching..."
                                disabled={busy}
                                onClick={() => handleDispatch(transfer)}
                              >
                                <Truck className="h-3.5 w-3.5" />
                                Dispatch
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() => {
                                  setCancelError(null);
                                  setActionError(null);
                                  setCancelTarget(transfer);
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            </>
                          ) : null}

                          {transfer.status === "in_transit" ? (
                            <Button
                              size="sm"
                              loading={pendingKey === receiveKey}
                              loadingText="Receiving..."
                              disabled={busy}
                              onClick={() => handleReceive(transfer)}
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              Confirm Receive
                            </Button>
                          ) : null}

                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setDetail(transfer)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View / Print Slip
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {/* Create transfer */}
      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New Stock Transfer"
        description="Create a pending transfer. Stock moves only on dispatch and receipt."
        className="max-w-3xl"
      >
        {createOpen ? (
          <CreateTransferForm
            branches={branches}
            products={products}
            stock={stock}
            onCancel={() => setCreateOpen(false)}
            onCreated={() => {
              setCreateOpen(false);
              setNotice("Transfer created as pending.");
              router.refresh();
            }}
          />
        ) : null}
      </Dialog>

      {/* Transfer detail + print */}
      <Dialog
        open={Boolean(detail)}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={detail ? `Transfer ${detail.referenceNo}` : "Transfer"}
        description={
          detail ? `${detail.fromBranchName} → ${detail.toBranchName}` : undefined
        }
        className="max-w-2xl"
      >
        {detail ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant={TRANSFER_STATUS_META[detail.status].variant}>
                  {TRANSFER_STATUS_META[detail.status].label}
                </Badge>
                <span className="font-mono text-xs text-slate-500">
                  {detail.referenceNo}
                </span>
              </div>
              <span className="text-xs tabular-nums text-slate-500">
                {detail.items.length} line{detail.items.length === 1 ? "" : "s"} ·{" "}
                {detail.totalUnits} unit{detail.totalUnits === 1 ? "" : "s"}
              </span>
            </div>

            <dl className="grid gap-x-4 gap-y-2 rounded border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Route</dt>
                <dd className="font-medium text-slate-900">
                  {detail.fromBranchName}{" "}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({detail.fromBranchCode})
                  </span>{" "}
                  → {detail.toBranchName}{" "}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({detail.toBranchCode})
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Created</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatDateTimePHT(detail.createdAt)} · {detail.createdByName}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Dispatched</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatDateTimePHT(detail.dispatchedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Received</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatDateTimePHT(detail.receivedAt)}
                  {detail.receivedByName ? ` · ${detail.receivedByName}` : ""}
                </dd>
              </div>
              {detail.notes ? (
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Notes</dt>
                  <dd className="text-slate-900">{detail.notes}</dd>
                </div>
              ) : null}
            </dl>

            <div className="overflow-auto rounded border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>SKU</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead>Unit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono text-xs text-slate-600">
                        {item.sku}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {item.name}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-medium tabular-nums text-slate-900">
                        {item.quantity}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{item.unit}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex justify-end gap-1.5 border-t border-slate-200 pt-3">
              <Button variant="secondary" size="sm" onClick={() => setDetail(null)}>
                Close
              </Button>
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                Print Slip
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Cancel confirmation */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open && !cancelPending) {
            setCancelTarget(null);
            setCancelError(null);
          }
        }}
        title="Cancel Transfer"
        description={cancelTarget?.referenceNo}
      >
        {cancelTarget ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Cancel pending transfer{" "}
              <span className="font-mono font-medium text-slate-900">
                {cancelTarget.referenceNo}
              </span>{" "}
              from {cancelTarget.fromBranchName} to {cancelTarget.toBranchName}? No stock has
              moved yet.
            </p>
            {cancelError ? <ErrorBanner message={cancelError} /> : null}
            <div className="flex justify-end gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={cancelPending}
                onClick={() => {
                  setCancelTarget(null);
                  setCancelError(null);
                }}
              >
                Keep Transfer
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={cancelPending}
                loadingText="Cancelling..."
                onClick={() => void handleConfirmCancel()}
              >
                Cancel Transfer
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Print-only manifest */}
      {detail ? <TransferSlip transfer={detail} /> : null}
    </div>
  );
}
