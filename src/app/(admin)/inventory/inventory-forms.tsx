"use client";

import { useActionState, useEffect, useState } from "react";
import { Archive, Trash2 } from "lucide-react";

import {
  adjustStockFormAction,
  archiveProduct,
  archiveProductFormAction,
  createCategoryFormAction,
  createProductFormAction,
  createSupplierFormAction,
  deleteProduct,
  updateProductFormAction,
  type InventoryFormState,
} from "@/actions/inventory";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const initialState: InventoryFormState = { error: null, message: null };

export type Option = { id: string; name: string };
export type ProductOption = { id: string; name: string; sku: string };

export type ProductDefaults = {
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
};

const LABEL = "flex flex-col gap-1 text-xs font-medium text-slate-700";

function Feedback({ state }: { state: InventoryFormState }) {
  if (state.error) {
    return (
      <p
        role="alert"
        className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
      >
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p
        role="status"
        className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
      >
        {state.message}
      </p>
    );
  }
  return null;
}

export function ProductForm({
  mode,
  product,
  categories,
  suppliers,
  onCancel,
  onSuccess,
}: {
  mode: "create" | "edit";
  product: ProductDefaults | null;
  categories: Option[];
  suppliers: Option[];
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    mode === "edit" ? updateProductFormAction : createProductFormAction,
    initialState,
  );

  useEffect(() => {
    if (state.message) onSuccess();
  }, [state.message, onSuccess]);

  return (
    <form action={formAction} className="space-y-3">
      {product ? <input type="hidden" name="id" value={product.id} /> : null}

      <div className="grid grid-cols-2 gap-3">
        <label className={`${LABEL} col-span-2`}>
          Name
          <Input name="name" required defaultValue={product?.name ?? ""} className="w-full" />
        </label>

        <label className={LABEL}>
          SKU
          <Input
            name="sku"
            required
            defaultValue={product?.sku ?? ""}
            className="w-full font-mono text-xs"
          />
        </label>
        <label className={LABEL}>
          Barcode
          <Input
            name="barcode"
            defaultValue={product?.barcode ?? ""}
            className="w-full font-mono text-xs"
          />
        </label>

        <label className={LABEL}>
          Category
          <Select name="category_id" defaultValue={product?.category_id ?? ""} className="w-full">
            <option value="">—</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </label>
        <label className={LABEL}>
          Supplier
          <Select name="supplier_id" defaultValue={product?.supplier_id ?? ""} className="w-full">
            <option value="">—</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </Select>
        </label>

        <label className={LABEL}>
          Unit
          <Input name="unit" required defaultValue={product?.unit ?? "pcs"} className="w-full" />
        </label>
        <label className={LABEL}>
          Min stock
          <Input
            name="min_stock_level"
            type="number"
            min={0}
            step={1}
            defaultValue={product?.min_stock_level ?? 5}
            className="w-full tabular-nums"
          />
        </label>

        <label className={LABEL}>
          Cost price
          <Input
            name="cost_price"
            type="number"
            min={0}
            step="0.01"
            defaultValue={product?.cost_price ?? 0}
            className="w-full tabular-nums"
          />
        </label>
        <label className={LABEL}>
          Selling price
          <Input
            name="selling_price"
            type="number"
            min={0}
            step="0.01"
            defaultValue={product?.selling_price ?? 0}
            className="w-full tabular-nums"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 py-0.5 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          name="is_active"
          defaultChecked={product ? product.is_active !== false : true}
          className="h-4 w-4 accent-blue-700"
        />
        Active
      </label>

      <Feedback state={state} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={pending} loadingText="Saving...">
          {mode === "edit" ? "Save changes" : "Create product"}
        </Button>
      </div>
    </form>
  );
}

export function CategoryForm({ onSuccess }: { onSuccess: () => void }) {
  const [state, formAction, pending] = useActionState(
    createCategoryFormAction,
    initialState,
  );

  useEffect(() => {
    if (state.message) onSuccess();
  }, [state.message, onSuccess]);

  return (
    <form action={formAction} className="space-y-2">
      <div className="flex items-end gap-2">
        <label className={`${LABEL} min-w-0 flex-1`}>
          Category name
          <Input name="name" placeholder="e.g. Beverages" required className="w-full" />
        </label>
        <Button type="submit" size="sm" loading={pending} loadingText="Saving...">
          Add category
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function SupplierForm({ onSuccess }: { onSuccess: () => void }) {
  const [state, formAction, pending] = useActionState(
    createSupplierFormAction,
    initialState,
  );

  useEffect(() => {
    if (state.message) onSuccess();
  }, [state.message, onSuccess]);

  return (
    <form action={formAction} className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          Supplier name
          <Input name="name" placeholder="e.g. Acme Distribution" required className="w-full" />
        </label>
        <label className={LABEL}>
          Contact info
          <Input name="contact_info" placeholder="Optional" className="w-full" />
        </label>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={pending} loadingText="Saving...">
          Add supplier
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function AdjustmentForm({
  branches,
  products,
  defaultBranchId,
  defaultProductId,
  onCancel,
  onSuccess,
}: {
  branches: Option[];
  products: ProductOption[];
  defaultBranchId: string | null;
  defaultProductId?: string;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    adjustStockFormAction,
    initialState,
  );

  useEffect(() => {
    if (state.message) onSuccess();
  }, [state.message, onSuccess]);

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className={`${LABEL} col-span-2`}>
          Product
          <Select
            name="product_id"
            required
            defaultValue={defaultProductId ?? ""}
            className="w-full"
          >
            <option value="" disabled>
              Select product
            </option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.sku} — {product.name}
              </option>
            ))}
          </Select>
        </label>

        <label className={LABEL}>
          Branch
          <Select name="branch_id" required defaultValue={defaultBranchId ?? ""} className="w-full">
            <option value="" disabled>
              Select branch
            </option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        </label>
        <label className={LABEL}>
          Reason
          <Select name="reason" defaultValue="restock" className="w-full">
            <option value="initial">Initial stock</option>
            <option value="restock">Restock</option>
            <option value="damaged">Damaged</option>
            <option value="expired">Expired</option>
            <option value="correction">Correction</option>
          </Select>
        </label>

        <label className={`${LABEL} col-span-2`}>
          Quantity change
          <Input
            name="delta"
            type="number"
            step={1}
            required
            placeholder="e.g. 10 or -3"
            className="w-full tabular-nums"
          />
          <span className="font-normal text-[11px] text-slate-500">
            Positive for initial stock/restock; negative for damaged/expired stock.
          </span>
        </label>

        <label className={`${LABEL} col-span-2`}>
          Notes
          <Textarea name="notes" rows={2} className="w-full" />
        </label>
      </div>

      <Feedback state={state} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={pending} loadingText="Adjusting...">
          Submit adjustment
        </Button>
      </div>
    </form>
  );
}

export function DeleteProductDialog({
  product,
  onCancel,
  onDone,
}: {
  product: { id: string; name: string; sku: string };
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [hasHistory, setHasHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (pending) return;
    setError(null);
    setPending(true);
    const result = await deleteProduct({ id: product.id });
    setPending(false);

    if (result.ok) {
      onDone("Product deleted");
      return;
    }

    setHasHistory(result.hasHistory);
    setError(result.error);
  }

  async function handleArchive() {
    if (archiving) return;
    setError(null);
    setArchiving(true);
    const result = await archiveProduct({ id: product.id });
    setArchiving(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onDone("Product archived / deactivated");
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">
        This permanently removes the product and any stock/ledger rows that belong
        to it. Products referenced by sales or stock transfers cannot be deleted.
      </p>

      <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="text-sm font-medium text-slate-900">{product.name}</div>
        <div className="font-mono text-xs text-slate-600">{product.sku}</div>
      </div>

      {error ? (
        hasHistory ? (
          <div
            role="alert"
            className="space-y-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            <p className="font-medium">
              This product cannot be hard-deleted because historical records
              reference it.
            </p>
            <p>
              Sales or transfer history depends on this product. Archive /
              deactivate it instead so reports stay intact.
            </p>
            <Button
              type="button"
              size="sm"
              loading={archiving}
              loadingText="Archiving..."
              onClick={() => void handleArchive()}
            >
              <Archive className="h-3.5 w-3.5" />
              Archive / Deactivate
            </Button>
          </div>
        ) : (
          <p
            role="alert"
            className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </p>
        )
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        {hasHistory ? null : (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            loading={pending}
            loadingText="Deleting..."
            onClick={() => void handleDelete()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete product
          </Button>
        )}
      </div>
    </div>
  );
}

export function ArchiveProductForm({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    archiveProductFormAction,
    initialState,
  );

  return (
    <form action={formAction} className="inline-flex items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="danger" size="sm" loading={pending} loadingText="Archiving...">
        <Archive className="h-3.5 w-3.5" />
        Archive
      </Button>
      {state.error ? (
        <span role="alert" className="text-[11px] text-rose-700">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
