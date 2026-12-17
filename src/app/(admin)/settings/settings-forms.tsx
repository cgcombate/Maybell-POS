"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";

import { createBranch, deleteBranch, resetStoreData, updateBranch } from "@/actions/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  RESET_CONFIRM_PHRASES,
  type ResetScope,
} from "@/lib/validators/settings";

const LABEL = "flex flex-col gap-1 text-xs font-medium text-slate-700";

function Feedback({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p
      role="alert"
      className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
    >
      {error}
    </p>
  );
}

export type BranchFormValues = {
  id: string;
  name: string;
  code: string;
  address: string | null;
};

export function BranchForm({
  mode,
  branch,
  onCancel,
  onDone,
}: {
  mode: "create" | "edit";
  branch?: BranchFormValues;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(branch?.name ?? "");
  const [code, setCode] = useState(branch?.code ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [isWarehouse, setIsWarehouse] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);

    if (!name.trim()) {
      setError("Branch name is required");
      return;
    }
    if (mode === "create" && !code.trim()) {
      setError("Branch code is required");
      return;
    }

    setPending(true);
    const result =
      mode === "create"
        ? await createBranch({
            name,
            code,
            address,
            is_warehouse: isWarehouse,
          })
        : await updateBranch({
            id: branch!.id,
            name,
            address,
          });
    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onDone(mode === "create" ? "Branch created" : "Branch updated");
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${LABEL} sm:col-span-2`}>
          Branch name
          <Input
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={120}
            placeholder="e.g. Branch 2"
            className="w-full"
          />
        </label>

        <label className={LABEL}>
          Branch code
          {mode === "edit" ? (
            <Input
              name="code"
              value={code}
              disabled
              readOnly
              className="w-full font-mono text-xs uppercase"
            />
          ) : (
            <Input
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
              maxLength={32}
              placeholder="e.g. BR2"
              className="w-full font-mono text-xs uppercase"
            />
          )}
        </label>

        <label className={`${LABEL} ${mode === "edit" ? "sm:col-span-1" : ""}`}>
          Address
          <Input
            name="address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            maxLength={300}
            placeholder="Optional address"
            className="w-full"
          />
        </label>

        {mode === "create" ? (
          <label className="flex items-center gap-2 py-0.5 text-xs font-medium text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              name="is_warehouse"
              checked={isWarehouse}
              onChange={(event) => setIsWarehouse(event.target.checked)}
              className="h-4 w-4 accent-blue-700"
            />
            Warehouse location
          </label>
        ) : null}
      </div>

      <Feedback error={error} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={pending} loadingText="Saving...">
          {mode === "create" ? "Create branch" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

export function DeleteBranchDialog({
  branch,
  onCancel,
  onDone,
}: {
  branch: { id: string; name: string; code: string };
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (pending) return;
    setError(null);
    setPending(true);
    const result = await deleteBranch({ id: branch.id });
    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onDone("Branch deleted");
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">
        Deleting a branch is permanent. Branches with assigned staff, sales,
        shifts, transfers, or non-zero stock cannot be deleted.
      </p>

      <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="text-sm font-medium text-slate-900">{branch.name}</div>
        <div className="font-mono text-xs text-slate-600">{branch.code}</div>
      </div>

      <Feedback error={error} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          loading={pending}
          loadingText="Deleting..."
          onClick={() => void handleDelete()}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete branch
        </Button>
      </div>
    </div>
  );
}

export function ResetStoreDialog({
  scope,
  onCancel,
  onDone,
}: {
  scope: ResetScope;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const expected = RESET_CONFIRM_PHRASES[scope];
  const [phrase, setPhrase] = useState("");
  const [pin, setPin] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phraseValid = phrase.trim() === expected;
  const pinValid = /^\d{4,6}$/.test(pin.trim());

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !phraseValid || !pinValid) return;
    setError(null);
    setPending(true);
    const result = await resetStoreData({ scope, phrase, admin_pin: pin });
    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    const clearedTotal = Object.values(result.data?.cleared ?? {}).reduce(
      (sum, count) => sum + (Number(count) || 0),
      0,
    );
    onDone(
      scope === "transactions_and_products"
        ? `Full store reset completed (${clearedTotal} rows cleared)`
        : `Transaction reset completed (${clearedTotal} rows cleared)`,
    );
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
      <div className="rounded border border-red-200 bg-red-50/60 px-3 py-2 text-xs text-red-800">
        {scope === "transactions_and_products" ? (
          <>
            This permanently clears{" "}
            <span className="font-semibold">all sales, transfers, stock counts,
            shifts, and the product catalog</span>. Only branches and staff logins
            remain.
          </>
        ) : (
          <>
            This permanently clears{" "}
            <span className="font-semibold">all sales, transfers, stock counts,
            and shifts</span>, while keeping branches, staff logins, and products.
          </>
        )}
      </div>

      <label className={LABEL}>
        Type <span className="font-mono font-semibold text-red-800">{expected}</span>{" "}
        to confirm
        <Input
          name="phrase"
          value={phrase}
          onChange={(event) => setPhrase(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={expected}
          className="w-full font-mono"
        />
      </label>

      <label className={LABEL}>
        Current admin override PIN
        <Input
          name="admin_pin"
          type="password"
          inputMode="numeric"
          pattern="[0-9]{4,6}"
          maxLength={6}
          autoComplete="off"
          value={pin}
          onChange={(event) => setPin(event.target.value)}
          placeholder="4–6 digit PIN"
          className="w-full font-mono tabular-nums"
        />
      </label>

      <Feedback error={error} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="destructive"
          size="sm"
          loading={pending}
          loadingText="Resetting..."
          disabled={!phraseValid || !pinValid}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {scope === "transactions_and_products"
            ? "Reset full store"
            : "Reset transactions"}
        </Button>
      </div>
    </form>
  );
}
