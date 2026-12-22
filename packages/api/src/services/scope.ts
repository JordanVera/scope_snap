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
import { getDb } from "@scopesnap/db";
import { deriveArea } from "@scopesnap/estimating";
import { scopeReviewSchema, type ScopeReview } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { buildEstimateDraft } from "./estimate";
import { resumePendingMedia, retryFailedVisitMedia } from "./media";
import { visitAudioReady, visitMediaFailed, type MediaJobSnapshot } from "./media-ready";
import { decideAutoPrepare } from "./auto-prepare";
import { derivePipeline } from "./pipeline";
import { errorName, logPipeline } from "./pipeline-log";
import type { Actor } from "./records";
import { badRequest, isUniqueViolation, notFound, writeAudit } from "./records";

const stageToEnum = {
  transcribe: "TRANSCRIBE",
  rooms: "ROOMS",
  observe: "OBSERVE",
  scope: "SCOPE",
  clarify: "CLARIFY",
  gaps: "GAPS",
  checks: "CHECKS",
} as const;

const enumToStage: Record<(typeof stageToEnum)[AiStageName], AiStageName> = {
  TRANSCRIBE: "transcribe",
  ROOMS: "rooms",
  OBSERVE: "observe",
  SCOPE: "scope",
  CLARIFY: "clarify",
  GAPS: "gaps",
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
  const walkthrough = await walkthroughOrNotFound(actor, walkthroughId);
  await autoPrepareScope({ organizationId: actor.organizationId, walkthroughId });
  const db = getDb();
  const [runs, scope, transcripts] = await Promise.all([
    db.aiRun.findMany({
      where: { organizationId: actor.organizationId, walkthroughId },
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
      where: { organizationId: actor.organizationId, walkthroughId },
      include: { segments: true },
    }),
  ]);
  const latest = runs[0] ?? null;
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
      where: { organizationId: actor.organizationId, walkthroughId, status: "PROPOSED" },
    }),
    db.roomProposal.count({
      where: { organizationId: actor.organizationId, walkthroughId, status: "CONFIRMED" },
    }),
    db.mediaAsset.findMany({
      where: { organizationId: actor.organizationId, walkthroughId, parentAssetId: null },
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
            latest.status === "SUCCEEDED"
              ? "succeeded"
              : latest.status === "FAILED"
                ? "failed"
                : "pending",
        }
      : null,
    roomsState,
  });
  if (pipeline.phase === "ready_for_review") {
    try {
      await buildEstimateDraft({
        organizationId: actor.organizationId,
        projectId: walkthrough.projectId,
        actorUserId: null,
      });
    } catch (error) {
      logPipeline(
        "estimate.draft.fail",
        {
          organizationId: actor.organizationId,
          walkthroughId,
          projectId: walkthrough.projectId,
          errorName: errorName(error),
        },
        "warn",
      );
    }
  }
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
    mock: scope?.mock ?? latest?.mock ?? false,
    processingConfigured: Boolean(process.env.TRIGGER_SECRET_KEY),
    gatewayConfigured: Boolean(process.env.AI_GATEWAY_API_KEY),
    canEdit: roleHasPermission(actor.role, "estimate:edit"),
    run: latest
      ? {
          generation: latest.generation,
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
    observations: (scope?.observations ?? []).map((observation) => ({
      id: observation.id,
      kind: observation.kind,
      reviewState: observation.reviewState,
      requiresReview: observation.requiresReview,
      body: observation.body,
      modelBody: observation.modelBody,
    })),
    sections: (scope?.sections ?? []).map((section) => ({
      id: section.id,
      name: section.name,
      items: section.items.map((item) => ({
        id: item.id,
        title: item.title,
        detail: item.detail,
        modelTitle: item.modelTitle,
        reviewState: item.reviewState,
        requiresReview: item.requiresReview,
        quantity: item.quantity?.toString() ?? null,
        unit: item.unit,
        quantityOrigin: item.quantityOrigin,
        cites: item.evidenceLinks.flatMap((link) => {
          const id =
            link.transcriptSegmentId ??
            link.evidenceReferenceId ??
            link.measurementId ??
            link.userObservationId ??
            link.extractedObservationId;
          return id ? [{ kind: link.kind, id }] : [];
        }),
      })),
    })),
    questions: (scope?.questions ?? []).map((question) => ({
      id: question.id,
      body: question.body,
      reason: question.reason,
      critical: question.critical,
      status: question.status,
      answer: question.answers[0]?.body ?? null,
    })),
    gaps: (scope?.gaps ?? []).map((gap) => ({
      id: gap.id,
      title: gap.title,
      detail: gap.detail,
      reviewState: gap.reviewState,
    })),
    checks: (scope?.checks ?? []).map((check) => ({
      code: check.code,
      message: check.message,
    })),
  });
}

export type ScopeQueueState = "not_configured" | "running" | "ready" | "queued";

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
}): Promise<{ state: ScopeQueueState; generation: number | null }> {
  const { organizationId, walkthroughId, requestedStart } = input;
  const db = getDb();
  const runs = await db.aiRun.findMany({
    where: { organizationId, walkthroughId },
    orderBy: { generation: "desc" },
    include: { stages: true },
  });
  const latest = runs[0] ?? null;
  const failedStage = latest
    ? (aiStages.find((stage) =>
        latest.stages.some(
          (row) => enumToStage[row.stage] === stage && row.status === "FAILED",
        ),
      ) ?? null)
    : null;
  const plan = planAiRun({
    hasPending: runs.some((run) => run.status === "PENDING"),
    latestGeneration: latest?.generation ?? 0,
    requestedStart,
    // A run that failed while queueing has no failed stage. Start it again from where it began.
    failedStage:
      failedStage ??
      (latest?.status === "FAILED" ? enumToStage[latest.startStage] : null),
  });
  if (plan.kind === "busy") {
    logPipeline("scope.queue", {
      organizationId,
      walkthroughId,
      generation: latest?.generation ?? null,
      status: "running",
      reason: "pending_run",
    });
    return { state: "running", generation: latest?.generation ?? null };
  }
  if (plan.kind === "complete") {
    logPipeline("scope.queue", {
      organizationId,
      walkthroughId,
      generation: latest?.generation ?? null,
      status: "ready",
      reason: "already_complete",
    });
    return { state: "ready", generation: latest?.generation ?? null };
  }
  if (!process.env.TRIGGER_SECRET_KEY) {
    logPipeline(
      "scope.queue",
      {
        organizationId,
        walkthroughId,
        status: "not_configured",
        reason: "missing_trigger_secret",
      },
      "warn",
    );
    return { state: "not_configured", generation: null };
  }
  const existingSame = runs.find((run) => run.generation === plan.generation);
  const runId = existingSame?.id ?? createId();
  try {
    if (existingSame) {
      await db.aiRun.update({
        where: { id: existingSame.id },
        data: {
          status: "PENDING",
          startStage: stageToEnum[plan.start],
          finishedAt: null,
        },
      });
    } else {
      await db.aiRun.create({
        data: {
          id: runId,
          organizationId,
          walkthroughId,
          generation: plan.generation,
          status: "PENDING",
          startStage: stageToEnum[plan.start],
        },
      });
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { state: "running", generation: plan.generation };
    }
    throw error;
  }
  try {
    const { tasks } = await import("@trigger.dev/sdk");
    await tasks.trigger(aiScopeTaskId, {
      organizationId,
      walkthroughId,
      generation: plan.generation,
      startStage: plan.start,
    });
  } catch (error) {
    await db.aiRun.update({
      where: { id: runId },
      data: { status: "FAILED", finishedAt: new Date() },
    });
    logPipeline(
      "scope.queue",
      {
        organizationId,
        walkthroughId,
        runId,
        generation: plan.generation,
        startStage: plan.start,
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
    generation: plan.generation,
    startStage: plan.start,
    status: "queued",
  });
  return { state: "queued", generation: plan.generation };
}

export type AutoPrepareResult =
  "queued" | "waiting" | "exists" | "not_configured" | "failed";

const scopeResumeAfterMs = 90_000;

async function resumeStaleScopeRun(input: {
  organizationId: string;
  walkthroughId: string;
}): Promise<void> {
  const db = getDb();
  const run = await db.aiRun.findFirst({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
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
  try {
    const { tasks } = await import("@trigger.dev/sdk");
    await tasks.trigger(aiScopeTaskId, {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      generation: run.generation,
      startStage: enumToStage[run.startStage],
    });
    await db.aiRun.update({
      where: { id: run.id },
      data: { status: "PENDING" },
    });
  } catch {
    // The next review poll tries again.
  }
}

async function loadMediaSnapshots(
  organizationId: string,
  walkthroughId: string,
): Promise<MediaJobSnapshot[]> {
  return getDb().mediaAsset.findMany({
    where: { organizationId, walkthroughId, parentAssetId: null },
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
    select: { status: true, uploadsCompletedAt: true },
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
    await resumeStaleScopeRun(input);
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
      const queued = await queueScopeRun({ ...input, requestedStart: "observe" });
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

async function itemOrNotFound(actor: Actor, id: string) {
  const item = await getDb().scopeItem.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!item) {
    notFound();
  }
  return item;
}

export async function setScopeItemState(
  actor: Actor,
  id: string,
  reviewState: "APPROVED" | "REJECTED",
): Promise<void> {
  assertEdit(actor);
  const item = await itemOrNotFound(actor, id);
  await getDb().scopeItem.update({
    where: { id: item.id },
    data: { reviewState, requiresReview: reviewState !== "APPROVED" },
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
  const item = await itemOrNotFound(actor, input.id);
  await getDb().scopeItem.update({
    where: { id: item.id },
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
  const row = await getDb().extractedObservation.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!row) {
    notFound();
  }
  await getDb().extractedObservation.update({
    where: { id: row.id },
    data: { reviewState, requiresReview: reviewState !== "APPROVED" },
  });
}

export async function answerQuestion(
  actor: Actor,
  questionId: string,
  body: string,
): Promise<void> {
  assertEdit(actor);
  const question = await getDb().followUpQuestion.findFirst({
    where: { id: questionId, organizationId: actor.organizationId },
  });
  if (!question) {
    notFound();
  }
  await getDb().$transaction([
    getDb().followUpAnswer.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        questionId: question.id,
        authorUserId: actor.userId,
        body,
      },
    }),
    getDb().followUpQuestion.update({
      where: { id: question.id },
      data: { status: "ANSWERED" },
    }),
  ]);
}

export async function dismissQuestion(actor: Actor, questionId: string): Promise<void> {
  assertEdit(actor);
  const question = await getDb().followUpQuestion.findFirst({
    where: { id: questionId, organizationId: actor.organizationId },
  });
  if (!question) {
    notFound();
  }
  await getDb().followUpQuestion.update({
    where: { id: question.id },
    data: { status: "DISMISSED" },
  });
}

export async function setGapState(
  actor: Actor,
  id: string,
  reviewState: "APPROVED" | "REJECTED",
): Promise<void> {
  assertEdit(actor);
  const db = getDb();
  const gap = await db.gapSuggestion.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!gap) {
    notFound();
  }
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
  await refreshDraftEstimate(actor, gap.scopeId, { onlyIfEstimateExists: false });
}

export async function correctTranscript(
  actor: Actor,
  segmentId: string,
  text: string,
): Promise<void> {
  assertEdit(actor);
  const db = getDb();
  const segment = await db.transcriptSegment.findFirst({
    where: { id: segmentId, organizationId: actor.organizationId },
  });
  if (!segment) {
    notFound();
  }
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
}

export async function deriveScopeArea(
  actor: Actor,
  scopeItemId: string,
  lengthMeasurementId: string,
  widthMeasurementId: string,
) {
  assertEdit(actor);
  const db = getDb();
  const item = await db.scopeItem.findFirst({
    where: { id: scopeItemId, organizationId: actor.organizationId },
    include: { scope: true },
  });
  if (!item) {
    notFound();
  }
  const length = await db.measurement.findFirst({
    where: {
      id: lengthMeasurementId,
      organizationId: actor.organizationId,
      walkthroughId: item.scope.walkthroughId,
    },
  });
  const width = await db.measurement.findFirst({
    where: {
      id: widthMeasurementId,
      organizationId: actor.organizationId,
      walkthroughId: item.scope.walkthroughId,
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
      walkthroughId: item.scope.walkthroughId,
      kind: "MEASUREMENT" as const,
      measurementId,
      ownerScopeItemId: item.id,
    })),
  });
}
