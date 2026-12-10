import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { areaSchema, propertyListItemSchema, propertySchema } from "@scopesnap/validators";
import type { Actor } from "./records";
import { assertAreaParent, badRequest, mapProperty, notFound } from "./records";
import { touchAudit } from "./workspace";

async function requireOpenCustomer(actor: Actor, customerId: string) {
  const customer = await getDb().customer.findFirst({
    where: { id: customerId, organizationId: actor.organizationId, archivedAt: null },
    select: { id: true },
  });
  if (!customer) {
    notFound();
  }
}

export async function listProperties(actor: Actor, customerId?: string) {
  const rows = await getDb().property.findMany({
    where: {
      organizationId: actor.organizationId,
      archivedAt: null,
      ...(customerId ? { customerId } : {}),
    },
    orderBy: { name: "asc" },
  });
  return rows.map((row) =>
    propertyListItemSchema.parse({
      id: row.id,
      customerId: row.customerId,
      name: row.name,
      line1: row.line1,
      city: row.city,
      region: row.region,
    }),
  );
}

export async function getProperty(actor: Actor, id: string) {
  const row = await getDb().property.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!row) {
    notFound();
  }
  return propertySchema.parse(mapProperty(row));
}

export async function createProperty(
  actor: Actor,
  input: {
    customerId: string;
    name: string;
    line1: string;
    line2?: string | null;
    city: string;
    region: string;
    postalCode: string;
    country?: string;
    notes?: string | null;
  },
) {
  await requireOpenCustomer(actor, input.customerId);
  const row = await getDb().property.create({
    data: {
      id: createId(),
      organizationId: actor.organizationId,
      customerId: input.customerId,
      name: input.name,
      line1: input.line1,
      line2: input.line2 ?? null,
      city: input.city,
      region: input.region,
      postalCode: input.postalCode,
      country: input.country ?? "US",
      notes: input.notes ?? null,
    },
  });
  await touchAudit(actor, "property.create", "Property", row.id);
  return getProperty(actor, row.id);
}

export async function updateProperty(
  actor: Actor,
  input: {
    id: string;
    name: string;
    line1: string;
    line2?: string | null;
    city: string;
    region: string;
    postalCode: string;
    country?: string;
    notes?: string | null;
  },
) {
  const existing = await getDb().property.findFirst({
    where: { id: input.id, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!existing) {
    notFound();
  }
  await getDb().property.update({
    where: { id: existing.id },
    data: {
      name: input.name,
      line1: input.line1,
      line2: input.line2 ?? null,
      city: input.city,
      region: input.region,
      postalCode: input.postalCode,
      country: input.country ?? existing.country,
      notes: input.notes ?? null,
    },
  });
  await touchAudit(actor, "property.update", "Property", existing.id);
  return getProperty(actor, existing.id);
}

export async function archiveProperty(actor: Actor, id: string) {
  const result = await getDb().property.updateMany({
    where: { id, organizationId: actor.organizationId, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  if (result.count === 0) {
    notFound();
  }
  await touchAudit(actor, "property.archive", "Property", id);
  return getProperty(actor, id);
}

export async function listAreas(actor: Actor, propertyId: string) {
  const property = await getDb().property.findFirst({
    where: { id: propertyId, organizationId: actor.organizationId },
    select: { id: true },
  });
  if (!property) {
    notFound();
  }
  const rows = await getDb().propertyArea.findMany({
    where: { organizationId: actor.organizationId, propertyId, archivedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((row) =>
    areaSchema.parse({
      id: row.id,
      propertyId: row.propertyId,
      parentAreaId: row.parentAreaId,
      name: row.name,
      sortOrder: row.sortOrder,
    }),
  );
}

export async function createArea(
  actor: Actor,
  input: { propertyId: string; parentAreaId?: string | null; name: string; sortOrder?: number },
) {
  const property = await getDb().property.findFirst({
    where: { id: input.propertyId, organizationId: actor.organizationId, archivedAt: null },
    select: { id: true },
  });
  if (!property) {
    notFound();
  }
  await assertAreaParent({
    organizationId: actor.organizationId,
    propertyId: input.propertyId,
    areaId: null,
    parentAreaId: input.parentAreaId ?? null,
  });
  const row = await getDb().propertyArea.create({
    data: {
      id: createId(),
      organizationId: actor.organizationId,
      propertyId: input.propertyId,
      parentAreaId: input.parentAreaId ?? null,
      name: input.name,
      sortOrder: input.sortOrder ?? 0,
    },
  });
  await touchAudit(actor, "area.create", "PropertyArea", row.id);
  return areaSchema.parse({
    id: row.id,
    propertyId: row.propertyId,
    parentAreaId: row.parentAreaId,
    name: row.name,
    sortOrder: row.sortOrder,
  });
}

export async function updateArea(
  actor: Actor,
  input: { id: string; name?: string; sortOrder?: number; parentAreaId?: string | null },
) {
  const existing = await getDb().propertyArea.findFirst({
    where: { id: input.id, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!existing) {
    notFound();
  }
  if (input.parentAreaId !== undefined) {
    await assertAreaParent({
      organizationId: actor.organizationId,
      propertyId: existing.propertyId,
      areaId: existing.id,
      parentAreaId: input.parentAreaId,
    });
  }
  const row = await getDb().propertyArea.update({
    where: { id: existing.id },
    data: {
      name: input.name ?? existing.name,
      sortOrder: input.sortOrder ?? existing.sortOrder,
      parentAreaId: input.parentAreaId === undefined ? existing.parentAreaId : input.parentAreaId,
    },
  });
  await touchAudit(actor, "area.update", "PropertyArea", row.id);
  return areaSchema.parse({
    id: row.id,
    propertyId: row.propertyId,
    parentAreaId: row.parentAreaId,
    name: row.name,
    sortOrder: row.sortOrder,
  });
}

export async function archiveArea(actor: Actor, id: string) {
  const existing = await getDb().propertyArea.findFirst({
    where: { id, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!existing) {
    notFound();
  }
  const child = await getDb().propertyArea.findFirst({
    where: {
      organizationId: actor.organizationId,
      parentAreaId: existing.id,
      archivedAt: null,
    },
    select: { id: true },
  });
  if (child) {
    badRequest("Archive the areas inside this one first.");
  }
  await getDb().propertyArea.update({
    where: { id: existing.id },
    data: { archivedAt: new Date() },
  });
  await touchAudit(actor, "area.archive", "PropertyArea", existing.id);
  return { id: existing.id };
}
