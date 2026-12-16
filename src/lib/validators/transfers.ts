import { z } from "zod";

export const transferItemSchema = z.object({
  product_id: z.uuid(),
  quantity: z.number().int().positive(),
});

export const createTransferSchema = z
  .object({
    from_branch_id: z.uuid(),
    to_branch_id: z.uuid(),
    notes: z.string().max(500).optional(),
    items: z.array(transferItemSchema).min(1, "Transfer must contain at least one item"),
  })
  .refine((value) => value.from_branch_id !== value.to_branch_id, {
    message: "Source and destination branches must differ",
    path: ["to_branch_id"],
  })
  .refine(
    (value) => new Set(value.items.map((item) => item.product_id)).size === value.items.length,
    {
      message: "Each product can appear only once per transfer",
      path: ["items"],
    },
  );

export const transferIdSchema = z.object({
  transfer_id: z.uuid(),
});

export type CreateTransferInput = z.input<typeof createTransferSchema>;
export type TransferItemInput = z.infer<typeof transferItemSchema>;
