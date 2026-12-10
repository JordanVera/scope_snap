import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { contactSchema, customerListItemSchema, customerSchema } from "@scopesnap/validators";
import type { Actor } from "./records";
import { mapContact, mapCustomer, notFound } from "./records";
import { touchAudit } from "./workspace";

export async function listCustomers(actor: Actor) {
  const rows = await getDb().customer.findMany({
    where: { organizationId: actor.organizationId, archivedAt: null },
    orderBy: { displayName: "asc" },
  });
  return rows.map((row) => customerListItemSchema.parse({ id: row.id, displayName: row.displayName }));
}

export async function getCustomer(actor: Actor, id: string) {
  const row = await getDb().customer.findFirst({
    where: { id, organizationId: actor.organizationId },
    include: { contacts: { where: { archivedAt: null }, orderBy: { name: "asc" } } },
  });
  if (!row) {
    notFound();
  }
  return customerSchema.parse(mapCustomer(row));
}

async function requireOpenCustomer(actor: Actor, id: string) {
  const row = await getDb().customer.findFirst({
    where: { id, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!row) {
    notFound();
  }
  return row;
}

export async function createCustomer(
  actor: Actor,
  input: { displayName: string; notes?: string | null },
) {
  const row = await getDb().customer.create({
    data: {
      id: createId(),
      organizationId: actor.organizationId,
      displayName: input.displayName,
      notes: input.notes ?? null,
    },
  });
  await touchAudit(actor, "customer.create", "Customer", row.id);
  return getCustomer(actor, row.id);
}

export async function updateCustomer(
  actor: Actor,
  input: { id: string; displayName: string; notes?: string | null },
) {
  await requireOpenCustomer(actor, input.id);
  await getDb().customer.update({
    where: { id: input.id },
    data: { displayName: input.displayName, notes: input.notes ?? null },
  });
  await touchAudit(actor, "customer.update", "Customer", input.id);
  return getCustomer(actor, input.id);
}

export async function archiveCustomer(actor: Actor, id: string) {
  const result = await getDb().customer.updateMany({
    where: { id, organizationId: actor.organizationId, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  if (result.count === 0) {
    notFound();
  }
  await touchAudit(actor, "customer.archive", "Customer", id);
  return getCustomer(actor, id);
}

export async function createContact(
  actor: Actor,
  input: {
    customerId: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    label?: string | null;
    isPrimary?: boolean;
  },
) {
  await requireOpenCustomer(actor, input.customerId);
  const row = await getDb().customerContact.create({
    data: {
      id: createId(),
      organizationId: actor.organizationId,
      customerId: input.customerId,
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      label: input.label ?? null,
      isPrimary: input.isPrimary ?? false,
    },
  });
  await touchAudit(actor, "customer_contact.create", "CustomerContact", row.id);
  return contactSchema.parse(mapContact(row));
}

export async function updateContact(
  actor: Actor,
  input: {
    id: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    label?: string | null;
    isPrimary?: boolean;
  },
) {
  const existing = await getDb().customerContact.findFirst({
    where: { id: input.id, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!existing) {
    notFound();
  }
  const row = await getDb().customerContact.update({
    where: { id: existing.id },
    data: {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      label: input.label ?? null,
      isPrimary: input.isPrimary ?? false,
    },
  });
  await touchAudit(actor, "customer_contact.update", "CustomerContact", row.id);
  return contactSchema.parse(mapContact(row));
}
