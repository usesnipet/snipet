import { z } from "zod";

/** A person, global across tenants: what they can do in each one is their tenant member's role. Never carries the password hash. */
export const userSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.string().nullable(),
  emailVerifiedAt: z.coerce.date().nullable(),
  name: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type User = z.infer<typeof userSchema>;

export const createUserSchema = z.object({
  username: z.string().min(1).max(255),
  email: z.email().max(255).optional(),
  name: z.string().min(1).max(255),
  password: z.string().min(8).max(255),
});
export type CreateUser = z.infer<typeof createUserSchema>;

/** Username is the login handle and never changes. */
export const updateUserSchema = createUserSchema.omit({ username: true }).partial();
export type UpdateUser = z.infer<typeof updateUserSchema>;
