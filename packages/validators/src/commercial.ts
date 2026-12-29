import { organizationRoles } from "@scopesnap/domain";
import { z } from "zod";

const organizationRoleSchema = z.enum(organizationRoles);
const isoDateTimeSchema = z.iso.datetime();

export const idSchema = z.uuid();

const requiredName = z.string().trim().min(1).max(200);
const optionalNote = z
  .union([z.string().trim().max(4000), z.null()])
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null));
const optionalShort = z
  .union([z.string().trim().max(200), z.null()])
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null));
const optionalEmail = z
  .union([z.string().trim().max(320), z.null()])
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null))
  .pipe(z.union([z.email(), z.null()]));

export const currencyCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/, "Use a three-letter currency code");

export const measurementSystemSchema = z.enum(["IMPERIAL", "METRIC"]);

export const workspaceCurrentSchema = z.object({
  organizationId: idSchema,
  name: z.string(),
  role: organizationRoleSchema,
  currencyCode: currencyCodeSchema,
  measurementSystem: measurementSystemSchema,
  serviceCity: z.string().nullable(),
  serviceRegion: z.string().nullable(),
  servicePostalCode: z.string().nullable(),
  branding: z
    .object({
      legalName: z.string(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      website: z.string().nullable(),
      proposalNote: z.string().nullable(),
    })
    .nullable(),
  canManageOrganization: z.boolean(),
  canCreateProject: z.boolean(),
});

export const workspaceUpdateSchema = z.object({
  currencyCode: currencyCodeSchema,
  measurementSystem: measurementSystemSchema,
  legalName: requiredName,
  phone: optionalShort,
  email: optionalEmail,
  website: optionalShort,
  proposalNote: optionalNote,
  serviceCity: optionalShort,
  serviceRegion: optionalShort,
  servicePostalCode: optionalShort,
});

export const memberSchema = z.object({
  membershipId: idSchema,
  userId: idSchema,
  displayName: z.string().nullable(),
  email: z.string(),
  role: organizationRoleSchema,
});

export const customerListItemSchema = z.object({
  id: idSchema,
  displayName: z.string(),
});

export const contactSchema = z.object({
  id: idSchema,
  customerId: idSchema,
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  label: z.string().nullable(),
  isPrimary: z.boolean(),
});

export const customerSchema = customerListItemSchema.extend({
  notes: z.string().nullable(),
  archivedAt: isoDateTimeSchema.nullable(),
  contacts: z.array(contactSchema),
});

export const customerCreateSchema = z.object({
  displayName: requiredName,
  notes: optionalNote,
});

export const customerUpdateSchema = customerCreateSchema.extend({
  id: idSchema,
});

export const contactCreateSchema = z.object({
  customerId: idSchema,
  name: requiredName,
  email: optionalEmail,
  phone: optionalShort,
  label: optionalShort,
  isPrimary: z.boolean().optional(),
});

export const contactUpdateSchema = contactCreateSchema.omit({ customerId: true }).extend({
  id: idSchema,
});

export const propertyListItemSchema = z.object({
  id: idSchema,
  customerId: idSchema,
  name: z.string(),
  line1: z.string(),
  city: z.string(),
  region: z.string(),
});

export const propertySchema = propertyListItemSchema.extend({
  line2: z.string().nullable(),
  postalCode: z.string(),
  country: z.string(),
  notes: z.string().nullable(),
  archivedAt: isoDateTimeSchema.nullable(),
});

export const propertyCreateSchema = z.object({
  customerId: idSchema,
  name: requiredName,
  line1: requiredName,
  line2: optionalShort,
  city: requiredName,
  region: requiredName,
  postalCode: requiredName,
  country: z.string().trim().length(2).optional(),
  notes: optionalNote,
});

export const propertyUpdateSchema = propertyCreateSchema.omit({ customerId: true }).extend({
  id: idSchema,
});

export const propertyListInputSchema = z.object({
  customerId: idSchema.optional(),
});

export const areaSchema = z.object({
  id: idSchema,
  propertyId: idSchema,
  parentAreaId: idSchema.nullable(),
  name: z.string(),
  sortOrder: z.number().int(),
});

export const areaCreateSchema = z.object({
  propertyId: idSchema,
  parentAreaId: idSchema.nullable().optional(),
  name: requiredName,
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

export const areaUpdateSchema = z.object({
  id: idSchema,
  name: requiredName.optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  parentAreaId: idSchema.nullable().optional(),
});

export const areaListInputSchema = z.object({
  propertyId: idSchema,
});

export const projectListItemSchema = z.object({
  id: idSchema,
  name: z.string(),
  customerId: idSchema,
  customerName: z.string(),
  propertyId: idSchema,
  propertyName: z.string(),
  propertyAddress: z.string(),
  updatedAt: isoDateTimeSchema,
});

export const assignmentSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  membershipId: idSchema,
  displayName: z.string().nullable(),
  email: z.string(),
  role: organizationRoleSchema,
});

export const projectDetailSchema = z.object({
  id: idSchema,
  name: z.string(),
  archivedAt: isoDateTimeSchema.nullable(),
  updatedAt: isoDateTimeSchema,
  customer: customerSchema,
  property: propertySchema.extend({
    areas: z.array(areaSchema),
  }),
  assignments: z.array(assignmentSchema),
});

export const projectCreateSchema = z.object({
  customerId: idSchema,
  propertyId: idSchema,
  name: requiredName,
});

export const projectUpdateSchema = z.object({
  id: idSchema,
  name: requiredName,
});

export const assignmentAddSchema = z.object({
  projectId: idSchema,
  membershipId: idSchema,
});

export const assignmentRemoveSchema = z.object({
  assignmentId: idSchema,
});

export const idInputSchema = z.object({
  id: idSchema,
});

export type WorkspaceCurrent = z.infer<typeof workspaceCurrentSchema>;
export type WorkspaceUpdate = z.infer<typeof workspaceUpdateSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Customer = z.infer<typeof customerSchema>;
export type Property = z.infer<typeof propertySchema>;
export type ProjectDetail = z.infer<typeof projectDetailSchema>;
export type ProjectListItem = z.infer<typeof projectListItemSchema>;
