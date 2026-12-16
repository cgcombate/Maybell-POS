import { z } from "zod";

export const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  next: z
    .string()
    .startsWith("/", "Redirect must be a relative path")
    .refine((value) => !value.startsWith("//"), "Redirect must be a relative path")
    .optional(),
});

export type SignInInput = z.infer<typeof signInSchema>;
