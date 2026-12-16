import { z } from "zod";

const nullableUuid = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z.uuid().nullish(),
);

const roleSchema = z.enum(["admin", "cashier"]);

const fullNameSchema = z
  .string()
  .trim()
  .min(1, "Full name is required")
  .max(200, "Full name is too long");

const branchRule = (value: { role: "admin" | "cashier"; branch_id?: string | null }) =>
  value.role === "cashier" && !value.branch_id
    ? "Cashiers must be assigned a branch"
    : null;

export const createStaffSchema = z
  .object({
    full_name: fullNameSchema,
    email: z.email("Enter a valid email address"),
    password: z
      .string()
      .min(6, "Password must be at least 6 characters")
      .max(72, "Password is too long"),
    role: roleSchema,
    branch_id: nullableUuid,
    is_active: z.boolean().default(true),
  })
  .superRefine((value, context) => {
    const message = branchRule(value);
    if (message) {
      context.addIssue({
        code: "custom",
        message,
        path: ["branch_id"],
      });
    }
  });

export const updateStaffSchema = z
  .object({
    id: z.uuid(),
    full_name: fullNameSchema,
    role: roleSchema,
    branch_id: nullableUuid,
    is_active: z.boolean(),
  })
  .superRefine((value, context) => {
    const message = branchRule(value);
    if (message) {
      context.addIssue({
        code: "custom",
        message,
        path: ["branch_id"],
      });
    }
  });

export const adminPinSchema = z
  .object({
    new_pin: z
      .string()
      .trim()
      .regex(/^\d{4,6}$/, "Admin PIN must be 4 to 6 numeric digits"),
    confirm_pin: z.string().trim(),
  })
  .refine((value) => value.new_pin === value.confirm_pin, {
    message: "PIN confirmation does not match",
    path: ["confirm_pin"],
  });

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type AdminPinInput = z.infer<typeof adminPinSchema>;
