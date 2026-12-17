import { z } from "zod";

const nullableText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max, "Text is too long").nullish(),
  );

export const RESET_SCOPES = ["transactions_only", "transactions_and_products"] as const;
export type ResetScope = (typeof RESET_SCOPES)[number];

export const RESET_CONFIRM_PHRASES: Record<ResetScope, string> = {
  transactions_only: "RESET TRANSACTIONS",
  transactions_and_products: "RESET FULL STORE",
};

const branchName = z
  .string()
  .trim()
  .min(1, "Branch name is required")
  .max(120, "Branch name is too long");

const branchCode = z
  .string()
  .trim()
  .min(1, "Branch code is required")
  .max(32, "Branch code is too long")
  .transform((value) => value.toUpperCase());

export const createBranchSchema = z.object({
  name: branchName,
  code: branchCode,
  address: nullableText(300),
  is_warehouse: z.boolean().default(false),
});

export const updateBranchSchema = z.object({
  id: z.uuid(),
  name: branchName,
  address: nullableText(300),
});

export const deleteBranchSchema = z.object({
  id: z.uuid(),
});

export const resetStoreDataSchema = z
  .object({
    scope: z.enum(RESET_SCOPES),
    phrase: z.string().trim().min(1, "Confirmation phrase is required"),
    admin_pin: z
      .string()
      .trim()
      .regex(/^\d{4,6}$/, "Admin PIN must be 4 to 6 numeric digits"),
  })
  .superRefine((value, context) => {
    const expected = RESET_CONFIRM_PHRASES[value.scope];
    if (value.phrase !== expected) {
      context.addIssue({
        code: "custom",
        message: `Type ${expected} exactly to confirm`,
        path: ["phrase"],
      });
    }
  });

export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type DeleteBranchInput = z.infer<typeof deleteBranchSchema>;
export type ResetStoreDataInput = z.infer<typeof resetStoreDataSchema>;
