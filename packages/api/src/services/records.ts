import { createId, type OrganizationRole } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { TRPCError } from "@trpc/server";

export type Actor = {
  organizationId: string;
  userId: string;
  role: OrganizationRole;
};

export function notFound(): never {
  throw new TRPCError({
    code: "NOT_FOUND",
    message: "That record is not in this company.",
  });
}

export function badRequest(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

export function iso(value: Date): string {
  return value.toISOString();
}

export async function writeAudit(
  input: {
    organizationId: string;
    actorUserId: string | null;
    action: string;
    resourceType: string;
    resourceId: string;
  },
  db = getDb() as Pick<ReturnType<typeof getDb>, "auditLog">,
) {
  await db.auditLog.create({
    data: {
      id: createId(),
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
    },
  });
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

type ContactRow = {
  id: string;
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  label: string | null;
  isPrimary: boolean;
};

export function mapContact(row: ContactRow) {
  return {
    id: row.id,
    customerId: row.customerId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    label: row.label,
    isPrimary: row.isPrimary,
  };
}

type CustomerRow = {
  id: string;
  displayName: string;
  notes: string | null;
  archivedAt: Date | null;
  contacts?: ContactRow[];
};

export function mapCustomer(row: CustomerRow) {
  return {
    id: row.id,
    displayName: row.displayName,
    notes: row.notes,
    archivedAt: row.archivedAt ? iso(row.archivedAt) : null,
    contacts: (row.contacts ?? []).map(mapContact),
  };
}

type PropertyRow = {
  id: string;
  customerId: string;
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  notes: string | null;
  archivedAt: Date | null;
};

export function mapProperty(row: PropertyRow) {
  return {
    id: row.id,
    customerId: row.customerId,
    name: row.name,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    region: row.region,
    postalCode: row.postalCode,
    country: row.country,
    notes: row.notes,
    archivedAt: row.archivedAt ? iso(row.archivedAt) : null,
  };
}

export async function assertAreaParent(input: {
  organizationId: string;
  propertyId: string;
  areaId: string | null;
  parentAreaId: string | null;
}) {
  if (!input.parentAreaId) {
    return;
  }
  if (input.parentAreaId === input.areaId) {
    badRequest("An area cannot contain itself.");
  }

  const db = getDb();
  const seen = new Set<string>();
  let current: string | null = input.parentAreaId;

  while (current) {
    if (input.areaId && current === input.areaId) {
      badRequest("An area cannot contain itself.");
    }
    if (seen.has(current)) {
      badRequest("An area cannot contain itself.");
    }
    seen.add(current);

    const parent: { parentAreaId: string | null } | null =
      await db.propertyArea.findFirst({
        where: {
          id: current,
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          archivedAt: null,
        },
        select: { parentAreaId: true },
      });
    if (!parent) {
      notFound();
    }
    current = parent.parentAreaId;
  }
}
