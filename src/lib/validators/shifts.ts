import { z } from "zod";

export const openShiftSchema = z.object({
  starting_cash: z.number().nonnegative("Starting cash cannot be negative"),
});

export const closeShiftSchema = z.object({
  counted_cash: z.number().nonnegative("Counted cash cannot be negative"),
});

export type OpenShiftInput = z.input<typeof openShiftSchema>;
export type CloseShiftInput = z.input<typeof closeShiftSchema>;
