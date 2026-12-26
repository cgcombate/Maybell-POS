import { z } from "zod";

export const adminPinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, "Admin PIN must be 4 to 6 numeric digits");

export const saleItemSchema = z.object({
  product_id: z.uuid(),
  quantity: z.number().int().positive(),
  unit_price: z.number().nonnegative(),
});

export const completeSaleSchema = z.object({
  shift_id: z.uuid().nullish(),
  payment_method: z.enum(["cash", "card", "ewallet", "other"]).default("cash"),
  tax_amount: z.number().nonnegative().default(0),
  discount_amount: z.number().nonnegative().default(0),
  amount_tendered: z.number().nonnegative().nullish(),
  admin_pin: adminPinSchema.optional(),
  items: z.array(saleItemSchema).min(1, "Sale must contain at least one item"),
});

export const voidSaleSchema = z.object({
  sale_id: z.uuid(),
  reason: z.string().trim().min(3, "Void reason is required"),
  admin_pin: adminPinSchema,
});

export const verifyAdminPinSchema = z.object({
  pin: adminPinSchema,
});

export type CompleteSaleInput = z.input<typeof completeSaleSchema>;
export type SaleItemInput = z.infer<typeof saleItemSchema>;
