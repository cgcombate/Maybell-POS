"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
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

import {
  AdjustmentForm,
  ArchiveProductForm,
  CategoryForm,
  DeleteProductDialog,
  ProductForm,
  SupplierForm,
} from "./inventory-forms";

export type BranchView = { id: string; name: string; code: string };
export type CatalogOption = { id: string; name: string };

export type ProductView = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  category_id: string | null;
  supplier_id: string | null;
  unit: string;
  cost_price: number;
  selling_price: number;
  min_stock_level: number;
  is_active: boolean | null;
  categoryName: string;
  supplierName: string;
  quantities: Record<string, number>;
};

export type LedgerView = {
  id: string;
  created_at: string | null;
  productName: string;
  branchName: string;
  delta: number;
  reason: string;
  notes: string | null;
};

type DialogState =
  | { type: "product"; productId?: string }
  | { type: "catalog" }
  | { type: "adjust"; productId?: string }
  | { type: "delete"; productId: string }
  | null;

const LEDGER_LIMIT = 50;

function formatMoney(value: number) {
  return Number(value).toFixed(2);
}

function formatTimestamp(value: string | null) {
  return value ? value.slice(0, 16).replace("T", " ") : "—";
}

function stockStatus(qty: number, minStock: number) {
  if (qty <= 0) return { label: "Out", variant: "danger" as const };
  if (qty <= minStock) return { label: "Low", variant: "warning" as const };
  return { label: "In Stock", variant: "success" as const };
}

export function InventoryWorkspace({
  branches,
  categories,
  suppliers,
  products,
  ledgerRows,
  ledgerTotal,
  selectedBranchId,
  selectedBranchName,
  searchQuery,
  initialEditProductId,
  clearEditHref,
}: {
  branches: BranchView[];
  categories: CatalogOption[];
  suppliers: CatalogOption[];
  products: ProductView[];
  ledgerRows: LedgerView[];
  ledgerTotal: number;
  selectedBranchId: string | null;
  selectedBranchName: string | null;
  searchQuery: string;
  initialEditProductId: string | null;
  clearEditHref: string;
}) {
  const router = useRouter();
  const [filterPending, startFilterTransition] = useTransition();
  const initialEdit = initialEditProductId
    ? (products.find((product) => product.id === initialEditProductId) ?? null)
    : null;
  const [dialog, setDialog] = useState<DialogState>(
    initialEdit ? { type: "product", productId: initialEdit.id } : null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const closeDialog = useCallback(() => {
    setDialog(null);
    if (initialEditProductId) router.replace(clearEditHref, { scroll: false });
  }, [initialEditProductId, clearEditHref, router]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) closeDialog();
    },
    [closeDialog],
  );

  const handleProductDeleted = useCallback(
    (message: string) => {
      setDialog(null);
      setNotice(message);
      router.refresh();
    },
    [router],
  );

  const editingProduct =
    dialog?.type === "product" && dialog.productId
      ? (products.find((product) => product.id === dialog.productId) ?? null)
      : null;

  const deletingProduct =
    dialog?.type === "delete"
      ? (products.find((product) => product.id === dialog.productId) ?? null)
      : null;

  const shownLedger = ledgerRows.slice(0, LEDGER_LIMIT);
  const hasFilter = Boolean(selectedBranchId || searchQuery.trim());

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Inventory</h2>
          <span className="text-xs tabular-nums text-slate-500">
            {products.length} active products
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setDialog({ type: "product" })}>
            <Plus className="h-3.5 w-3.5" />
            Product
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDialog({ type: "catalog" })}
          >
            <Plus className="h-3.5 w-3.5" />
            Category / Supplier
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDialog({ type: "adjust" })}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Adjust Stock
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

      <form
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          const branch = String(formData.get("branch") ?? "").trim();
          const q = String(formData.get("q") ?? "").trim();
          const params = new URLSearchParams();
          if (branch) params.set("branch", branch);
          if (q) params.set("q", q);
          const query = params.toString();
          startNavigationProgress();
          startFilterTransition(() => {
            router.push(query ? `/inventory?${query}` : "/inventory", { scroll: false });
          });
        }}
        className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2"
      >
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Branch
          <Select name="branch" defaultValue={selectedBranchId ?? ""} className="w-44">
            <option value="">All Branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-slate-600">
          Search
          <Input
            name="q"
            defaultValue={searchQuery}
            placeholder="SKU, name or barcode"
            className="w-full min-w-40"
          />
        </label>
        <Button type="submit" size="sm" variant="secondary" loading={filterPending} loadingText="Filtering...">
          Apply
        </Button>
        {hasFilter ? (
          <Link
            href="/inventory"
            className="inline-flex h-7 items-center rounded px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            Clear
          </Link>
        ) : null}
      </form>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Products</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">
            {products.length} shown ·{" "}
            {selectedBranchName ? selectedBranchName : "all branches"}
          </span>
        </CardHeader>
        {products.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">
            No products match the current filter.
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Product</TableHead>
                  <TableHead>SKU / Barcode</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Selling</TableHead>
                  <TableHead className="text-right">
                    {selectedBranchName ? `Stock — ${selectedBranchName}` : "Stock"}
                  </TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => {
                  const selectedQty = selectedBranchId
                    ? (product.quantities[selectedBranchId] ?? 0)
                    : null;
                  const totalQty = branches.reduce(
                    (sum, branch) => sum + (product.quantities[branch.id] ?? 0),
                    0,
                  );
                  const qty = selectedQty ?? totalQty;
                  const status = stockStatus(qty, product.min_stock_level);

                  return (
                    <TableRow key={product.id}>
                      <TableCell>
                        <div className="font-medium text-slate-900">{product.name}</div>
                        <div className="text-xs text-slate-500">
                          {product.categoryName} · {product.supplierName}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs text-slate-700">{product.sku}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {product.barcode ?? "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(product.cost_price)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(product.selling_price)}
                      </TableCell>
                      <TableCell className="text-right">
                        {selectedBranchId ? (
                          <span className="font-medium tabular-nums">
                            {selectedQty} <span className="text-xs font-normal text-slate-500">{product.unit}</span>
                          </span>
                        ) : (
                          <div className="flex flex-wrap justify-end gap-x-2 gap-y-0.5 text-xs tabular-nums">
                            {branches.map((branch) => (
                              <span key={branch.id} className="whitespace-nowrap">
                                <span className="font-mono text-[11px] text-slate-500">
                                  {branch.code}
                                </span>{" "}
                                {product.quantities[branch.id] ?? 0}
                              </span>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setDialog({ type: "product", productId: product.id })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setDialog({ type: "adjust", productId: product.id })
                            }
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Adjust
                          </Button>
                          <ArchiveProductForm id={product.id} />
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setNotice(null);
                              setDialog({ type: "delete", productId: product.id });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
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

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Recent Ledger</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">
            Showing {shownLedger.length} of {ledgerTotal}
          </span>
        </CardHeader>
        {shownLedger.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-slate-500">
            No stock movements recorded.
          </p>
        ) : (
          <div className="max-h-[40vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Time</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Delta</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownLedger.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-slate-600">
                      {formatTimestamp(row.created_at)}
                    </TableCell>
                    <TableCell className="font-medium text-slate-900">
                      {row.productName}
                    </TableCell>
                    <TableCell className="text-slate-600">{row.branchName}</TableCell>
                    <TableCell
                      className={`text-right font-mono font-medium tabular-nums ${
                        row.delta > 0
                          ? "text-emerald-700"
                          : row.delta < 0
                            ? "text-rose-700"
                            : "text-slate-600"
                      }`}
                    >
                      {row.delta > 0 ? `+${row.delta}` : row.delta}
                    </TableCell>
                    <TableCell>
                      <Badge variant="neutral">{row.reason}</Badge>
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-slate-600" title={row.notes ?? undefined}>
                      {row.notes ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog
        open={dialog?.type === "product"}
        onOpenChange={handleOpenChange}
        title={editingProduct ? "Edit Product" : "New Product"}
        description={
          editingProduct ? editingProduct.sku : "Catalog item, pricing and reorder level."
        }
      >
        {dialog?.type === "product" ? (
          <ProductForm
            key={dialog.productId ?? "new"}
            mode={editingProduct ? "edit" : "create"}
            product={editingProduct}
            categories={categories}
            suppliers={suppliers}
            onCancel={closeDialog}
            onSuccess={closeDialog}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "catalog"}
        onOpenChange={handleOpenChange}
        title="Category / Supplier"
        description="Quick-create catalog reference records."
      >
        {dialog?.type === "catalog" ? (
          <div className="space-y-4">
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                Category
              </h3>
              <CategoryForm onSuccess={closeDialog} />
            </section>
            <div className="border-t border-slate-200" />
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                Supplier
              </h3>
              <SupplierForm onSuccess={closeDialog} />
            </section>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "delete"}
        onOpenChange={handleOpenChange}
        title="Delete Product"
        description={
          deletingProduct
            ? `${deletingProduct.name} · ${deletingProduct.sku}`
            : "Permanently remove an unused product"
        }
      >
        {dialog?.type === "delete" && deletingProduct ? (
          <DeleteProductDialog
            key={deletingProduct.id}
            product={deletingProduct}
            onCancel={closeDialog}
            onDone={handleProductDeleted}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={dialog?.type === "adjust"}
        onOpenChange={handleOpenChange}
        title="Adjust Stock"
        description="Updates branch stock and writes an inventory_ledger row atomically."
      >
        {dialog?.type === "adjust" ? (
          <AdjustmentForm
            key={dialog.productId ?? "any"}
            branches={branches}
            products={products}
            defaultBranchId={selectedBranchId}
            defaultProductId={dialog.productId}
            onCancel={closeDialog}
            onSuccess={closeDialog}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
