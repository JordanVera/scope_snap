import { createId } from "@scopesnap/domain";
import { roleHasPermission } from "@scopesnap/auth";
import { getDb, Prisma, type PrismaClient } from "@scopesnap/db";
import type { SyncPush, SyncResult } from "@scopesnap/validators";
import { syncResultSchema } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { lockWalkthrough } from "./evidence-storage";
import type { Actor } from "./records";
import { badRequest, isUniqueViolation, notFound, writeAudit } from "./records";

type Tx = Prisma.TransactionClient;

function assertCapture(actor: Actor): void {
  if (!roleHasPermission(actor.role, "walkthrough:capture")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

async function requireWalkthrough(tx: Tx, organizationId: string, walkthroughId: string) {
  const walkthrough = await tx.walkthrough.findFirst({
    where: { id: walkthroughId, organizationId },
    include: { project: { select: { propertyId: true } } },
  });
  if (!walkthrough) {
    notFound();
  }
  return walkthrough;
}

async function requireArea(
  tx: Tx,
  organizationId: string,
  propertyId: string,
  areaId: string,
) {
  const area = await tx.propertyArea.findFirst({
    where: { id: areaId, organizationId, propertyId, archivedAt: null },
    select: { id: true },
  });
  if (!area) {
    notFound();
  }
}

async function applyOperation(tx: Tx, actor: Actor, input: SyncPush): Promise<void> {
  const organizationId = actor.organizationId;

  if (input.operationType === "project.draft") {
    // A phone can start a visit before anyone has typed customer or address details. That is a
    // project create, so it needs the same permission as creating one on the web.
    if (!roleHasPermission(actor.role, "project:create")) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have permission to do that.",
      });
    }
    const existing = await tx.project.findUnique({ where: { id: input.entityId } });
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      return;
    }
    const [customer, property] = await Promise.all([
      tx.customer.findUnique({
        where: { id: input.customerId },
        select: { organizationId: true },
      }),
      tx.property.findUnique({
        where: { id: input.propertyId },
        select: { organizationId: true },
      }),
    ]);
    if (
      (customer && customer.organizationId !== organizationId) ||
      (property && property.organizationId !== organizationId)
    ) {
      notFound();
    }
    if (!customer) {
      await tx.customer.create({
        data: {
          id: input.customerId,
          organizationId,
          displayName: "Customer to be added",
        },
      });
    }
    if (!property) {
      await tx.property.create({
        data: {
          id: input.propertyId,
          organizationId,
          customerId: input.customerId,
          name: input.name,
          line1: "Address to be added",
          city: "",
          region: "",
          postalCode: "",
        },
      });
    }
    await tx.project.create({
      data: {
        id: input.entityId,
        organizationId,
        customerId: input.customerId,
        propertyId: input.propertyId,
        name: input.name,
      },
    });
    return;
  }

  if (input.operationType === "area.local") {
    const existing = await tx.propertyArea.findUnique({ where: { id: input.entityId } });
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      return;
    }
    const project = await tx.project.findFirst({
      where: { id: input.projectId, organizationId, archivedAt: null },
      select: { propertyId: true },
    });
    if (!project) {
      notFound();
    }
    const sortOrder = await tx.propertyArea.count({
      where: { organizationId, propertyId: project.propertyId },
    });
    await tx.propertyArea.create({
      data: {
        id: input.entityId,
        organizationId,
        propertyId: project.propertyId,
        name: input.name,
        sortOrder,
      },
    });
    return;
  }

  if (input.operationType === "walkthrough.start") {
    const existing = await tx.walkthrough.findUnique({ where: { id: input.entityId } });
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      return;
    }
    const project = await tx.project.findFirst({
      where: { id: input.projectId, organizationId, archivedAt: null },
      select: { id: true },
    });
    if (!project) {
      notFound();
    }
    await tx.walkthrough.create({
      data: {
        id: input.entityId,
        organizationId,
        projectId: input.projectId,
        status: "RECORDING",
        startedAt: new Date(input.startedAt),
        interrupted: false,
      },
    });
    return;
  }

  if (input.operationType === "walkthrough.review") {
    if (!(await lockWalkthrough(tx, { organizationId, walkthroughId: input.entityId }))) {
      notFound();
    }
    const walkthrough = await tx.walkthrough.findFirst({
      where: { id: input.entityId, organizationId },
      select: { id: true },
    });
    if (!walkthrough) {
      notFound();
    }
    await tx.walkthrough.update({
      where: { id: walkthrough.id },
      data: {
        status: "REVIEW",
        endedAt: new Date(input.endedAt),
        interrupted: input.interrupted,
      },
    });
    return;
  }

  if (
    input.operationType === "segment.video" ||
    input.operationType === "segment.voice"
  ) {
    if (
      !(await lockWalkthrough(tx, { organizationId, walkthroughId: input.walkthroughId }))
    ) {
      notFound();
    }
    const kind = input.operationType === "segment.video" ? "VIDEO" : "VOICE";
    const existing = await tx.walkthroughSegment.findUnique({
      where: { id: input.entityId },
    });
    if (existing) {
      if (
        existing.organizationId !== organizationId ||
        existing.walkthroughId !== input.walkthroughId ||
        existing.kind !== kind
      ) {
        notFound();
      }
      // Replaying a create acknowledges the original ID, never revives a tombstone.
      return;
    }
    await requireWalkthrough(tx, organizationId, input.walkthroughId);
    await tx.walkthroughSegment.create({
      data: {
        id: input.entityId,
        organizationId,
        walkthroughId: input.walkthroughId,
        kind,
        durationMs: input.durationMs,
        startedAt: new Date(input.startedAt),
        createdAt: new Date(input.startedAt),
      },
    });
    return;
  }

  if (input.operationType === "entry.note") {
    const existing = await tx.observation.findUnique({ where: { id: input.entityId } });
    const walkthrough = await requireWalkthrough(tx, organizationId, input.walkthroughId);
    if (input.areaId) {
      await requireArea(tx, organizationId, walkthrough.project.propertyId, input.areaId);
    }
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      if (input.version > existing.version) {
        await tx.observation.update({
          where: { id: existing.id },
          data: { body: input.text, version: input.version, areaId: input.areaId },
        });
      }
      return;
    }
    await tx.observation.create({
      data: {
        id: input.entityId,
        organizationId,
        walkthroughId: input.walkthroughId,
        areaId: input.areaId,
        body: input.text,
        source: "USER",
        version: input.version,
        createdAt: new Date(input.createdAt),
      },
    });
    return;
  }

  if (input.operationType === "entry.measurement") {
    const existing = await tx.measurement.findUnique({ where: { id: input.entityId } });
    const walkthrough = await requireWalkthrough(tx, organizationId, input.walkthroughId);
    if (input.areaId) {
      await requireArea(tx, organizationId, walkthrough.project.propertyId, input.areaId);
    }
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      if (input.version > existing.version) {
        await tx.measurement.update({
          where: { id: existing.id },
          data: {
            quantity: input.quantity,
            unit: input.unit,
            version: input.version,
            areaId: input.areaId,
          },
        });
      }
      return;
    }
    await tx.measurement.create({
      data: {
        id: input.entityId,
        organizationId,
        walkthroughId: input.walkthroughId,
        areaId: input.areaId,
        quantity: input.quantity,
        unit: input.unit,
        version: input.version,
        createdAt: new Date(input.createdAt),
      },
    });
    return;
  }

  if (input.operationType === "entry.room") {
    const existing = await tx.walkthroughAreaChange.findUnique({
      where: { id: input.entityId },
    });
    if (existing) {
      if (existing.organizationId !== organizationId) {
        notFound();
      }
      return;
    }
    const walkthrough = await requireWalkthrough(tx, organizationId, input.walkthroughId);
    await requireArea(tx, organizationId, walkthrough.project.propertyId, input.areaId);
    await tx.walkthroughAreaChange.create({
      data: {
        id: input.entityId,
        organizationId,
        walkthroughId: input.walkthroughId,
        areaId: input.areaId,
        label: input.label,
        createdAt: new Date(input.createdAt),
      },
    });
    return;
  }

  if (input.operationType === "entry.bookmark" || input.operationType === "entry.photo") {
    if (
      !(await lockWalkthrough(tx, { organizationId, walkthroughId: input.walkthroughId }))
    ) {
      notFound();
    }
    const kind = input.operationType === "entry.bookmark" ? "BOOKMARK" : "PHOTO";
    const existing = await tx.evidenceReference.findUnique({
      where: { id: input.entityId },
    });
    if (existing) {
      if (
        existing.organizationId !== organizationId ||
        existing.walkthroughId !== input.walkthroughId ||
        existing.kind !== kind
      ) {
        notFound();
      }
      return;
    }
    await requireWalkthrough(tx, organizationId, input.walkthroughId);
    if (input.operationType === "entry.photo" && input.areaId) {
      const walkthrough = await requireWalkthrough(
        tx,
        organizationId,
        input.walkthroughId,
      );
      await requireArea(tx, organizationId, walkthrough.project.propertyId, input.areaId);
    }
    if (input.operationType === "entry.bookmark") {
      const segment = await tx.walkthroughSegment.findFirst({
        where: {
          id: input.segmentId,
          organizationId,
          walkthroughId: input.walkthroughId,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!segment) {
        notFound();
      }
    }
    await tx.evidenceReference.create({
      data: {
        id: input.entityId,
        organizationId,
        walkthroughId: input.walkthroughId,
        segmentId: input.operationType === "entry.bookmark" ? input.segmentId : null,
        kind,
        offsetMs: input.operationType === "entry.bookmark" ? input.offsetMs : null,
        createdAt: new Date(input.createdAt),
      },
    });
    return;
  }

  badRequest("That sync operation is not supported.");
}

function resultOf(input: SyncPush): SyncResult {
  return syncResultSchema.parse({
    entityId: input.entityId,
    operationType: input.operationType,
    idempotencyKey: input.idempotencyKey,
  });
}

async function existingReceipt(
  db: PrismaClient,
  actor: Actor,
  input: SyncPush,
): Promise<SyncResult | null> {
  const receipt = await db.syncReceipt.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: actor.organizationId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  if (!receipt) {
    return null;
  }
  if (
    receipt.entityId !== input.entityId ||
    receipt.operationType !== input.operationType
  ) {
    badRequest("That idempotency key was already used.");
  }
  return resultOf(input);
}

export async function pushSync(actor: Actor, input: SyncPush): Promise<SyncResult> {
  assertCapture(actor);
  const db = getDb();
  const prior = await existingReceipt(db, actor, input);
  if (prior) {
    return prior;
  }

  try {
    await db.$transaction(async (tx) => {
      const again = await tx.syncReceipt.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: actor.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (again) {
        if (
          again.entityId !== input.entityId ||
          again.operationType !== input.operationType
        ) {
          badRequest("That idempotency key was already used.");
        }
        return;
      }
      await applyOperation(tx, actor, input);
      await tx.syncReceipt.create({
        data: {
          id: createId(),
          organizationId: actor.organizationId,
          idempotencyKey: input.idempotencyKey,
          operationType: input.operationType,
          entityId: input.entityId,
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await existingReceipt(db, actor, input);
      if (raced) {
        return raced;
      }
    }
    throw error;
  }

  if (input.operationType === "project.draft") {
    await writeAudit({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "project.draft",
      resourceType: "Project",
      resourceId: input.entityId,
    });
  }

  if (input.operationType === "walkthrough.start") {
    await writeAudit({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "walkthrough.start",
      resourceType: "Walkthrough",
      resourceId: input.entityId,
    });
  }

  return resultOf(input);
}
