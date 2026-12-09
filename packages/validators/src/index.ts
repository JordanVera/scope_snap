import { z } from "zod";
import { organizationRoles } from "@scopesnap/domain";

/** Exact decimal text. No binary floats cross the API. */
export const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Expected a base-10 decimal string");

export const isoDateTimeSchema = z.iso.datetime();

export const organizationRoleSchema = z.enum(organizationRoles);

export const sessionCurrentSchema = z.object({
  clerkUserId: z.string().min(1),
  userId: z.string().nullable(),
  organizationId: z.string().nullable(),
  role: organizationRoleSchema.nullable(),
});

export type SessionCurrent = z.infer<typeof sessionCurrentSchema>;
