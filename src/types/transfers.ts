import type { TransferStatus } from "@/types/database";

export type BranchOption = { id: string; name: string; code: string };
export type ProductOption = { id: string; name: string; sku: string; unit: string };

export type StockMap = Record<string, Record<string, number>>;

export type TransferLineView = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
};

export type TransferView = {
  id: string;
  referenceNo: string;
  status: TransferStatus;
  fromBranchId: string;
  fromBranchName: string;
  fromBranchCode: string;
  toBranchId: string;
  toBranchName: string;
  toBranchCode: string;
  createdByName: string;
  receivedByName: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  createdAt: string | null;
  notes: string | null;
  items: TransferLineView[];
  totalUnits: number;
};

export type TransferStatusFilter = "all" | TransferStatus;
export type TransferStatusCounts = Record<TransferStatusFilter, number>;
