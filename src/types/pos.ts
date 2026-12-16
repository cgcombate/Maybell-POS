import type { PaymentMethod, SaleStatus } from "@/types/database";

export type PosProduct = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  categoryName: string;
  unit: string;
  selling_price: number;
  stock: number;
};

export type OtherBranchStock = {
  branchId: string;
  branchName: string;
  branchCode: string;
  quantities: Record<string, number>;
};

export type RecentSale = {
  id: string;
  receipt_no: string;
  created_at: string | null;
  total_amount: number;
  payment_method: PaymentMethod;
  status: SaleStatus;
  cashierName: string;
  itemCount: number;
};

export type ReceiptLine = {
  productName: string;
  sku: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export type SaleReceipt = {
  id: string;
  receipt_no: string;
  created_at: string | null;
  branchName: string;
  branchCode: string;
  branchAddress: string | null;
  cashierName: string;
  status: SaleStatus;
  payment_method: PaymentMethod;
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  amount_tendered: number | null;
  change_due: number | null;
  voidedByName: string | null;
  items: ReceiptLine[];
};
