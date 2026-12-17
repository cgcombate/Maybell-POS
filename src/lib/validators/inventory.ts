import { z } from "zod";

const nullableText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullish(),
  );

const nullableUuid = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z.uuid().nullish(),
);

const price = z.coerce
  .number()
  .min(0, "Price cannot be negative")
  .max(9_999_999.99, "Price is too large");

const stockCount = z.coerce
  .number()
  .int()
  .min(0, "Stock cannot be negative")
  .max(1_000_000, "Stock is too large");

const productFields = z.object({
  name: z.string().trim().min(1, "Product name is required").max(200),
  sku: z.string().trim().min(1, "SKU is required").max(64),
  barcode: nullableText(64),
  category_id: nullableUuid,
  supplier_id: nullableUuid,
  unit: z.string().trim().min(1, "Unit is required").max(20).default("pcs"),
  cost_price: price.default(0),
  selling_price: price.default(0),
  min_stock_level: stockCount.default(5),
  is_active: z.boolean().optional(),
});

export const createProductSchema = productFields.extend({
  is_active: z.boolean().default(true),
});

export const updateProductSchema = productFields.extend({
  id: z.uuid(),
});

export const archiveProductSchema = z.object({
  id: z.uuid(),
});

export const deleteProductSchema = z.object({
  id: z.uuid(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(100),
});

export const supplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required").max(200),
  contact_info: nullableText(200),
});

export const adjustmentReasonSchema = z.enum([
  "initial",
  "restock",
  "damaged",
  "expired",
  "correction",
]);

export const stockAdjustmentSchema = z.object({
  branch_id: z.uuid(),
  product_id: z.uuid(),
  delta: z.coerce
    .number()
    .int()
    .refine((value) => value !== 0, "Quantity change cannot be zero"),
  reason: adjustmentReasonSchema,
  notes: nullableText(500),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CategoryInput = z.infer<typeof categorySchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
export type AdjustmentReason = z.infer<typeof adjustmentReasonSchema>;
