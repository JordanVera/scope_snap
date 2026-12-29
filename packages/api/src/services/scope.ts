import {
  aiScopeTaskId,
  aiStages,
  planAiRun,
  reviseTranscript,
  stageLabels,
  type AiStageName,
} from "@scopesnap/ai";
import { roleHasPermission } from "@scopesnap/auth";
import { createId } from "@scopesnap/domain";
import { getDb, type Prisma } from "@scopesnap/db";
import { deriveArea } from "@scopesnap/estimating";
import { scopeReviewSchema, type ScopeReview } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { buildEstimateDraft } from "./estimate";
import { deletedEvidenceCite, lockEvidenceRevision } from "./evidence-revision";
import { resumePendingMedia, retryFailedVisitMedia } from "./media";
import { visitAudioReady, visitMediaFailed, type MediaJobSnapshot } from "./media-ready";
import { decideAutoPrepare } from "./auto-prepare";
import { derivePipeline } from "./pipeline";
import { errorName, logPipeline } from "./pipeline-log";
import type { Actor } from "./records";
import { badRequest, notFound, writeAudit } from "./records";

const stageToEnum = {
  transcribe: "TRANSCRIBE",
  rooms: "ROOMS",
  dimensions: "DIMENSIONS",
  observe: "OBSERVE",
  scope: "SCOPE",
  clarify: "CLARIFY",
  gaps: "GAPS",
  rates: "RATES",
  checks: "CHECKS",
} as const;

const enumToStage: Record<(typeof stageToEnum)[AiStageName], AiStageName> = {
  TRANSCRIBE: "transcribe",
  ROOMS: "rooms",
  DIMENSIONS: "dimensions",
  OBSERVE: "observe",
  SCOPE: "scope",
  CLARIFY: "clarify",
  GAPS: "gaps",
  RATES: "rates",
  CHECKS: "checks",
};

function assertEdit(actor: Actor): void {
  if (!roleHasPermission(actor.role, "estimate:edit")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

function assertCapture(actor: Actor): void {
  if (!roleHasPermission(actor.role, "walkthrough:capture")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

async function walkthroughOrNotFound(actor: Actor, walkthroughId: string) {
  const walkthrough = await getDb().walkthrough.findFirst({
    where: { id: walkthroughId, organizationId: actor.organizationId },
  });
  if (!walkthrough) {
    notFound();
  }
  return walkthrough;
}

export async function getScopeReview(
  actor: Actor,
  walkthroughId: string,
): Promise<ScopeReview> {
  await walkthroughOrNotFound(actor, walkthroughId);
  await autoPrepareScope({ organizationId: actor.organizationId, walkthroughId });
  return getDb().$transaction((tx) => readScopeReview(tx, actor, walkthroughId), {
    isolationLevel: "RepeatableRead",
  });
}

async function readScopeReview(
  db: Prisma.TransactionClient,
  actor: Actor,
  walkthroughId: string,
): Promise<ScopeReview> {
  const where = { organizationId: actor.organizationId, walkthroughId };
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: walkthroughId, organizationId: actor.organizationId },
  });
  if (!walkthrough) notFound();
  const { evidenceRevision, processedEvidenceRevision } = walkthrough;
  const stale = evidenceRevision !== processedEvidenceRevision;
  const [runs, scope, transcripts, removedLinks] = await Promise.all([
    db.aiRun.findMany({
      where: { ...where, evidenceRevision },
      orderBy: { generation: "desc" },
      include: { stages: true },
    }),
    db.scope.findFirst({
      where: { organizationId: actor.organizationId, walkthroughId },
      include: {
        sections: {
          orderBy: { sortOrder: "asc" },
          include: {
            items: { orderBy: { createdAt: "asc" }, include: { evidenceLinks: true } },
          },
        },
        observations: { orderBy: { createdAt: "asc" } },
        questions: { include: { answers: true }, orderBy: { createdAt: "asc" } },
        gaps: { orderBy: { createdAt: "asc" } },
        checks: true,
      },
    }),
    db.transcript.findMany({
      where: { ...where, mediaAsset: { deletedAt: null } },
      include: { segments: true },
    }),
    db.evidenceLink.findMany({
      where: { ...where, ...deletedEvidenceCite },
      select: {
        id: true,
        ownerObservationId: true,
        ownerScopeItemId: true,
        ownerQuestionId: true,
        ownerGapId: true,
        ownerGap: { select: { promotedScopeItemId: true } },
      },
    }),
  ]);
  const removedLinkIds = new Set(removedLinks.map((link) => link.id));
  const affected = new Set(
    removedLinks.flatMap((link) => [
      link.ownerObservationId,
      link.ownerScopeItemId,
      link.ownerQuestionId,
      link.ownerGapId,
      link.ownerGap?.promotedScopeItemId,
    ]),
  );
  const visible = (row: { reviewState: string }) =>
    !stale || row.reviewState === "APPROVED" || row.reviewState === "EDITED";
  const latest = runs[0] ?? null;
  const observationGeneration = runs.find((run) =>
    run.stages.some((stage) => stage.stage === "OBSERVE" && stage.status === "SUCCEEDED"),
  )?.generation;
  // A stage that ran in an earlier generation still counts. Revising rooms starts a new
  // generation at the observation stage, and transcription is not repeated.
  const stages = aiStages.map((stage) => {
    const rows = runs
      .flatMap((run) => run.stages)
      .filter((item) => enumToStage[item.stage] === stage)
      .sort((left, right) => right.generation - left.generation);
    const row = rows[0];
    const status = row
      ? row.status === "SUCCEEDED"
        ? "succeeded"
        : row.status === "FAILED"
          ? "failed"
          : "pending"
      : "not_started";
    return { stage, label: stageLabels[stage], status } as const;
  });
  const [proposed, confirmed, mediaAssets] = await Promise.all([
    db.roomProposal.count({
      where: {
        ...where,
        status: "PROPOSED",
        ...(evidenceRevision > 0 ? { generation: latest?.generation ?? 0 } : {}),
      },
    }),
    db.roomProposal.count({
      where: {
        ...where,
        status: "CONFIRMED",
        ...(stale ? { generation: latest?.generation ?? 0 } : {}),
      },
    }),
    db.mediaAsset.findMany({
      where: { ...where, parentAssetId: null, deletedAt: null },
      select: {
        kind: true,
        parentAssetId: true,
        jobs: { select: { stage: true, status: true } },
      },
    }),
  ]);
  const roomsState =
    proposed > 0 ? "awaiting_confirmation" : confirmed > 0 ? "confirmed" : "none";
  const mediaSnapshots = mediaAssets as MediaJobSnapshot[];
  const mediaFailed = visitMediaFailed(mediaSnapshots);
  const pipeline = derivePipeline({
    mediaPending:
      walkthrough.status !== "REVIEW" ||
      (!visitAudioReady(mediaSnapshots) && !mediaFailed),
    mediaFailed,
    stages: Object.fromEntries(stages.map((item) => [item.stage, item.status])),
    run: latest
      ? {
          status:
            latest.status === "SUCCEEDED" && !stale
              ? "succeeded"
              : latest.status === "FAILED"
                ? "failed"
                : "pending",
        }
      : null,
    roomsState,
  });
  const latestSegments = transcripts.flatMap((transcript) => {
    const max = transcript.segments.reduce(
      (highest, segment) => Math.max(highest, segment.revision),
      0,
    );
    return transcript.segments.filter((segment) => segment.revision === max);
  });
  return scopeReviewSchema.parse({
    walkthroughId,
    projectId: walkthrough.projectId,
    evidenceRevision,
    processedEvidenceRevision,
    mock: (stale ? latest?.mock : scope?.mock) ?? latest?.mock ?? false,
    processingConfigured: Boolean(process.env.TRIGGER_SECRET_KEY),
    gatewayConfigured: Boolean(process.env.AI_GATEWAY_API_KEY),
    canEdit: roleHasPermission(actor.role, "estimate:edit"),
    run: latest
      ? {
          generation: latest.generation,
          evidenceRevision: latest.evidenceRevision,
          status:
            latest.status === "SUCCEEDED"
              ? "succeeded"
              : latest.status === "FAILED"
                ? "failed"
                : "pending",
          mock: latest.mock,
        }
      : null,
    pipeline,
    stages,
    transcript:
      transcripts.length === 0
        ? null
        : {
            mock: transcripts.some((transcript) => transcript.mock),
            originalText: transcripts
              .map((transcript) => transcript.originalText)
              .join("\n"),
            segments: latestSegments
              .sort((left, right) => left.startMs - right.startMs)
              .map((segment) => ({
                id: segment.id,
                revision: segment.revision,
                startMs: segment.startMs,
                endMs: segment.endMs,
                text: segment.text,
              })),
          },
    observations: (scope?.observations ?? [])
      .filter(
        (observation) =>
          visible(observation) &&
          (observation.reviewState !== "SUGGESTED" ||
            observationGeneration === undefined ||
            observation.generation === observationGeneration),
      )
      .map((observation) => ({
        id: observation.id,
        kind: observation.kind,
        reviewState: observation.reviewState,
        requiresReview: observation.requiresReview || affected.has(observation.id),
        evidenceRemoved: affected.has(observation.id),
        body: observation.body,
        modelBody: observation.modelBody,
      })),
    sections: (scope?.sections ?? [])
      .map((section) => ({
        id: section.id,
        name: section.name,
        items: section.items.filter(visible).map((item) => ({
          id: item.id,
          title: item.title,
          detail: item.detail,
          modelTitle: item.modelTitle,
          reviewState: item.reviewState,
          requiresReview: item.requiresReview || affected.has(item.id),
          evidenceRemoved: affected.has(item.id),
          quantity: item.quantity?.toString() ?? null,
          unit: item.unit,
          quantityOrigin: item.quantityOrigin,
          cites: item.evidenceLinks.flatMap((link) => {
            if (removedLinkIds.has(link.id)) return [];
            const id =
              link.transcriptSegmentId ??
              link.evidenceReferenceId ??
              link.measurementId ??
              link.userObservationId ??
              link.extractedObservationId;
            return id ? [{ kind: link.kind, id }] : [];
          }),
        })),
      }))
      .filter((section) => !stale || section.items.length > 0),
    questions: (scope?.questions ?? [])
      .filter((question) => !stale || question.status === "ANSWERED")
      .map((question) => ({
        id: question.id,
        body: question.body,
        reason: question.reason,
        critical: question.critical,
        status: question.status,
        answer: question.answers[0]?.body ?? null,
        evidenceRemoved: affected.has(question.id),
      })),
    gaps: (scope?.gaps ?? []).filter(visible).map((gap) => ({
      id: gap.id,
      title: gap.title,
      detail: gap.detail,
      reviewState: gap.reviewState,
      evidenceRemoved: affected.has(gap.id),
    })),
    checks: (stale ? [] : (scope?.checks ?? [])).map((check) => ({
      code: check.code,
      message: check.message,
    })),
  });
}

export type ScopeQueueState =
  "not_configured" | "running" | "ready" | "queued" | "empty" | "awaiting_submission";

type ScopeQueueResult = { state: ScopeQueueState; generation: number | null };

export async function submitEvidenceRevision(
  actor: Actor,
  input: { walkthroughId: string; expectedRevision: number },
): Promise<ScopeQueueResult> {
  assertEdit(actor);
  return queueScopeRun({
    organizationId: actor.organizationId,
    walkthroughId: input.walkthroughId,
    requestedStart: null,
    expectedRevision: input.expectedRevision,
  });
}

export async function prepareScope(
  actor: Actor,
  walkthroughId: string,
  requestedStart: AiStageName | null,
): Promise<{ state: ScopeQueueState; generation: number | null }> {
  assertEdit(actor);
  await walkthroughOrNotFound(actor, walkthroughId);
  return queueScopeRun({
    organizationId: actor.organizationId,
    walkthroughId,
    requestedStart,
  });
}

/** Run the pipeline again after a failure. The person who captured the visit can do this. */
export async function retryScope(
  actor: Actor,
  walkthroughId: string,
): Promise<{ state: ScopeQueueState; generation: number | null }> {
  assertCapture(actor);
  await walkthroughOrNotFound(actor, walkthroughId);
  await retryFailedVisitMedia({ organizationId: actor.organizationId, walkthroughId });
  const assets = await loadMediaSnapshots(actor.organizationId, walkthroughId);
  if (!visitAudioReady(assets) || visitMediaFailed(assets)) {
    logPipeline("scope.retry", {
      organizationId: actor.organizationId,
      walkthroughId,
      status: "waiting",
      reason: visitMediaFailed(assets) ? "media_failed" : "audio_not_ready",
    });
    return { state: "running", generation: null };
  }
  logPipeline("scope.retry", {
    organizationId: actor.organizationId,
    walkthroughId,
    status: "queued",
  });
  return queueScopeRun({
    organizationId: actor.organizationId,
    walkthroughId,
    requestedStart: null,
  });
}

/**
 * Queues the pipeline for a visit. The caller has already decided this person or system may do it.
 * One pending run is allowed per visit.
 */
export async function queueScopeRun(input: {
  organizationId: string;
  walkthroughId: string;
  requestedStart: AiStageName | null;
  expectedRevision?: number;
}): Promise<ScopeQueueResult> {
  const { organizationId, walkthroughId, requestedStart, expectedRevision } = input;
  const db = getDb();
  const queued = await db.$transaction(
    async (
      tx,
    ): Promise<
      | ScopeQueueResult
      | {
          runId: string;
          generation: number;
          start: AiStageName;
        }
    > => {
      const walkthrough = await lockEvidenceRevision(tx, input);
      if (!walkthrough) notFound();
      const revision = walkthrough.evidenceRevision;
      const stale = revision !== walkthrough.processedEvidenceRevision;
      if (expectedRevision !== undefined) {
        if (expectedRevision !== revision) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Evidence changed. Refresh before submitting.",
          });
        }
        if (walkthrough.status !== "REVIEW") {
          badRequest("Finish the walkthrough before submitting evidence.");
        }
      }
      if (expectedRevision !== undefined || revision > 0) {
        const asset = await tx.mediaAsset.findFirst({
          where: {
            organizationId,
            walkthroughId,
            deletedAt: null,
            parentAssetId: null,
            kind: { in: ["PHOTO", "VIDEO"] },
          },
          select: { id: true },
        });
        if (!asset) return { state: "empty", generation: null };
      }

      const newest = await tx.aiRun.findFirst({
        where: { organizationId, walkthroughId },
        orderBy: { generation: "desc" },
        include: { stages: true },
      });
      const current = newest?.evidenceRevision === revision ? newest : null;
      if (
        stale &&
        expectedRevision === undefined &&
        (!current || requestedStart !== null)
      ) {
        return { state: "awaiting_submission", generation: current?.generation ?? null };
      }
      if (current?.status === "PENDING") {
        return { state: "running", generation: current.generation };
      }
      const failedStage =
        current?.status === "FAILED"
          ? (aiStages.find((stage) =>
              current.stages.some(
                (row) => enumToStage[row.stage] === stage && row.status === "FAILED",
              ),
            ) ?? enumToStage[current.startStage])
          : null;
      const plan = planAiRun({
        hasPending: false,
        latestGeneration: newest?.generation ?? 0,
        requestedStart: !current && stale ? "transcribe" : requestedStart,
        failedStage,
      });
      if (plan.kind !== "start")
        return { state: "ready", generation: current?.generation ?? null };
      if (!process.env.TRIGGER_SECRET_KEY)
        return { state: "not_configured", generation: null };

      // The pending uniqueness constraint applies across revisions. Superseded jobs may
      // still be running, but their next guarded write will see the new walkthrough revision.
      await tx.aiRun.updateMany({
        where: {
          organizationId,
          walkthroughId,
          status: "PENDING",
          evidenceRevision: { not: revision },
        },
        data: { status: "FAILED", finishedAt: new Date() },
      });
      const data = {
        status: "PENDING",
        startStage: stageToEnum[plan.start],
        finishedAt: null,
      } as const;
      const runId = current?.generation === plan.generation ? current.id : createId();
      if (current?.id === runId) {
        await tx.aiRun.update({ where: { id: runId }, data });
      } else {
        await tx.aiRun.create({
          data: {
            ...data,
            id: runId,
            organizationId,
            walkthroughId,
            generation: plan.generation,
            evidenceRevision: revision,
          },
        });
      }
      return { runId, generation: plan.generation, start: plan.start };
    },
  );
  if ("state" in queued) {
    logPipeline("scope.queue", {
      organizationId,
      walkthroughId,
      ...queued,
      status: queued.state,
    });
    return queued;
  }
  const { runId, generation, start } = queued;
  try {
    const { tasks } = await import("@trigger.dev/sdk");
    await tasks.trigger(
      aiScopeTaskId,
      {
        organizationId,
        walkthroughId,
        generation,
        startStage: start,
      },
      { concurrencyKey: walkthroughId },
    );
  } catch (error) {
    await db.aiRun.updateMany({
      where: { id: runId, status: "PENDING" },
      data: { status: "FAILED", finishedAt: new Date() },
    });
    logPipeline(
      "scope.queue",
      {
        organizationId,
        walkthroughId,
        runId,
        generation,
        startStage: start,
        status: "failed",
        errorName: errorName(error),
      },
      "warn",
    );
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Scope processing could not be queued.",
    });
  }
  logPipeline("scope.queue", {
    organizationId,
    walkthroughId,
    runId,
    generation,
    startStage: start,
    status: "queued",
  });
  return { state: "queued", generation };
}

export type AutoPrepareResult =
  "queued" | "waiting" | "exists" | "not_configured" | "failed";

const scopeResumeAfterMs = 90_000;

async function resumeStaleScopeRun(input: {
  organizationId: string;
  walkthroughId: string;
  evidenceRevision: number;
}): Promise<void> {
  const db = getDb();
  const run = await db.aiRun.findFirst({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      evidenceRevision: input.evidenceRevision,
      status: "PENDING",
    },
    orderBy: { generation: "desc" },
    include: { stages: true },
  });
  if (!run) {
    return;
  }
  const touchedAt = Math.max(
    run.updatedAt.getTime(),
    ...run.stages.map((stage) => stage.updatedAt.getTime()),
    0,
  );
  if (Date.now() - touchedAt < scopeResumeAfterMs) {
    return;
  }
  const claimed = await db.aiRun.updateMany({
    where: { id: run.id, status: "PENDING", updatedAt: run.updatedAt },
    data: { updatedAt: new Date() },
  });
  if (claimed.count === 0) return;
  try {
    const { tasks } = await import("@trigger.dev/sdk");
    await tasks.trigger(
      aiScopeTaskId,
      {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        generation: run.generation,
        startStage: enumToStage[run.startStage],
      },
      { concurrencyKey: input.walkthroughId },
    );
  } catch {
    // The next review poll tries again.
  }
}

async function loadMediaSnapshots(
  organizationId: string,
  walkthroughId: string,
): Promise<MediaJobSnapshot[]> {
  return getDb().mediaAsset.findMany({
    where: { organizationId, walkthroughId, parentAssetId: null, deletedAt: null },
    select: {
      kind: true,
      parentAssetId: true,
      jobs: { select: { stage: true, status: true } },
    },
  });
}

/**
 * Starts the pipeline without a button press once the visit is finished, uploads are marked
 * complete, and every audio source is ready. Photos and frames may still be processing.
 * A leftover proposed room list is accepted and scope drafting is queued.
 */
export async function autoPrepareScope(input: {
  organizationId: string;
  walkthroughId: string;
}): Promise<AutoPrepareResult> {
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: input.walkthroughId, organizationId: input.organizationId },
    select: {
      status: true,
      uploadsCompletedAt: true,
      evidenceRevision: true,
      processedEvidenceRevision: true,
    },
  });
  const early = decideAutoPrepare({
    walkthrough,
    triggerConfigured: Boolean(process.env.TRIGGER_SECRET_KEY),
    pendingRunCount: 0,
    proposedRoomCount: 0,
    mediaFailed: false,
    audioReady: true,
    existingRunCount: 0,
  });
  if (early.status === "waiting" || early.status === "not_configured") {
    logPipeline(
      "scope.autoPrepare",
      {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        status: early.status,
        reason: early.reason,
        walkthroughStatus: walkthrough?.status ?? null,
      },
      early.status === "not_configured" ? "warn" : "info",
    );
    return early.status;
  }
  await resumePendingMedia(input);
  if (
    walkthrough &&
    walkthrough.evidenceRevision !== walkthrough.processedEvidenceRevision
  ) {
    await resumeStaleScopeRun({
      ...input,
      evidenceRevision: walkthrough.evidenceRevision,
    });
    // Deletion alone does not submit a new revision or accept stale proposed rooms.
    return "exists";
  }
  const pending = await db.aiRun.count({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: "PENDING",
    },
  });
  const proposed = await db.roomProposal.count({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: "PROPOSED",
    },
  });
  const assets = await loadMediaSnapshots(input.organizationId, input.walkthroughId);
  const existing = await db.aiRun.count({
    where: { organizationId: input.organizationId, walkthroughId: input.walkthroughId },
  });
  const decision = decideAutoPrepare({
    walkthrough,
    triggerConfigured: true,
    pendingRunCount: pending,
    proposedRoomCount: proposed,
    mediaFailed: visitMediaFailed(assets),
    audioReady: visitAudioReady(assets),
    existingRunCount: existing,
  });
  if (decision.status === "exists" && decision.reason === "pending_run") {
    await resumeStaleScopeRun({
      ...input,
      evidenceRevision: walkthrough?.evidenceRevision ?? 0,
    });
    logPipeline("scope.autoPrepare", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: "exists",
      reason: decision.reason,
    });
    return "exists";
  }
  if (decision.status === "accept_leftover_rooms") {
    try {
      const { acceptProposedRooms } = await import("./rooms");
      await acceptProposedRooms(input);
      const queued = await queueScopeRun({ ...input, requestedStart: "dimensions" });
      const result = queued.state === "queued" ? "queued" : "exists";
      logPipeline("scope.autoPrepare", {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        status: result,
        reason: decision.reason,
        proposedCount: proposed,
        generation: queued.generation,
      });
      return result;
    } catch (error) {
      if (error instanceof TRPCError) {
        logPipeline(
          "scope.autoPrepare",
          {
            organizationId: input.organizationId,
            walkthroughId: input.walkthroughId,
            status: "failed",
            reason: "accept_rooms_failed",
            errorName: errorName(error),
          },
          "warn",
        );
        return "failed";
      }
      throw error;
    }
  }
  if (decision.status === "waiting" || decision.status === "exists") {
    logPipeline("scope.autoPrepare", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: decision.status,
      reason: decision.reason,
      assetCount: assets.length,
      runCount: existing,
    });
    return decision.status;
  }
  try {
    const queued = await queueScopeRun({ ...input, requestedStart: null });
    const result = queued.state === "queued" ? "queued" : "exists";
    logPipeline("scope.autoPrepare", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: result,
      reason: "audio_ready",
      generation: queued.generation,
      assetCount: assets.length,
    });
    return result;
  } catch (error) {
    if (error instanceof TRPCError) {
      // The run row is marked failed. The status line shows it and the person can retry.
      logPipeline(
        "scope.autoPrepare",
        {
          organizationId: input.organizationId,
          walkthroughId: input.walkthroughId,
          status: "failed",
          reason: "queue_failed",
          errorName: errorName(error),
        },
        "warn",
      );
      return "failed";
    }
    throw error;
  }
}

/** The phone calls this once it has nothing left to upload for a visit. */
export async function markUploadsComplete(
  actor: Actor,
  walkthroughId: string,
): Promise<{ pipeline: AutoPrepareResult }> {
  assertCapture(actor);
  const walkthrough = await walkthroughOrNotFound(actor, walkthroughId);
  if (walkthrough.status !== "REVIEW") {
    badRequest("Finish the walkthrough before uploads can be complete.");
  }
  if (!walkthrough.uploadsCompletedAt) {
    await getDb().walkthrough.update({
      where: { id: walkthrough.id },
      data: { uploadsCompletedAt: new Date() },
    });
  }
  logPipeline("uploads.complete", {
    organizationId: actor.organizationId,
    walkthroughId,
    projectId: walkthrough.projectId,
    status: walkthrough.uploadsCompletedAt ? "already_marked" : "marked",
  });
  const pipeline = await autoPrepareScope({
    organizationId: actor.organizationId,
    walkthroughId,
  });
  return { pipeline };
}

/**
 * Keeps the draft estimate in step with approved scope, so nobody presses a build button. Pricing
 * stays deterministic in buildEstimateDraft. A failure here must not undo the approval.
 */
async function refreshDraftEstimate(
  actor: Actor,
  scopeId: string,
  options: { onlyIfEstimateExists: boolean },
): Promise<void> {
  const db = getDb();
  const scope = await db.scope.findFirst({
    where: { id: scopeId, organizationId: actor.organizationId },
    select: { walkthrough: { select: { projectId: true } } },
  });
  if (!scope) {
    return;
  }
  const projectId = scope.walkthrough.projectId;
  if (options.onlyIfEstimateExists) {
    const estimate = await db.estimate.findFirst({
      where: { organizationId: actor.organizationId, projectId },
      select: { id: true },
    });
    if (!estimate) {
      return;
    }
  }
  try {
    await buildEstimateDraft({
      organizationId: actor.organizationId,
      projectId,
      actorUserId: null,
    });
  } catch (error) {
    // Do not log the message. Pricing errors can name company price book items.
    logPipeline(
      "estimate.draft.fail",
      {
        organizationId: actor.organizationId,
        projectId,
        scopeId,
        errorName: errorName(error),
      },
      "warn",
    );
  }
}

async function itemOrNotFound(db: Prisma.TransactionClient, actor: Actor, id: string) {
  const found = await db.scopeItem.findFirst({
    where: { id, organizationId: actor.organizationId },
    include: { scope: { select: { walkthroughId: true } } },
  });
  if (!found) notFound();
  const walkthroughId = found.scope.walkthroughId;
  const walkthrough = await lockEvidenceRevision(db, {
    organizationId: actor.organizationId,
    walkthroughId,
  });
  const item = await db.scopeItem.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!item || !walkthrough) notFound();
  assertFreshSuggestion(walkthrough, item.reviewState === "SUGGESTED");
  return { ...item, walkthroughId };
}

function assertFreshSuggestion(
  walkthrough: { evidenceRevision: number; processedEvidenceRevision: number },
  suggestion: boolean,
) {
  if (
    suggestion &&
    walkthrough.evidenceRevision !== walkthrough.processedEvidenceRevision
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Submit the remaining evidence before reviewing suggestions.",
    });
  }
}

async function lockScopeReview(
  tx: Prisma.TransactionClient,
  actor: Actor,
  walkthroughId: string,
) {
  const walkthrough = await lockEvidenceRevision(tx, {
    organizationId: actor.organizationId,
    walkthroughId,
  });
  if (!walkthrough) notFound();
  return walkthrough;
}

export async function setScopeItemState(
  actor: Actor,
  id: string,
  reviewState: "APPROVED" | "REJECTED",
): Promise<void> {
  assertEdit(actor);
  const item = await getDb().$transaction(async (tx) => {
    const row = await itemOrNotFound(tx, actor, id);
    await tx.scopeItem.update({
      where: { id: row.id },
      data: { reviewState, requiresReview: reviewState !== "APPROVED" },
    });
    return row;
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: reviewState === "APPROVED" ? "scope_item.approve" : "scope_item.reject",
    resourceType: "scope_item",
    resourceId: item.id,
  });
  await refreshDraftEstimate(actor, item.scopeId, {
    onlyIfEstimateExists: reviewState === "REJECTED",
  });
}

export async function editScopeItem(
  actor: Actor,
  input: {
    id: string;
    title: string;
    detail: string;
    quantity: string | null;
    unit: string | null;
  },
): Promise<void> {
  assertEdit(actor);
  const item = await getDb().$transaction(async (tx) => {
    const row = await itemOrNotFound(tx, actor, input.id);
    await tx.scopeItem.update({
      where: { id: row.id },
      data: {
        title: input.title,
        detail: input.detail,
        quantity: input.quantity,
        unit: input.unit,
        quantityOrigin: input.quantity ? "STATED" : "MISSING",
        reviewState: "EDITED",
        requiresReview: !input.quantity,
      },
    });
    return row;
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "scope_item.edit",
    resourceType: "scope_item",
    resourceId: item.id,
  });
  await refreshDraftEstimate(actor, item.scopeId, { onlyIfEstimateExists: false });
}

export async function setObservationState(
  actor: Actor,
  id: string,
  reviewState: "APPROVED" | "REJECTED",
): Promise<void> {
  assertEdit(actor);
  await getDb().$transaction(async (tx) => {
    const row = await tx.extractedObservation.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!row) notFound();
    const walkthrough = await lockScopeReview(tx, actor, row.walkthroughId);
    const latest = await tx.extractedObservation.findFirst({
      where: { id: row.id, organizationId: actor.organizationId },
    });
    if (!latest) notFound();
    assertFreshSuggestion(walkthrough, latest.reviewState === "SUGGESTED");
    await tx.extractedObservation.update({
      where: { id: row.id },
      data: { reviewState, requiresReview: reviewState !== "APPROVED" },
    });
  });
}

export async function answerQuestion(
  actor: Actor,
  questionId: string,
  body: string,
): Promise<void> {
  assertEdit(actor);
  await getDb().$transaction(async (tx) => {
    const question = await reviewQuestion(tx, actor, questionId);
    await tx.followUpAnswer.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        questionId: question.id,
        authorUserId: actor.userId,
        body,
      },
    });
    await tx.followUpQuestion.update({
      where: { id: question.id },
      data: { status: "ANSWERED" },
    });
  });
}

async function reviewQuestion(
  tx: Prisma.TransactionClient,
  actor: Actor,
  questionId: string,
) {
  const found = await tx.followUpQuestion.findFirst({
    where: { id: questionId, organizationId: actor.organizationId },
  });
  if (!found) notFound();
  const walkthrough = await lockScopeReview(tx, actor, found.walkthroughId);
  const question = await tx.followUpQuestion.findFirst({
    where: { id: found.id, organizationId: actor.organizationId },
  });
  if (!question) notFound();
  assertFreshSuggestion(walkthrough, question.status === "OPEN");
  return question;
}

export async function dismissQuestion(actor: Actor, questionId: string): Promise<void> {
  assertEdit(actor);
  await getDb().$transaction(async (tx) => {
    const question = await reviewQuestion(tx, actor, questionId);
    await tx.followUpQuestion.update({
      where: { id: question.id },
      data: { status: "DISMISSED" },
    });
  });
}

export async function setGapState(
  actor: Actor,
  id: string,
  reviewState: "APPROVED" | "REJECTED",
): Promise<void> {
  assertEdit(actor);
  const scopeId = await getDb().$transaction(async (db) => {
    const found = await db.gapSuggestion.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!found) notFound();
    const walkthrough = await lockScopeReview(db, actor, found.walkthroughId);
    const gap = await db.gapSuggestion.findFirst({
      where: { id, organizationId: actor.organizationId },
    });
    if (!gap) {
      notFound();
    }
    assertFreshSuggestion(walkthrough, gap.reviewState === "SUGGESTED");
    if (reviewState === "REJECTED") {
      await db.gapSuggestion.update({ where: { id: gap.id }, data: { reviewState } });
      return;
    }
    if (gap.promotedScopeItemId) {
      await db.gapSuggestion.update({
        where: { id: gap.id },
        data: { reviewState: "APPROVED" },
      });
      return;
    }
    const section = await db.scopeSection.findFirst({
      where: {
        organizationId: actor.organizationId,
        scopeId: gap.scopeId,
        areaId: gap.areaId,
      },
    });
    const sectionId =
      section?.id ??
      (
        await db.scopeSection.create({
          data: {
            id: createId(),
            organizationId: actor.organizationId,
            scopeId: gap.scopeId,
            areaId: gap.areaId,
            name: "Suggested gaps",
          },
        })
      ).id;
    const itemId = createId();
    await db.scopeItem.create({
      data: {
        id: itemId,
        organizationId: actor.organizationId,
        scopeId: gap.scopeId,
        sectionId,
        title: gap.title,
        detail: gap.detail,
        modelTitle: gap.title,
        modelDetail: gap.detail,
        reviewState: "APPROVED",
        requiresReview: true,
        quantityOrigin: "MISSING",
        generation: gap.generation,
      },
    });
    await db.gapSuggestion.update({
      where: { id: gap.id },
      data: { reviewState: "APPROVED", promotedScopeItemId: itemId },
    });
    return gap.scopeId;
  });
  if (scopeId)
    await refreshDraftEstimate(actor, scopeId, { onlyIfEstimateExists: false });
}

export async function correctTranscript(
  actor: Actor,
  segmentId: string,
  text: string,
): Promise<void> {
  assertEdit(actor);
  await getDb().$transaction(async (db) => {
    const segment = await db.transcriptSegment.findFirst({
      where: {
        id: segmentId,
        organizationId: actor.organizationId,
        transcript: { mediaAsset: { deletedAt: null } },
      },
      include: { transcript: { select: { walkthroughId: true, mediaAssetId: true } } },
    });
    if (!segment) {
      notFound();
    }
    await lockScopeReview(db, actor, segment.transcript.walkthroughId);
    if (
      !(await db.mediaAsset.count({
        where: {
          id: segment.transcript.mediaAssetId,
          organizationId: actor.organizationId,
          deletedAt: null,
        },
      }))
    )
      notFound();
    const peers = await db.transcriptSegment.findMany({
      where: { organizationId: actor.organizationId, transcriptId: segment.transcriptId },
    });
    const next = reviseTranscript({
      segments: peers.map((row) => ({
        id: row.id,
        revision: row.revision,
        sequence: row.sequence,
        startMs: row.startMs,
        endMs: row.endMs,
        text: row.text,
        speakerLabel: row.speakerLabel,
      })),
      segmentId,
      text,
    });
    await db.transcriptSegment.createMany({
      data: next.map((row) => ({
        id: createId(),
        organizationId: actor.organizationId,
        transcriptId: segment.transcriptId,
        revision: row.revision,
        sequence: row.sequence,
        startMs: row.startMs,
        endMs: row.endMs,
        text: row.text,
        speakerLabel: row.speakerLabel,
      })),
    });
  });
}

export async function deriveScopeArea(
  actor: Actor,
  scopeItemId: string,
  lengthMeasurementId: string,
  widthMeasurementId: string,
) {
  assertEdit(actor);
  return getDb().$transaction(async (db) => {
    const item = await itemOrNotFound(db, actor, scopeItemId);
    const length = await db.measurement.findFirst({
      where: {
        id: lengthMeasurementId,
        organizationId: actor.organizationId,
        walkthroughId: item.walkthroughId,
      },
    });
    const width = await db.measurement.findFirst({
      where: {
        id: widthMeasurementId,
        organizationId: actor.organizationId,
        walkthroughId: item.walkthroughId,
      },
    });
    if (!length || !width || length.id === width.id) {
      badRequest("Choose two measurements from this walkthrough.");
    }
    const area = deriveArea(length.quantity.toString(), width.quantity.toString());
    await db.scopeItem.update({
      where: { id: item.id },
      data: {
        quantity: area,
        unit: length.unit === width.unit ? length.unit : item.unit,
        quantityOrigin: "DERIVED",
        reviewState: item.reviewState === "SUGGESTED" ? "EDITED" : item.reviewState,
        requiresReview: length.unit !== width.unit,
      },
    });
    await db.evidenceLink.createMany({
      data: [length.id, width.id].map((measurementId) => ({
        id: createId(),
        organizationId: actor.organizationId,
        walkthroughId: item.walkthroughId,
        kind: "MEASUREMENT" as const,
        measurementId,
        ownerScopeItemId: item.id,
      })),
    });
  });
}
