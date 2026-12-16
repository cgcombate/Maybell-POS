import type { TransferStatus } from "@/types/database";
import type { TransferStatusFilter } from "@/types/transfers";

export type TransferBadgeVariant = "neutral" | "info" | "success" | "warning" | "danger";

export const TRANSFER_STATUS_META: Record<
  TransferStatus,
  { label: string; variant: TransferBadgeVariant }
> = {
  pending: { label: "Pending", variant: "warning" },
  in_transit: { label: "In Transit", variant: "info" },
  received: { label: "Received", variant: "success" },
  cancelled: { label: "Cancelled", variant: "neutral" },
};

export const TRANSFER_STATUS_TABS: Array<{ value: TransferStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "in_transit", label: "In Transit" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];
