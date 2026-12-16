import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import type { TransferStatus } from "@/types/database";
import type {
  BranchOption,
  ProductOption,
  StockMap,
  TransferStatusCounts,
  TransferStatusFilter,
  TransferView,
} from "@/types/transfers";

import { TransfersWorkspace } from "./transfers-workspace";

type TransfersSearchParams = Promise<{
  branch?: string;
  status?: string;
  q?: string;
}>;

const TRANSFER_STATUSES: TransferStatus[] = [
  "pending",
  "in_transit",
  "received",
  "cancelled",
];

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: TransfersSearchParams;
}) {
  const {
    branch: branchParam,
    status: statusParam,
    q: searchParam,
  } = await searchParams;

  const supabase = await createClient();

  const [
    branchesResult,
    productsResult,
    inventoryResult,
    transfersResult,
    itemsResult,
    profilesResult,
  ] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    supabase.from("products").select("id, name, sku, unit").order("name"),
    supabase
      .from("branch_inventory")
      .select("branch_id, product_id, quantity"),
    supabase
      .from("stock_transfers")
      .select(
        "id, reference_no, from_branch_id, to_branch_id, status, created_by, received_by, dispatched_at, received_at, notes, created_at",
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("stock_transfer_items")
      .select("id, transfer_id, product_id, quantity"),
    supabase.from("profiles").select("id, full_name"),
  ]);

  const loadError =
    branchesResult.error ??
    productsResult.error ??
    inventoryResult.error ??
    transfersResult.error ??
    itemsResult.error ??
    profilesResult.error;

  if (loadError) {
    return (
      <Card className="p-4">
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          Could not load transfers: {loadError.message}
        </p>
      </Card>
    );
  }

  const branches: BranchOption[] = branchesResult.data ?? [];
  const products: ProductOption[] = productsResult.data ?? [];
  const inventory = inventoryResult.data ?? [];
  const transfers = transfersResult.data ?? [];
  const items = itemsResult.data ?? [];
  const profiles = profilesResult.data ?? [];

  const stock: StockMap = {};
  for (const branch of branches) stock[branch.id] = {};
  for (const row of inventory) {
    if (!stock[row.branch_id]) stock[row.branch_id] = {};
    stock[row.branch_id][row.product_id] = row.quantity;
  }

  const branchMap = new Map(branches.map((branch) => [branch.id, branch]));
  const productMap = new Map(products.map((product) => [product.id, product]));
  const profileNames = new Map(profiles.map((profile) => [profile.id, profile.full_name]));

  const itemsByTransfer = new Map<string, typeof items>();
  for (const item of items) {
    const list = itemsByTransfer.get(item.transfer_id);
    if (list) {
      list.push(item);
    } else {
      itemsByTransfer.set(item.transfer_id, [item]);
    }
  }

  const selectedBranch = branches.find((branch) => branch.id === branchParam) ?? null;
  const selectedBranchId = selectedBranch?.id ?? null;
  const selectedStatus: TransferStatusFilter =
    TRANSFER_STATUSES.find((status) => status === statusParam) ?? "all";
  const searchQuery = (searchParam ?? "").trim();
  const searchTerm = searchQuery.toLowerCase();

  const baseTransfers = transfers.filter((transfer) => {
    if (
      selectedBranchId &&
      transfer.from_branch_id !== selectedBranchId &&
      transfer.to_branch_id !== selectedBranchId
    ) {
      return false;
    }
    if (!searchTerm) return true;
    return (
      transfer.reference_no.toLowerCase().includes(searchTerm) ||
      (transfer.notes ?? "").toLowerCase().includes(searchTerm)
    );
  });

  const statusCounts: TransferStatusCounts = {
    all: baseTransfers.length,
    pending: 0,
    in_transit: 0,
    received: 0,
    cancelled: 0,
  };
  for (const transfer of baseTransfers) {
    statusCounts[transfer.status] += 1;
  }

  const filteredTransfers = baseTransfers.filter(
    (transfer) => selectedStatus === "all" || transfer.status === selectedStatus,
  );

  const transferViews: TransferView[] = filteredTransfers.map((transfer) => {
    const fromBranch = branchMap.get(transfer.from_branch_id);
    const toBranch = branchMap.get(transfer.to_branch_id);
    const lineViews = (itemsByTransfer.get(transfer.id) ?? [])
      .map((item) => {
        const product = productMap.get(item.product_id);
        return {
          id: item.id,
          productId: item.product_id,
          sku: product?.sku ?? item.product_id,
          name: product?.name ?? "Unknown product",
          unit: product?.unit ?? "pcs",
          quantity: item.quantity,
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));

    return {
      id: transfer.id,
      referenceNo: transfer.reference_no,
      status: transfer.status,
      fromBranchId: transfer.from_branch_id,
      fromBranchName: fromBranch?.name ?? "Unknown branch",
      fromBranchCode: fromBranch?.code ?? "—",
      toBranchId: transfer.to_branch_id,
      toBranchName: toBranch?.name ?? "Unknown branch",
      toBranchCode: toBranch?.code ?? "—",
      createdByName: profileNames.get(transfer.created_by ?? "") ?? "System",
      receivedByName: transfer.received_by
        ? (profileNames.get(transfer.received_by) ?? "Unknown user")
        : null,
      dispatchedAt: transfer.dispatched_at,
      receivedAt: transfer.received_at,
      createdAt: transfer.created_at,
      notes: transfer.notes,
      items: lineViews,
      totalUnits: lineViews.reduce((sum, item) => sum + item.quantity, 0),
    };
  });

  return (
    <TransfersWorkspace
      branches={branches}
      products={products}
      stock={stock}
      transfers={transferViews}
      statusCounts={statusCounts}
      selectedBranchId={selectedBranchId}
      selectedStatus={selectedStatus}
      searchQuery={searchQuery}
    />
  );
}
