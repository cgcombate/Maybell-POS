"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { createTransfer } from "@/actions/transfers";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type {
  BranchOption,
  ProductOption,
  StockMap,
} from "@/types/transfers";

const LABEL = "flex flex-col gap-1 text-xs font-medium text-slate-700";

type LineDraft = { key: string; productId: string; quantity: string };

let lineCounter = 0;
function makeLine(): LineDraft {
  lineCounter += 1;
  return { key: `transfer-line-${lineCounter}`, productId: "", quantity: "1" };
}

export function CreateTransferForm({
  branches,
  products,
  stock,
  onCancel,
  onCreated,
}: {
  branches: BranchOption[];
  products: ProductOption[];
  stock: StockMap;
  onCancel: () => void;
  onCreated: (referenceNo?: string) => void;
}) {
  const [fromBranchId, setFromBranchId] = useState("");
  const [toBranchId, setToBranchId] = useState("");
  const [lines, setLines] = useState<LineDraft[]>(() => [makeLine()]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fromStock = useMemo(
    () => (fromBranchId ? (stock[fromBranchId] ?? {}) : {}),
    [fromBranchId, stock],
  );

  const productById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );

  function availableFor(productId: string): number {
    return fromStock[productId] ?? 0;
  }

  function handleFromBranchChange(value: string) {
    setFromBranchId(value);
    setLines([makeLine()]);
    if (value === toBranchId) setToBranchId("");
    setError(null);
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function handleQuantityChange(line: LineDraft, raw: string) {
    if (raw.trim() === "") {
      updateLine(line.key, { quantity: "" });
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const max = availableFor(line.productId);
    const clamped = Math.max(0, Math.min(Math.trunc(parsed), max));
    updateLine(line.key, { quantity: clamped > 0 ? String(clamped) : "" });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError(null);

    if (!fromBranchId) {
      setError("Select a source branch");
      return;
    }
    if (!toBranchId) {
      setError("Select a destination branch");
      return;
    }
    if (fromBranchId === toBranchId) {
      setError("Source and destination branches must differ");
      return;
    }
    if (lines.length === 0) {
      setError("Add at least one item to the transfer");
      return;
    }

    const items: Array<{ product_id: string; quantity: number }> = [];
    const seen = new Set<string>();

    for (const line of lines) {
      if (!line.productId) {
        setError("Select a product for every line item");
        return;
      }
      const product = productById.get(line.productId);
      const name = product?.name ?? "item";
      const unit = product?.unit ?? "units";
      const quantity = Number(line.quantity);
      const available = availableFor(line.productId);

      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError(`Enter a quantity of at least 1 for ${name}`);
        return;
      }
      if (quantity > available) {
        setError(`Only ${available} ${unit} of ${name} available at the source branch`);
        return;
      }
      if (seen.has(line.productId)) {
        setError("Each product can appear only once per transfer");
        return;
      }

      seen.add(line.productId);
      items.push({ product_id: line.productId, quantity });
    }

    setSubmitting(true);
    const result = await createTransfer({
      from_branch_id: fromBranchId,
      to_branch_id: toBranchId,
      notes: notes.trim() ? notes.trim() : undefined,
      items,
    });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onCreated();
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Source Branch
          <Select
            value={fromBranchId}
            onChange={(event) => handleFromBranchChange(event.target.value)}
            required
            className="w-full"
          >
            <option value="" disabled>
              Select source branch
            </option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} ({branch.code})
              </option>
            ))}
          </Select>
        </label>

        <label className={LABEL}>
          Destination Branch
          <Select
            value={toBranchId}
            onChange={(event) => {
              setToBranchId(event.target.value);
              setError(null);
            }}
            required
            disabled={!fromBranchId}
            className="w-full"
          >
            <option value="" disabled>
              {fromBranchId ? "Select destination branch" : "Choose source first"}
            </option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id} disabled={branch.id === fromBranchId}>
                {branch.name} ({branch.code})
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="overflow-hidden rounded border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-2 py-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Items ({lines.length})
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!fromBranchId}
            onClick={() => setLines((current) => [...current, makeLine()])}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Item
          </Button>
        </div>

        <div className="divide-y divide-slate-200">
          {lines.map((line, index) => {
            const available = line.productId ? availableFor(line.productId) : null;
            const unit = line.productId ? (productById.get(line.productId)?.unit ?? "pcs") : "";
            const selectedProduct = line.productId
              ? productById.get(line.productId)
              : undefined;

            return (
              <div key={line.key} className="flex flex-wrap items-end gap-2 p-2">
                <label className={`${LABEL} min-w-0 flex-1`}>
                  Product {index + 1}
                  <Select
                    value={line.productId}
                    onChange={(event) => {
                      updateLine(line.key, { productId: event.target.value, quantity: "1" });
                      setError(null);
                    }}
                    disabled={!fromBranchId}
                    required
                    className="w-full"
                  >
                    <option value="" disabled>
                      {fromBranchId ? "Select product" : "Choose source branch first"}
                    </option>
                    {products.map((product) => {
                      const productAvailable = availableFor(product.id);
                      const usedByOtherLine = lines.some(
                        (other) =>
                          other.key !== line.key && other.productId === product.id,
                      );
                      return (
                        <option
                          key={product.id}
                          value={product.id}
                          disabled={
                            productAvailable <= 0 ||
                            (usedByOtherLine && product.id !== line.productId)
                          }
                        >
                          {product.sku} — {product.name} · avail {productAvailable} {product.unit}
                        </option>
                      );
                    })}
                  </Select>
                </label>

                <label className={`${LABEL} w-20`}>
                  Qty
                  <Input
                    type="number"
                    min={1}
                    max={available ?? undefined}
                    step={1}
                    value={line.quantity}
                    disabled={!line.productId}
                    onChange={(event) => handleQuantityChange(line, event.target.value)}
                    required
                    className="w-full font-mono tabular-nums"
                  />
                </label>

                <div
                  className="flex h-8 items-center whitespace-nowrap rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs tabular-nums text-slate-600"
                  aria-live="polite"
                >
                  {available == null
                    ? "—"
                    : `${available} ${unit || "units"} available`}
                </div>

                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove item ${index + 1}`}
                  disabled={lines.length === 1}
                  onClick={() =>
                    setLines((current) => current.filter((item) => item.key !== line.key))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>

                {available != null && selectedProduct ? (
                  <span className="w-full text-[11px] text-slate-500">
                    {selectedProduct.name} · current source stock{" "}
                    <span className="font-mono tabular-nums">{available}</span>{" "}
                    {selectedProduct.unit}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <label className={`${LABEL}`}>
        Notes (optional)
        <Textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Driver, vehicle, or handling notes"
          className="w-full"
        />
      </label>

      {error ? (
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          loading={submitting}
          loadingText="Creating..."
          disabled={!fromBranchId || !toBranchId}
        >
          Create Transfer
        </Button>
      </div>
    </form>
  );
}
