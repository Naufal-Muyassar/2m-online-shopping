import { z } from "zod";
import { ROLES } from "../constants";
import { normalizeIdentifier, normalizePhone } from "../identity";

// The phone number an account signs in with. Every route that creates or edits an account uses this, so the stored form
// always matches what login looks up.
export const accountPhoneSchema = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+?[0-9]{8,16}$/, "Nomor telepon tidak valid"));

export const authUserSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(ROLES),
  name: z.string(),
  phone: z.string(),
  branch_id: z.string().uuid().nullable(),
  partner_id: z.string().uuid().nullable(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

// POST /auth/login
export const loginRequestSchema = z.object({
  identifier: z.string().transform(normalizeIdentifier).pipe(z.string().min(1)),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

// POST /auth/register (customers only; responds with LoginResponse)
export const registerRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: accountPhoneSchema,
  email: z.string().trim().toLowerCase().email().optional(),
  password: z.string().min(8).max(100),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginResponseSchema = z.object({
  access_token: z.string(),
  user: authUserSchema,
});
export type LoginResponse = z.infer<typeof loginResponseSchema>;

// POST /auth/refresh (refresh token travels in the HttpOnly cookie)
export const refreshResponseSchema = z.object({ access_token: z.string() });
export type RefreshResponse = z.infer<typeof refreshResponseSchema>;

// GET /auth/me
export const meResponseSchema = z.object({ user: authUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;
