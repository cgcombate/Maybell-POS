"use client";

import { useState } from "react";

import { changeAdminPin, createStaffUser, updateStaffUser } from "@/actions/users";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { UserRole } from "@/types/database";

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

export function StaffForm({
  mode,
  staff,
  branches,
  currentUserId,
  onCancel,
  onSaved,
}: {
  mode: "create" | "edit";
  staff?: {
    id: string;
    fullName: string;
    email: string | null;
    role: UserRole;
    branchId: string | null;
    isActive: boolean;
  };
  branches: Array<{ id: string; name: string; code: string }>;
  currentUserId: string;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const isSelf = mode === "edit" && staff?.id === currentUserId;

  const [fullName, setFullName] = useState(staff?.fullName ?? "");
  const [email, setEmail] = useState(staff?.email ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>(staff?.role ?? "cashier");
  const [branchId, setBranchId] = useState(staff?.branchId ?? "");
  const [isActive, setIsActive] = useState(staff?.isActive ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);

    if (!fullName.trim()) {
      setError("Full name is required");
      return;
    }
    if (mode === "create" && !email.trim()) {
      setError("Email is required");
      return;
    }
    if (mode === "create" && password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    if (role === "cashier" && !branchId) {
      setError("Cashiers must be assigned a branch");
      return;
    }

    setPending(true);
    const result =
      mode === "create"
        ? await createStaffUser({
            full_name: fullName,
            email,
            password,
            role,
            branch_id: branchId || null,
            is_active: isActive,
          })
        : await updateStaffUser({
            id: staff!.id,
            full_name: fullName,
            role,
            branch_id: branchId || null,
            is_active: isActive,
          });
    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onSaved(mode === "create" ? "Staff member created" : "Staff member updated");
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${LABEL} sm:col-span-2`}>
          Full name
          <Input
            name="full_name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            required
            maxLength={200}
            className="w-full"
          />
        </label>

        {mode === "create" ? (
          <>
            <label className={LABEL}>
              Email
              <Input
                name="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="off"
                placeholder="staff@maybell.local"
                className="w-full font-mono text-xs"
              />
            </label>
            <label className={LABEL}>
              Temporary password
              <Input
                name="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                className="w-full"
              />
            </label>
          </>
        ) : (
          <div className={`${LABEL} sm:col-span-2`}>
            Email
            <div className="flex h-8 items-center rounded border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-600">
              {staff?.email ?? "Unavailable (service role key missing or user not found)"}
            </div>
          </div>
        )}

        <label className={LABEL}>
          Role
          <Select
            name="role"
            value={role}
            disabled={isSelf}
            onChange={(event) => setRole(event.target.value as UserRole)}
            className="w-full"
          >
            <option value="admin">Admin</option>
            <option value="cashier">Cashier</option>
          </Select>
        </label>

        <label className={LABEL}>
          Assigned branch
          <Select
            name="branch_id"
            value={branchId}
            required={role === "cashier"}
            onChange={(event) => setBranchId(event.target.value)}
            className="w-full"
          >
            <option value="">Unassigned</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} ({branch.code})
              </option>
            ))}
          </Select>
        </label>
      </div>

      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          name="is_active"
          checked={isActive}
          disabled={isSelf}
          onChange={(event) => setIsActive(event.target.checked)}
          className="h-3.5 w-3.5 accent-blue-700"
        />
        Active account
      </label>

      {isSelf ? (
        <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          You cannot demote or disable the account you are currently signed in with.
        </p>
      ) : null}

      <Feedback error={error} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending
            ? "Saving..."
            : mode === "create"
              ? "Create staff"
              : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

export function AdminPinForm({
  onCancel,
  onSaved,
}: {
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);

    if (!/^\d{4,6}$/.test(newPin.trim())) {
      setError("Admin PIN must be 4 to 6 numeric digits");
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setError("PIN confirmation does not match");
      return;
    }

    setPending(true);
    const result = await changeAdminPin({
      new_pin: newPin,
      confirm_pin: confirmPin,
    });
    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    onSaved("Admin override PIN updated");
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
      <p className="text-xs text-slate-600">
        Used server-side to approve sale voids, returns, and manual discounts. The
        PIN is hashed with pgcrypto and never stored in plain text.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          New PIN
          <Input
            name="new_pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{4,6}"
            maxLength={6}
            autoComplete="new-password"
            value={newPin}
            onChange={(event) => setNewPin(event.target.value)}
            required
            className="w-full font-mono tabular-nums"
          />
        </label>
        <label className={LABEL}>
          Confirm PIN
          <Input
            name="confirm_pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{4,6}"
            maxLength={6}
            autoComplete="new-password"
            value={confirmPin}
            onChange={(event) => setConfirmPin(event.target.value)}
            required
            className="w-full font-mono tabular-nums"
          />
        </label>
      </div>

      <Feedback error={error} />

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Updating..." : "Update PIN"}
        </Button>
      </div>
    </form>
  );
}
