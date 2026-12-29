import "./load-env";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  byokForModel,
  classifyQuantity,
  coverageNote,
  createGatewayStructured,
  createGatewayTranscription,
  decryptSecret,
  dimensionsPrompt,
  draftFromMock,
  estimateTokenCost,
  gapPrompt,
  groundRoomDimensions,
  imageCap,
  inputHash,
  knownArea,
  mockDimensions,
  mockRates,
  mockRooms,
  mockTranscript,
  normalizeRooms,
  observePrompt,
  parseRatesOutput,
  ratesPrompt,
  packetIds,
  parseRanges,
  phraseList,
  promptVersion,
  questionPrompt,
  resolveModels,
  reviewChecks,
  roomsPrompt,
  scopePrompt,
  shouldSkipStage,
  stagesFrom,
  assignSegmentAreas,
  walkthroughScopeKey,
  type AiStageName,
  type Cites,
  type EvidencePacket,
} from "@scopesnap/ai";
import {
  dimensionOutputSchema,
  gapOutputSchema,
  groundCites,
  observationOutputSchema,
  questionOutputSchema,
  ratesOutputSchema,
  roomOutputSchema,
  scopeOutputSchema,
} from "@scopesnap/ai";
import {
  acceptProposedRooms,
  applyRoomQuantities,
  buildEstimateDraft,
  companyMatchLists,
  matchCompanyItem,
  resolveRateLocation,
  deletedEvidenceCite,
  errorName,
  lockEvidenceRevision,
  logPipeline,
  visitAudioFailed,
  visitAudioReady,
  visitPhotosFailed,
  visitPhotosReady,
  visitVisualFailed,
  visitVisualReady,
} from "@scopesnap/api";
import { createId } from "@scopesnap/domain";
import { getDb, Prisma } from "@scopesnap/db";
import { convertRoomSize, preferredLengthUnit } from "@scopesnap/estimating";
import { getStorageClient } from "@scopesnap/storage";

const stageEnum = {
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

type ScopeRevision = {
  organizationId: string;
  walkthroughId: string;
  evidenceRevision: number;
};
type ScopeGeneration = ScopeRevision & { generation: number };

class SupersededScopeRun extends Error {}

async function assertCurrentRevision(input: ScopeRevision): Promise<void> {
  const found = await getDb().walkthrough.count({
    where: {
      id: input.walkthroughId,
      organizationId: input.organizationId,
      evidenceRevision: input.evidenceRevision,
    },
  });
  if (!found) throw new SupersededScopeRun();
}

async function withCurrentRevision<T>(
  input: ScopeRevision,
  persist: (
    tx: Prisma.TransactionClient,
    walkthrough: NonNullable<Awaited<ReturnType<typeof lockEvidenceRevision>>>,
  ) => Promise<T>,
): Promise<T> {
  return getDb().$transaction(
    async (tx) => {
      const walkthrough = await lockEvidenceRevision(tx, input);
      if (!walkthrough || walkthrough.evidenceRevision !== input.evidenceRevision) {
        throw new SupersededScopeRun();
      }
      return persist(tx, walkthrough);
    },
    { timeout: 30_000 },
  );
}

function ffmpegBinary(): string {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

function runCommand(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", () => {
      // Tool output can include file paths and must not be logged.
    });
    child.on("error", () => {
      reject(new Error(`${command} could not be started.`));
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} exited ${code ?? "unknown"}.`));
      }
    });
  });
}

async function stageRow(input: {
  organizationId: string;
  walkthroughId: string;
  runId: string;
  scopeKey: string;
  stage: AiStageName;
  generation: number;
  nextHash: string;
}): Promise<{ skip: boolean; id: string }> {
  const db = getDb();
  const existing = await db.aiStageRun.findFirst({
    where: {
      walkthroughId: input.walkthroughId,
      scopeKey: input.scopeKey,
      stage: stageEnum[input.stage],
      generation: input.generation,
    },
  });
  if (
    existing &&
    shouldSkipStage({
      status:
        existing.status === "SUCCEEDED"
          ? "succeeded"
          : existing.status === "FAILED"
            ? "failed"
            : "pending",
      inputHash: existing.inputHash,
      nextHash: input.nextHash,
    })
  ) {
    logPipeline("scope.stage.skip", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      runId: input.runId,
      generation: input.generation,
      stage: input.stage,
      status: "succeeded",
      reason: "same_input_hash",
    });
    return { skip: true, id: existing.id };
  }
  if (existing) {
    await db.aiStageRun.update({
      where: { id: existing.id },
      data: { status: "PENDING", inputHash: input.nextHash, lastError: null },
    });
    return { skip: false, id: existing.id };
  }
  const id = createId();
  await db.aiStageRun.create({
    data: {
      id,
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      runId: input.runId,
      scopeKey: input.scopeKey,
      stage: stageEnum[input.stage],
      generation: input.generation,
      status: "PENDING",
      inputHash: input.nextHash,
      promptVersion,
    },
  });
  return { skip: false, id };
}

async function finishStage(
  input: {
    id: string;
    modelId: string | null;
    inputTokens: number;
    outputTokens: number;
    coverage?: string | null;
  },
  db = getDb() as Pick<Prisma.TransactionClient, "aiStageRun">,
): Promise<void> {
  const cost = input.modelId
    ? estimateTokenCost(input.modelId, input.inputTokens, input.outputTokens)
    : "0";
  await db.aiStageRun.update({
    where: { id: input.id },
    data: {
      status: "SUCCEEDED",
      modelId: input.modelId,
      promptVersion,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      estimatedCost: new Prisma.Decimal(cost),
      coverageNote: input.coverage ?? null,
      lastError: null,
    },
  });
}

async function failStage(id: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : "The stage failed.";
  await getDb().aiStageRun.update({
    where: { id },
    data: { status: "FAILED", lastError: message.slice(0, 500) },
  });
}

function latestRevision<T extends { revision: number; sequence: number }>(
  segments: T[],
): T[] {
  const max = segments.reduce(
    (highest, segment) => Math.max(highest, segment.revision),
    0,
  );
  return segments
    .filter((segment) => segment.revision === max)
    .sort((left, right) => left.sequence - right.sequence);
}

export async function processScope(job: {
  organizationId: string;
  walkthroughId: string;
  generation: number;
  startStage: AiStageName;
}): Promise<void> {
  const db = getDb();
  const run = await db.aiRun.findFirst({
    where: {
      organizationId: job.organizationId,
      walkthroughId: job.walkthroughId,
      generation: job.generation,
    },
  });
  if (!run || run.status === "SUCCEEDED") {
    logPipeline("scope.run.skip", {
      organizationId: job.organizationId,
      walkthroughId: job.walkthroughId,
      generation: job.generation,
      startStage: job.startStage,
      reason: !run ? "missing_run" : "already_succeeded",
    });
    return;
  }
  const payload = {
    ...job,
    evidenceRevision: run.evidenceRevision,
    startStage:
      (Object.keys(stageEnum) as AiStageName[]).find(
        (stage) => stageEnum[stage] === run.startStage,
      ) ?? job.startStage,
  };
  try {
    await withCurrentRevision(payload, async (tx) => {
      await tx.aiRun.update({ where: { id: run.id }, data: { status: "PENDING" } });
    });
  } catch (error) {
    if (!(error instanceof SupersededScopeRun)) throw error;
    await retirePendingRun(run.id);
    return;
  }
  logPipeline("scope.run.start", {
    organizationId: payload.organizationId,
    walkthroughId: payload.walkthroughId,
    runId: run.id,
    generation: payload.generation,
    startStage: payload.startStage,
  });

  const settings = await db.organizationAiSettings.findFirst({
    where: { organizationId: payload.organizationId },
  });
  const preset =
    settings?.preset === "BALANCED"
      ? "balanced"
      : settings?.preset === "FAST"
        ? "fast"
        : "accuracy";
  let models;
  try {
    models = resolveModels({
      preset,
      transcriptionModelId: settings?.transcriptionModelId,
      scopeModelId: settings?.scopeModelId,
      allowNonZdr: settings?.allowNonZdr ?? false,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The model choice was rejected.";
    await db.aiRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date() },
    });
    logPipeline(
      "scope.run.fail",
      {
        organizationId: payload.organizationId,
        walkthroughId: payload.walkthroughId,
        runId: run.id,
        generation: payload.generation,
        errorName: errorName(error),
        reason: "model_choice_rejected",
      },
      "warn",
    );
    throw new Error(message);
  }

  const mock = !process.env.AI_GATEWAY_API_KEY;
  logPipeline("scope.run.models", {
    organizationId: payload.organizationId,
    walkthroughId: payload.walkthroughId,
    runId: run.id,
    generation: payload.generation,
    mock,
    transcriptionModelId: models.transcriptionModelId,
    generatorModelId: models.generatorModelId,
    promptVersion,
  });
  const keys = decryptKeys(settings);
  const phrases = phraseList(settings?.extraPhrases ?? "");
  const stages = new Set(stagesFrom(payload.startStage));

  try {
    if (stages.has("transcribe")) {
      await waitForVisitMedia(payload, "audio");
      await transcribeAssets({
        ...payload,
        runId: run.id,
        generation: payload.generation,
        modelId: models.transcriptionModelId,
        needsWav: models.transcriptionNeedsWav,
        mock,
        phrases,
        keys,
      });
    }

    let packet = await loadPacket(payload);
    const provider = mock ? null : createGatewayStructured();
    const byok = byokForModel(models.generatorModelId, keys);

    if (stages.has("rooms")) {
      await waitForVisitMedia(payload, "visual");
      packet = await loadPacket(payload, { detectingRooms: true });
      await runRooms({
        payload,
        runId: run.id,
        packet,
        mock,
        provider,
        models,
        byok,
      });
      packet = await loadPacket(payload);
    }

    if (stages.has("dimensions")) {
      await waitForVisitMedia(payload, "visual");
      packet = await loadPacket(payload);
      const dimensionImages = mock
        ? []
        : await loadImages(payload.organizationId, payload.walkthroughId);
      await runDimensions({
        payload,
        runId: run.id,
        packet,
        images: dimensionImages.slice(0, imageCap),
        mock,
        provider,
        models,
        byok,
      });
      packet = await loadPacket(payload);
    }

    if (
      stages.has("observe") ||
      stages.has("scope") ||
      stages.has("clarify") ||
      stages.has("gaps")
    ) {
      await waitForVisitMedia(payload, "photos");
      packet = await loadPacket(payload);
    }

    const images = mock
      ? []
      : await loadImages(payload.organizationId, payload.walkthroughId);
    await assertCurrentRevision(payload);
    const note = coverageNote(Math.min(images.length, imageCap), packet.frameCount);
    const drafting = [
      stages.has("observe")
        ? runObserve({
            payload,
            runId: run.id,
            packet,
            images: images.slice(0, imageCap),
            note,
            mock,
            provider,
            models,
            byok,
          })
        : null,
      stages.has("scope")
        ? runScopeStage({ payload, runId: run.id, packet, mock, provider, models, byok })
        : null,
      stages.has("clarify")
        ? runQuestions({ payload, runId: run.id, packet, mock, provider, models, byok })
        : null,
      stages.has("gaps")
        ? runGaps({ payload, runId: run.id, packet, mock, provider, models, byok })
        : null,
    ].filter((task): task is Promise<void> => task !== null);
    if (drafting.length > 0) {
      const results = await Promise.allSettled(drafting);
      const failed = results.find((result) => result.status === "rejected");
      if (failed && failed.status === "rejected") {
        throw failed.reason;
      }
    }
    if (stages.has("scope") || stages.has("dimensions") || stages.has("rates")) {
      await applyRoomQuantities({
        organizationId: payload.organizationId,
        walkthroughId: payload.walkthroughId,
      });
    }
    if (stages.has("rates")) {
      await runRates({
        payload,
        runId: run.id,
        packet,
        mock,
        provider,
        models,
        byok,
      });
    }
    if (stages.has("checks")) {
      await runChecks({ payload, runId: run.id, packet });
    }

    await withCurrentRevision(payload, async (tx, walkthrough) => {
      await tx.walkthrough.update({
        where: { id: payload.walkthroughId },
        data: { processedEvidenceRevision: run.evidenceRevision },
      });
      await buildEstimateDraft(
        {
          organizationId: payload.organizationId,
          projectId: walkthrough.projectId,
          actorUserId: null,
          preserveReviewedLines:
            walkthrough.processedEvidenceRevision !== run.evidenceRevision,
        },
        tx,
      );
      await tx.scope.updateMany({
        where: {
          organizationId: payload.organizationId,
          walkthroughId: payload.walkthroughId,
        },
        data: { mock },
      });
      await tx.aiRun.update({
        where: { id: run.id },
        data: { status: "SUCCEEDED", mock, finishedAt: new Date() },
      });
    });
    logPipeline("scope.run.succeed", {
      organizationId: payload.organizationId,
      walkthroughId: payload.walkthroughId,
      runId: run.id,
      generation: payload.generation,
      mock,
    });
  } catch (error) {
    await retirePendingRun(run.id);
    if (error instanceof SupersededScopeRun) return;
    logPipeline(
      "scope.run.fail",
      {
        organizationId: payload.organizationId,
        walkthroughId: payload.walkthroughId,
        runId: run.id,
        generation: payload.generation,
        mock,
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function retirePendingRun(runId: string): Promise<void> {
  await getDb().aiRun.updateMany({
    where: { id: runId, status: "PENDING" },
    data: { status: "FAILED", finishedAt: new Date() },
  });
}

function decryptKeys(
  settings: {
    openaiCiphertext: string | null;
    openaiNonce: string | null;
    anthropicCiphertext: string | null;
    anthropicNonce: string | null;
    googleCiphertext: string | null;
    googleNonce: string | null;
    azureCiphertext: string | null;
    azureNonce: string | null;
  } | null,
): Partial<Record<"openai" | "anthropic" | "google" | "azure", string>> {
  const key = process.env.AI_SECRETS_KEY;
  if (!settings || !key) {
    return {};
  }
  const slots = {
    openai: [settings.openaiCiphertext, settings.openaiNonce],
    anthropic: [settings.anthropicCiphertext, settings.anthropicNonce],
    google: [settings.googleCiphertext, settings.googleNonce],
    azure: [settings.azureCiphertext, settings.azureNonce],
  } as const;
  const result: Partial<Record<"openai" | "anthropic" | "google" | "azure", string>> = {};
  for (const [name, pair] of Object.entries(slots) as [
    "openai" | "anthropic" | "google" | "azure",
    readonly [string | null, string | null],
  ][]) {
    const [ciphertext, nonce] = pair;
    if (ciphertext && nonce) {
      result[name] = decryptSecret(ciphertext, nonce, key);
    }
  }
  return result;
}

async function transcribeAssets(
  input: ScopeGeneration & {
    runId: string;
    modelId: string;
    needsWav: boolean;
    mock: boolean;
    phrases: string[];
    keys: Partial<Record<"openai" | "anthropic" | "google" | "azure", string>>;
  },
): Promise<void> {
  const db = getDb();
  const assets = (
    await db.mediaAsset.findMany({
      where: {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        deletedAt: null,
        kind: { in: ["AUDIO", "VOICE"] },
      },
    })
  ).filter((asset) => asset.contentType !== "audio/wav");
  if (assets.length === 0) {
    const hash = inputHash({ empty: true });
    const stage = await stageRow({
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      runId: input.runId,
      scopeKey: walkthroughScopeKey,
      stage: "transcribe",
      generation: input.generation,
      nextHash: hash,
    });
    if (!stage.skip) {
      await finishStage({
        id: stage.id,
        modelId: input.mock ? "mock" : null,
        inputTokens: 0,
        outputTokens: 0,
        coverage: "No audio to transcribe.",
      });
    }
    logPipeline("scope.transcribe", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      runId: input.runId,
      generation: input.generation,
      status: "succeeded",
      reason: "no_audio",
      assetCount: 0,
      mock: input.mock,
    });
    return;
  }
  logPipeline("scope.transcribe", {
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    runId: input.runId,
    generation: input.generation,
    status: "start",
    assetCount: assets.length,
    mock: input.mock,
    modelId: input.modelId,
  });

  const results = await Promise.allSettled(
    assets.map(async (asset) => {
      const hash = inputHash({
        assetId: asset.id,
        checksum: asset.checksumSha256,
        byteSize: asset.byteSize,
      });
      const stage = await stageRow({
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        runId: input.runId,
        scopeKey: asset.id,
        stage: "transcribe",
        generation: input.generation,
        nextHash: hash,
      });
      if (stage.skip) {
        return;
      }
      try {
        await assertCurrentRevision(input);
        const existing =
          input.evidenceRevision > 0 &&
          (await db.transcript.findFirst({
            where: { organizationId: input.organizationId, mediaAssetId: asset.id },
            select: { id: true },
          }));
        if (existing) {
          // Unchanged audio keeps its transcript and any human corrections verbatim.
          await finishStage({
            id: stage.id,
            modelId: null,
            inputTokens: 0,
            outputTokens: 0,
          });
          return;
        }
        const draft = input.mock
          ? mockTranscript()
          : await transcribeAsset(
              asset,
              input.needsWav,
              input.modelId,
              input.phrases,
              byokForModel(input.modelId, input.keys),
              input,
            );
        await withCurrentRevision(input, async (tx) => {
          await saveTranscript(
            {
              organizationId: input.organizationId,
              walkthroughId: input.walkthroughId,
              mediaAssetId: asset.id,
              text: draft.text,
              language: draft.language,
              mock: input.mock,
              segments: draft.segments,
            },
            tx,
          );
          await finishStage(
            {
              id: stage.id,
              modelId: draft.modelId,
              inputTokens: 0,
              outputTokens: 0,
            },
            tx,
          );
        });
      } catch (error) {
        await failStage(stage.id, error);
        throw error;
      }
    }),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed && failed.status === "rejected") {
    logPipeline(
      "scope.transcribe",
      {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        runId: input.runId,
        generation: input.generation,
        status: "failed",
        assetCount: assets.length,
        errorName: errorName(failed.reason),
      },
      "warn",
    );
    throw failed.reason;
  }
  logPipeline("scope.transcribe", {
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    runId: input.runId,
    generation: input.generation,
    status: "succeeded",
    assetCount: assets.length,
    mock: input.mock,
  });
}

async function transcribeAsset(
  asset: {
    id: string;
    organizationId: string;
    walkthroughId: string;
    objectKey: string;
    contentType: string;
  },
  needsWav: boolean,
  modelId: string,
  phrases: string[],
  byok: Record<string, { apiKey: string }[]> | undefined,
  revision: ScopeRevision,
) {
  const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-stt-"));
  try {
    const source = path.join(directory, "source");
    await getStorageClient().downloadToFile({ key: asset.objectKey, filePath: source });
    let mediaType = asset.contentType;
    let filePath = source;
    if (needsWav && mediaType !== "audio/wav") {
      filePath = await ensureWav(asset, source, directory);
      mediaType = "audio/wav";
    }
    const audio = new Uint8Array(await readFile(filePath));
    await assertCurrentRevision(revision);
    return createGatewayTranscription().transcribe({
      audio,
      mediaType,
      phrases,
      model: modelId,
      byok,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function ensureWav(
  asset: { id: string; organizationId: string; walkthroughId: string },
  source: string,
  directory: string,
): Promise<string> {
  const db = getDb();
  const existing = await db.mediaAsset.findFirst({
    where: {
      organizationId: asset.organizationId,
      parentAssetId: asset.id,
      contentType: "audio/wav",
      deletedAt: null,
    },
  });
  const output = path.join(directory, "speech.wav");
  if (existing) {
    await getStorageClient().downloadToFile({
      key: existing.objectKey,
      filePath: output,
    });
    return output;
  }
  await runCommand(ffmpegBinary(), [
    "-y",
    "-i",
    source,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    output,
  ]);
  // This temporary transcode has no durable consumer. Keeping it local also prevents an
  // in-flight transcription from recreating a media object after its source was purged.
  return output;
}

async function saveTranscript(
  input: {
    organizationId: string;
    walkthroughId: string;
    mediaAssetId: string;
    text: string;
    language: string | null;
    mock: boolean;
    segments: {
      startMs: number;
      endMs: number;
      text: string;
      speakerLabel: string | null;
    }[];
  },
  db: Prisma.TransactionClient,
): Promise<void> {
  const existing = await db.transcript.findFirst({
    where: { organizationId: input.organizationId, mediaAssetId: input.mediaAssetId },
    include: { segments: true },
  });
  const revision = existing
    ? existing.segments.reduce((max, segment) => Math.max(max, segment.revision), 0) + 1
    : 1;
  const transcriptId = existing?.id ?? createId();
  if (!existing) {
    await db.transcript.create({
      data: {
        id: transcriptId,
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        mediaAssetId: input.mediaAssetId,
        originalText: input.text,
        language: input.language,
        mock: input.mock,
      },
    });
  }
  if (input.segments.length === 0) {
    return;
  }
  await db.transcriptSegment.createMany({
    data: input.segments.map((segment, sequence) => ({
      id: createId(),
      organizationId: input.organizationId,
      transcriptId,
      revision,
      sequence,
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
      speakerLabel: segment.speakerLabel,
    })),
  });
}

async function loadPacket(
  input: ScopeGeneration,
  options?: { detectingRooms?: boolean },
): Promise<EvidencePacket> {
  const { organizationId, walkthroughId } = input;
  const db = getDb();
  const [
    walkthrough,
    areas,
    transcripts,
    notes,
    measurements,
    evidence,
    questions,
    confirmedRooms,
    dimensions,
  ] = await Promise.all([
    db.walkthrough.findFirst({
      where: { id: walkthroughId, organizationId },
      include: { segments: { where: { deletedAt: null } } },
    }),
    db.walkthroughAreaChange.findMany({
      where: { organizationId, walkthroughId },
      orderBy: { createdAt: "asc" },
    }),
    db.transcript.findMany({
      where: { organizationId, walkthroughId, mediaAsset: { deletedAt: null } },
      include: { segments: true, mediaAsset: { select: { segmentId: true } } },
    }),
    db.observation.findMany({ where: { organizationId, walkthroughId } }),
    db.measurement.findMany({ where: { organizationId, walkthroughId } }),
    db.evidenceReference.findMany({
      where: {
        organizationId,
        walkthroughId,
        deletedAt: null,
        kind: { in: ["FRAME", "PHOTO"] },
        AND: [
          { OR: [{ mediaAssetId: null }, { mediaAsset: { deletedAt: null } }] },
          { OR: [{ segmentId: null }, { segment: { deletedAt: null } }] },
        ],
      },
      orderBy: { createdAt: "asc" },
    }),
    db.followUpQuestion.findMany({
      where: {
        organizationId,
        walkthroughId,
        status: "ANSWERED",
        evidenceLinks: { none: deletedEvidenceCite },
      },
      include: { answers: true },
    }),
    db.roomProposal.findMany({
      where: {
        organizationId,
        walkthroughId,
        status: "CONFIRMED",
        areaId: { not: null },
      },
    }),
    db.roomDimension.findMany({
      where: { organizationId, walkthroughId },
    }),
  ]);
  await assertCurrentRevision(input);

  // Each audio file starts at zero. The walkthrough timeline starts when recording began.
  const startedAt = walkthrough?.startedAt.getTime() ?? 0;
  const segmentOffset = new Map(
    (walkthrough?.segments ?? []).map((segment) => [
      segment.id,
      Math.max(0, segment.startedAt.getTime() - startedAt),
    ]),
  );
  const timeline = transcripts.flatMap((transcript) => {
    const offset =
      (transcript.mediaAsset.segmentId
        ? segmentOffset.get(transcript.mediaAsset.segmentId)
        : 0) ?? 0;
    return latestRevision(transcript.segments).map((segment) => ({
      id: segment.id,
      text: segment.text,
      startMs: segment.startMs + offset,
      endMs: segment.endMs + offset,
    }));
  });
  timeline.sort((left, right) => left.startMs - right.startMs);

  const recordedMs = (walkthrough?.segments ?? []).reduce(
    (highest, segment) =>
      Math.max(highest, (segmentOffset.get(segment.id) ?? 0) + (segment.durationMs ?? 0)),
    0,
  );
  const wallClockMs = walkthrough?.endedAt
    ? Math.max(0, walkthrough.endedAt.getTime() - startedAt)
    : 0;
  const spokenMs = timeline.reduce(
    (highest, segment) => Math.max(highest, segment.endMs),
    0,
  );
  const visualMs = evidence.reduce((highest, item) => {
    if (item.segmentId && typeof item.offsetMs === "number") {
      return Math.max(
        highest,
        (segmentOffset.get(item.segmentId) ?? 0) + item.offsetMs + 1000,
      );
    }
    if (item.kind === "PHOTO") {
      return Math.max(highest, Math.max(0, item.createdAt.getTime() - startedAt) + 1000);
    }
    return highest;
  }, 0);

  const regenerating = walkthrough?.processedEvidenceRevision !== input.evidenceRevision;
  const staleMarkers = new Set(
    confirmedRooms.flatMap((room) =>
      options?.detectingRooms || (regenerating && room.generation !== input.generation)
        ? [`${room.areaId}:${startedAt + (parseRanges(room.ranges)[0]?.startMs ?? 0)}`]
        : [],
    ),
  );
  const activeAreas = areas.filter(
    (area) => !staleMarkers.has(`${area.areaId}:${area.createdAt.getTime()}`),
  );
  const rooms = confirmedRooms
    .filter(
      (room) =>
        !options?.detectingRooms &&
        (!regenerating || room.generation === input.generation),
    )
    .flatMap((room) =>
      room.areaId ? [{ areaId: room.areaId, ranges: parseRanges(room.ranges) }] : [],
    );
  const segments = assignSegmentAreas(timeline, rooms);

  const seenAreas = new Set<string>();
  const uniqueAreas = activeAreas.filter((area) => {
    if (seenAreas.has(area.areaId)) {
      return false;
    }
    seenAreas.add(area.areaId);
    return true;
  });

  return {
    walkthroughId,
    durationMs: Math.max(recordedMs, wallClockMs, spokenMs, visualMs),
    areas: uniqueAreas.map((area) => ({ id: area.areaId, label: area.label })),
    markers: activeAreas.map((area) => ({
      areaId: area.areaId,
      label: area.label,
      atMs: Math.max(0, area.createdAt.getTime() - startedAt),
    })),
    frames: evidence.map((item) => ({
      id: item.id,
      offsetMs:
        item.segmentId && typeof item.offsetMs === "number"
          ? (segmentOffset.get(item.segmentId) ?? 0) + item.offsetMs
          : item.kind === "PHOTO"
            ? Math.max(0, item.createdAt.getTime() - startedAt)
            : null,
    })),
    segments,
    evidenceIds: evidence.map((item) => item.id),
    notes: notes.map((note) => ({ id: note.id, body: note.body, areaId: note.areaId })),
    measurements: measurements.map((measurement) => ({
      id: measurement.id,
      areaId: measurement.areaId,
      quantity: measurement.quantity.toString(),
      unit: measurement.unit,
    })),
    dimensions: dimensions.map((dimension) => ({
      areaId: dimension.areaId,
      length: dimension.length.toString(),
      width: dimension.width.toString(),
      height: dimension.height?.toString() ?? null,
      unit: dimension.unit,
      lengthOrigin: dimension.lengthOrigin,
      widthOrigin: dimension.widthOrigin,
      heightOrigin: dimension.heightOrigin,
      requiresReview: dimension.requiresReview,
    })),
    answers: questions.flatMap((question) =>
      question.answers.map((answer) => ({ questionId: question.id, body: answer.body })),
    ),
    frameCount: evidence.length,
  };
}

/** Frames and photos that have an image, oldest first, with the frame list in the same order. */
async function loadRoomFrames(
  organizationId: string,
  walkthroughId: string,
  frames: EvidencePacket["frames"],
): Promise<{
  frames: EvidencePacket["frames"];
  images: { mediaType: string; data: Uint8Array }[];
}> {
  const db = getDb();
  const references = await db.evidenceReference.findMany({
    where: {
      organizationId,
      walkthroughId,
      id: { in: frames.map((frame) => frame.id) },
      deletedAt: null,
      mediaAsset: { deletedAt: null },
    },
    include: { mediaAsset: true },
  });
  const usable = pickSpread(
    frames.flatMap((frame) => {
      const reference = references.find((item) => item.id === frame.id);
      const asset = reference?.mediaAsset;
      return asset && asset.contentType === "image/jpeg" ? [{ frame, asset }] : [];
    }),
    imageCap,
  );
  const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-roomframes-"));
  try {
    const images = await Promise.all(
      usable.map(async ({ asset }) => {
        const filePath = path.join(directory, `${asset.id}.jpg`);
        await getStorageClient().downloadToFile({ key: asset.objectKey, filePath });
        return {
          mediaType: "image/jpeg",
          data: await readVisionJpeg(filePath, directory, asset.id),
        };
      }),
    );
    return { frames: usable.map((item) => item.frame), images };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function loadImages(
  organizationId: string,
  walkthroughId: string,
): Promise<{ mediaType: string; data: Uint8Array }[]> {
  const db = getDb();
  const frames = pickSpread(
    await db.mediaAsset.findMany({
      where: {
        organizationId,
        walkthroughId,
        deletedAt: null,
        kind: { in: ["PHOTO", "FRAME"] },
        contentType: "image/jpeg",
      },
      orderBy: { createdAt: "asc" },
    }),
    imageCap,
  );
  const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-frames-"));
  try {
    return await Promise.all(
      frames.map(async (frame) => {
        const filePath = path.join(directory, `${frame.id}.jpg`);
        await getStorageClient().downloadToFile({ key: frame.objectKey, filePath });
        return {
          mediaType: "image/jpeg",
          data: await readVisionJpeg(filePath, directory, frame.id),
        };
      }),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function readVisionJpeg(
  source: string,
  directory: string,
  id: string,
): Promise<Uint8Array> {
  const output = path.join(directory, `${id}-1280.jpg`);
  try {
    await runCommand(ffmpegBinary(), [
      "-y",
      "-i",
      source,
      "-vf",
      "scale=1280:1280:force_original_aspect_ratio=decrease",
      output,
    ]);
    return new Uint8Array(await readFile(output));
  } catch {
    return new Uint8Array(await readFile(source));
  }
}

function pickSpread<T>(items: readonly T[], cap: number): T[] {
  if (items.length <= cap) {
    return [...items];
  }
  if (cap <= 1) {
    return items[0] ? [items[0]] : [];
  }
  const picked: T[] = [];
  const seen = new Set<number>();
  for (let index = 0; index < cap; index += 1) {
    const at = Math.round((index * (items.length - 1)) / (cap - 1));
    if (!seen.has(at) && items[at]) {
      seen.add(at);
      picked.push(items[at]);
    }
  }
  return picked;
}

async function loadVisitMedia(organizationId: string, walkthroughId: string) {
  return getDb().mediaAsset.findMany({
    where: { organizationId, walkthroughId, parentAssetId: null, deletedAt: null },
    select: {
      kind: true,
      parentAssetId: true,
      jobs: { select: { stage: true, status: true } },
    },
  });
}

async function waitForVisitMedia(
  input: ScopeRevision,
  need: "audio" | "visual" | "photos",
): Promise<void> {
  const { organizationId, walkthroughId } = input;
  const started = Date.now();
  logPipeline(need === "visual" ? "scope.rooms.wait" : "scope.media.wait", {
    organizationId,
    walkthroughId,
    need: need === "visual" ? "frames+photos" : need,
    status: "waiting",
  });
  for (;;) {
    await assertCurrentRevision(input);
    const assets = await loadVisitMedia(organizationId, walkthroughId);
    if (need === "audio") {
      if (visitAudioFailed(assets)) throw new Error("Audio processing failed.");
      if (visitAudioReady(assets)) return;
    } else if (need === "visual") {
      // FAILED is written only after media retries are exhausted. A retry in
      // flight stays PENDING, so this wait keeps going instead of failing rooms.
      if (visitVisualFailed(assets)) {
        logPipeline(
          "scope.rooms.wait",
          {
            organizationId,
            walkthroughId,
            need: "frames+photos",
            status: "failed",
            durationMs: Date.now() - started,
          },
          "warn",
        );
        throw new Error("Visual media processing failed.");
      }
      if (visitVisualReady(assets)) {
        logPipeline("scope.rooms.wait", {
          organizationId,
          walkthroughId,
          need: "frames+photos",
          status: "ready",
          durationMs: Date.now() - started,
          assetCount: assets.length,
        });
        return;
      }
    } else {
      if (visitPhotosFailed(assets)) {
        throw new Error("Photo processing failed.");
      }
      if (visitPhotosReady(assets)) {
        logPipeline("scope.media.wait", {
          organizationId,
          walkthroughId,
          need: "photos",
          status: "ready",
          durationMs: Date.now() - started,
        });
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

async function ensureScope(
  db: Prisma.TransactionClient,
  organizationId: string,
  walkthroughId: string,
  mock: boolean,
): Promise<string> {
  const existing = await db.scope.findFirst({ where: { organizationId, walkthroughId } });
  if (existing) {
    return existing.id;
  }
  const id = createId();
  await db.scope.create({ data: { id, organizationId, walkthroughId, mock } });
  return id;
}

async function sectionId(
  db: Prisma.TransactionClient,
  input: {
    organizationId: string;
    scopeId: string;
    areaId: string | null;
    label: string;
  },
): Promise<string> {
  const existing = await db.scopeSection.findFirst({
    where: {
      organizationId: input.organizationId,
      scopeId: input.scopeId,
      areaId: input.areaId,
    },
  });
  if (existing) {
    return existing.id;
  }
  const id = createId();
  await db.scopeSection.create({
    data: {
      id,
      organizationId: input.organizationId,
      scopeId: input.scopeId,
      areaId: input.areaId,
      name: input.label,
    },
  });
  return id;
}

async function writeLinks(
  db: Prisma.TransactionClient,
  input: {
    organizationId: string;
    walkthroughId: string;
    cites: Cites;
    owner: {
      ownerObservationId?: string;
      ownerScopeItemId?: string;
      ownerQuestionId?: string;
      ownerGapId?: string;
    };
  },
): Promise<void> {
  const rows: Prisma.EvidenceLinkCreateManyInput[] = [];
  const base = {
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    ...input.owner,
  };
  for (const transcriptSegmentId of input.cites.transcriptSegmentIds) {
    rows.push({ ...base, id: createId(), kind: "TRANSCRIPT", transcriptSegmentId });
  }
  for (const evidenceReferenceId of input.cites.evidenceIds) {
    rows.push({ ...base, id: createId(), kind: "EVIDENCE", evidenceReferenceId });
  }
  for (const measurementId of input.cites.measurementIds) {
    rows.push({ ...base, id: createId(), kind: "MEASUREMENT", measurementId });
  }
  for (const userObservationId of input.cites.noteIds) {
    rows.push({ ...base, id: createId(), kind: "USER_NOTE", userObservationId });
  }
  if (rows.length > 0) {
    await db.evidenceLink.createMany({ data: rows });
  }
}

async function runRooms(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const db = getDb();
  const where = {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
  };
  const hash = inputHash({
    stage: "rooms",
    duration: input.packet.durationMs,
    markers: input.packet.markers,
    frames: input.packet.frames,
    segments: input.packet.segments.map((segment) => ({
      id: segment.id,
      text: segment.text,
      startMs: segment.startMs,
      endMs: segment.endMs,
    })),
  });
  const stage = await stageRow({
    ...where,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "rooms",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  try {
    // Rooms already accepted are never proposed again.
    if (
      input.payload.evidenceRevision === 0 &&
      (await db.roomProposal.count({ where: { ...where, status: "CONFIRMED" } })) > 0
    ) {
      await finishStage({
        id: stage.id,
        modelId: null,
        inputTokens: 0,
        outputTokens: 0,
        coverage: "Rooms were already accepted.",
      });
      logPipeline("scope.rooms.result", {
        organizationId: where.organizationId,
        walkthroughId: where.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        status: "skipped",
        reason: "already_accepted",
      });
      return;
    }

    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    let output;
    let roomPacket = input.packet;
    if (input.mock || !input.provider) {
      output = mockRooms(input.packet);
    } else {
      const seen = await loadRoomFrames(
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.packet.frames,
      );
      await assertCurrentRevision(input.payload);
      roomPacket = { ...input.packet, frames: seen.frames };
      const prompt = roomsPrompt(roomPacket);
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: roomOutputSchema,
        system: prompt.system,
        user: prompt.user,
        images: seen.images,
        byok: input.byok,
      });
      output = live.value;
      modelId = live.usage.modelId;
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
    }
    const detected = normalizeRooms(input.packet, output);
    const photoCount = input.packet.frames.filter(
      (frame) => frame.offsetMs !== null,
    ).length;
    logPipeline("scope.rooms.result", {
      organizationId: where.organizationId,
      walkthroughId: where.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      mock: input.mock,
      frameCount: input.packet.frameCount,
      photoCount,
      detectedCount: detected.length,
      roomNames: detected.map((room) => room.name),
      confidence: detected.map((room) => room.confidence),
      needsReview: detected.map((room) => room.needsReview),
      modelId,
      promptVersion,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
    });
    const accepted = await withCurrentRevision(input.payload, async (tx) => {
      await tx.roomProposal.deleteMany({ where: { ...where, status: "PROPOSED" } });
      if (detected.length > 0) {
        await tx.roomProposal.createMany({
          data: detected.map((room, sortOrder) => ({
            id: createId(),
            ...where,
            generation: input.payload.generation,
            sortOrder,
            name: room.name,
            modelName: room.modelName,
            confidence: room.confidence,
            announcedByVoice: room.announcedByVoice,
            needsReview: room.needsReview,
            ranges: room.ranges,
            citedSegmentIds: room.citedSegmentIds,
            citedEvidenceIds: room.citedEvidenceIds,
            areaId: room.matchedAreaId,
          })),
        });
      }
      const applied = await acceptProposedRooms(
        { ...where, generation: input.payload.generation },
        tx,
      );
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        tx,
      );
      return applied;
    });
    logPipeline("scope.rooms.accept", {
      organizationId: where.organizationId,
      walkthroughId: where.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      accepted,
      acceptedCount: detected.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.rooms.result",
      {
        organizationId: where.organizationId,
        walkthroughId: where.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        status: "failed",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runDimensions(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  images: { mediaType: string; data: Uint8Array }[];
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const hash = inputHash({
    stage: "dimensions",
    areas: input.packet.areas,
    segments: input.packet.segments,
    notes: input.packet.notes,
    measurements: input.packet.measurements,
    frames: input.packet.frames,
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "dimensions",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  const settings = await getDb().organizationSettings.findFirst({
    where: { organizationId: input.payload.organizationId },
    select: { measurementSystem: true },
  });
  const preferredUnit = preferredLengthUnit(settings?.measurementSystem);
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "dimensions",
    mock: input.mock,
    imageCount: input.images.length,
    areaCount: input.packet.areas.length,
  });
  try {
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    const output = await (async () => {
      if (input.mock || !input.provider) {
        return mockDimensions(input.packet);
      }
      const prompt = dimensionsPrompt(input.packet, preferredUnit);
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: dimensionOutputSchema,
        system: prompt.system,
        user: prompt.user,
        images: input.images,
        byok: input.byok,
      });
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
      modelId = live.usage.modelId;
      return live.value;
    })();
    const grounded = groundRoomDimensions(input.packet, output, preferredUnit).map((room) =>
      convertRoomSize(room, preferredUnit),
    );
    await withCurrentRevision(input.payload, async (db) => {
      await db.roomDimension.deleteMany({
        where: {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
        },
      });
      if (grounded.length > 0) {
        await db.roomDimension.createMany({
          data: grounded.map((room) => ({
            id: createId(),
            organizationId: input.payload.organizationId,
            walkthroughId: input.payload.walkthroughId,
            areaId: room.areaId,
            length: room.length,
            width: room.width,
            height: room.height,
            unit: room.unit,
            lengthOrigin: room.lengthOrigin,
            widthOrigin: room.widthOrigin,
            heightOrigin: room.heightOrigin,
            requiresReview: room.requiresReview || input.mock,
            generation: input.payload.generation,
            citedSegmentIds: room.cites.transcriptSegmentIds,
            citedEvidenceIds: room.cites.evidenceIds,
            citedMeasurementIds: room.cites.measurementIds,
            citedNoteIds: room.cites.noteIds,
          })),
        });
      }
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        db,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "dimensions",
      modelId,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
      roomCount: grounded.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "dimensions",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runObserve(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  images: { mediaType: string; data: Uint8Array }[];
  note: string | null;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const hash = inputHash({
    stage: "observe",
    segments: input.packet.segments,
    notes: input.packet.notes,
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "observe",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "observe",
    mock: input.mock,
    imageCount: input.images.length,
    segmentCount: input.packet.segments.length,
  });
  try {
    const prompt = observePrompt(input.packet);
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    const observations = await (async () => {
      if (input.mock || !input.provider) {
        return draftFromMock(input.packet).observations.map((observation) => ({
          kind: observation.kind,
          body: observation.body,
          areaId: observation.areaId,
          cites: observation.cites,
        }));
      }
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: observationOutputSchema,
        system: prompt.system,
        user: prompt.user,
        images: input.images,
        byok: input.byok,
      });
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
      modelId = live.usage.modelId;
      return live.value.observations;
    })();
    const ids = packetIds(input.packet);
    await withCurrentRevision(input.payload, async (db) => {
      const scopeId = await ensureScope(
        db,
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.mock,
      );
      // A previous approved row can still cite a suggested observation. Keep those
      // targets for provenance even when the observation itself no longer appears.
      await db.extractedObservation.deleteMany({
        where: {
          organizationId: input.payload.organizationId,
          scopeId,
          reviewState: "SUGGESTED",
          citedBy: { none: {} },
        },
      });
      for (const observation of observations) {
        const grounded = groundCites(observation.cites, ids);
        const id = createId();
        await db.extractedObservation.create({
          data: {
            id,
            organizationId: input.payload.organizationId,
            walkthroughId: input.payload.walkthroughId,
            scopeId,
            areaId: knownArea(observation.areaId, ids),
            kind: observation.kind,
            body: observation.body,
            modelBody: observation.body,
            requiresReview:
              observation.kind !== "FACT" ||
              grounded.cites.transcriptSegmentIds.length +
                grounded.cites.evidenceIds.length +
                grounded.cites.measurementIds.length +
                grounded.cites.noteIds.length ===
                0,
            generation: input.payload.generation,
          },
        });
        await writeLinks(db, {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
          cites: grounded.cites,
          owner: { ownerObservationId: id },
        });
      }
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
          coverage: input.note,
        },
        db,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "observe",
      modelId,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
      observationCount: observations.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "observe",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runScopeStage(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const hash = inputHash({
    stage: "scope",
    segments: input.packet.segments,
    measurements: input.packet.measurements,
    dimensions: input.packet.dimensions,
    answers: input.packet.answers,
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "scope",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "scope",
    mock: input.mock,
    areaCount: input.packet.areas.length,
  });
  try {
    const prompt = scopePrompt(input.packet);
    let items: {
      title: string;
      detail: string;
      areaId: string | null;
      cites: Cites;
      quantity: ReturnType<typeof classifyQuantity>;
      surface: string | null;
    }[] = input.mock
      ? draftFromMock(input.packet).items.map((item) => ({
          title: item.title,
          detail: item.detail,
          areaId: item.areaId,
          cites: item.cites,
          quantity: item.quantity,
          surface: item.surface,
        }))
      : [];
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    if (!input.mock && input.provider) {
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: scopeOutputSchema,
        system: prompt.system,
        user: prompt.user,
        byok: input.byok,
      });
      modelId = live.usage.modelId;
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
      const ids = packetIds(input.packet);
      items = live.value.items.map((item) => {
        const cites = groundCites(item.cites, ids).cites;
        return {
          title: item.title,
          detail: item.detail,
          areaId: knownArea(item.areaId, ids),
          cites,
          quantity: classifyQuantity({
            quantity: item.quantity,
            unit: item.unit,
            cites,
            segments: input.packet.segments,
            measurements: input.packet.measurements,
            evidenceIds: input.packet.evidenceIds,
            title: item.title,
            surface: item.surface ?? null,
          }),
          surface: item.surface ?? null,
        };
      });
    }
    const ids = packetIds(input.packet);
    await withCurrentRevision(input.payload, async (db) => {
      const scopeId = await ensureScope(
        db,
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.mock,
      );
      await db.scopeItem.deleteMany({
        where: {
          organizationId: input.payload.organizationId,
          scopeId,
          reviewState: "SUGGESTED",
        },
      });
      const labels = new Map(input.packet.areas.map((area) => [area.id, area.label]));
      for (const item of items) {
        const areaId = knownArea(item.areaId, ids);
        const section = await sectionId(db, {
          organizationId: input.payload.organizationId,
          scopeId,
          areaId,
          label: areaId ? (labels.get(areaId) ?? "Area") : "General",
        });
        const id = createId();
        await db.scopeItem.create({
          data: {
            id,
            organizationId: input.payload.organizationId,
            scopeId,
            sectionId: section,
            title: item.title,
            detail: item.detail,
            modelTitle: item.title,
            modelDetail: item.detail,
            quantity: item.quantity.quantity,
            unit: item.quantity.unit,
            quantityOrigin: item.quantity.origin,
            surface: item.surface,
            requiresReview: item.quantity.requiresReview,
            generation: input.payload.generation,
          },
        });
        await writeLinks(db, {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
          cites: item.cites,
          owner: { ownerScopeItemId: id },
        });
      }
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        db,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "scope",
      modelId,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
      itemCount: items.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "scope",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runQuestions(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const hash = inputHash({
    stage: "clarify",
    segments: input.packet.segments,
    answers: input.packet.answers,
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "clarify",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "clarify",
    mock: input.mock,
  });
  try {
    let questions: { body: string; reason: string; critical: boolean; cites: Cites }[] =
      [];
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    if (!input.mock && input.provider) {
      const prompt = questionPrompt(input.packet);
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: questionOutputSchema,
        system: prompt.system,
        user: prompt.user,
        byok: input.byok,
      });
      const ids = packetIds(input.packet);
      questions = live.value.questions.map((question) => ({
        ...question,
        cites: groundCites(question.cites, ids).cites,
      }));
      modelId = live.usage.modelId;
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
    }
    await withCurrentRevision(input.payload, async (db) => {
      const scopeId = await ensureScope(
        db,
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.mock,
      );
      await db.followUpQuestion.deleteMany({
        where: { organizationId: input.payload.organizationId, scopeId, status: "OPEN" },
      });
      for (const question of questions) {
        const id = createId();
        await db.followUpQuestion.create({
          data: {
            id,
            organizationId: input.payload.organizationId,
            walkthroughId: input.payload.walkthroughId,
            scopeId,
            body: question.body,
            reason: question.reason,
            critical: question.critical,
            generation: input.payload.generation,
          },
        });
        await writeLinks(db, {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
          cites: question.cites,
          owner: { ownerQuestionId: id },
        });
      }
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        db,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "clarify",
      modelId,
      questionCount: questions.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "clarify",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runGaps(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const hash = inputHash({
    stage: "gaps",
    segments: input.packet.segments,
    evidence: input.packet.evidenceIds,
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "gaps",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "gaps",
    mock: input.mock,
  });
  try {
    let gaps: { title: string; detail: string; areaId: string | null; cites: Cites }[] =
      [];
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    if (!input.mock && input.provider) {
      const prompt = gapPrompt(input.packet);
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: gapOutputSchema,
        system: prompt.system,
        user: prompt.user,
        byok: input.byok,
      });
      const ids = packetIds(input.packet);
      gaps = live.value.gaps.map((gap) => ({
        title: gap.title,
        detail: gap.detail,
        areaId: knownArea(gap.areaId, ids),
        cites: groundCites(gap.cites, ids).cites,
      }));
      modelId = live.usage.modelId;
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
    }
    await withCurrentRevision(input.payload, async (db) => {
      const scopeId = await ensureScope(
        db,
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.mock,
      );
      await db.gapSuggestion.deleteMany({
        where: {
          organizationId: input.payload.organizationId,
          scopeId,
          reviewState: "SUGGESTED",
          promotedScopeItemId: null,
        },
      });
      for (const gap of gaps) {
        const id = createId();
        await db.gapSuggestion.create({
          data: {
            id,
            organizationId: input.payload.organizationId,
            walkthroughId: input.payload.walkthroughId,
            scopeId,
            areaId: gap.areaId,
            title: gap.title,
            detail: gap.detail,
            generation: input.payload.generation,
          },
        });
        await writeLinks(db, {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
          cites: gap.cites,
          owner: { ownerGapId: id },
        });
      }
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        db,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "gaps",
      modelId,
      gapCount: gaps.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "gaps",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runRates(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
  mock: boolean;
  provider: ReturnType<typeof createGatewayStructured> | null;
  models: { generatorModelId: string; fallbackModelId: string };
  byok: Record<string, { apiKey: string }[]> | undefined;
}): Promise<void> {
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: {
      id: input.payload.walkthroughId,
      organizationId: input.payload.organizationId,
    },
    include: { project: { include: { property: true } } },
  });
  const settings = await db.organizationSettings.findFirst({
    where: { organizationId: input.payload.organizationId },
  });
  const location = resolveRateLocation(walkthrough?.project.property ?? null, settings);
  const items = await db.scopeItem.findMany({
    where: {
      organizationId: input.payload.organizationId,
      reviewState: { in: ["SUGGESTED", "APPROVED", "EDITED"] },
      scope: { walkthroughId: input.payload.walkthroughId },
    },
    orderBy: { createdAt: "asc" },
  });
  const lists = await companyMatchLists(input.payload.organizationId);
  const unmatched = items.filter((item) => {
    const match = matchCompanyItem({
      query: item.title,
      selectedItemId: null,
      items: lists.items,
      synonyms: lists.synonyms,
      history: lists.history,
      embeddingItemId: null,
    });
    return match.kind === "unpriced" || match.kind === "suggestion";
  });
  const observations = await db.extractedObservation.findMany({
    where: {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
    },
    select: { body: true },
    take: 24,
  });
  const hash = inputHash({
    stage: "rates",
    locality: location?.locality ?? null,
    items: unmatched.map((item) => ({
      id: item.id,
      title: item.title,
      unit: item.unit,
      quantity: item.quantity?.toString() ?? null,
    })),
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "rates",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "rates",
    itemCount: unmatched.length,
  });
  try {
    const prompt = ratesPrompt({
      locality: location?.locality ?? null,
      items: unmatched.map((item) => ({
        id: item.id,
        title: item.title,
        detail: item.detail,
        unit: item.unit,
        quantity: item.quantity?.toString() ?? null,
      })),
      finishNotes: observations.map((row) => row.body),
    });
    let rates = input.mock
      ? mockRates(
          unmatched.map((item) => ({ id: item.id, unit: item.unit })),
          location?.locality ?? null,
        )
      : parseRatesOutput({
          finishTier: "standard",
          locality: location?.locality ?? null,
          items: [],
        });
    let modelId = input.mock ? "mock" : input.models.generatorModelId;
    let tokensIn = 0;
    let tokensOut = 0;
    if (!input.mock && input.provider && unmatched.length > 0 && location) {
      const live = await input.provider.generate({
        model: input.models.generatorModelId,
        fallbackModel: input.models.fallbackModelId,
        schema: ratesOutputSchema,
        system: prompt.system,
        user: prompt.user,
        byok: input.byok,
      });
      modelId = live.usage.modelId;
      tokensIn = live.usage.inputTokens;
      tokensOut = live.usage.outputTokens;
      const known = new Set(unmatched.map((item) => item.id));
      rates = parseRatesOutput({
        ...live.value,
        items: live.value.items.filter((item) => known.has(item.scopeItemId)),
      });
    }
    await withCurrentRevision(input.payload, async (tx) => {
      const scopeId = await ensureScope(
        tx,
        input.payload.organizationId,
        input.payload.walkthroughId,
        input.mock,
      );
      await tx.scope.update({
        where: { id: scopeId },
        data: {
          finishTier: rates.finishTier === "high_end" ? "HIGH_END" : "STANDARD",
          rateLocality: rates.locality,
          regionalRates: rates,
        },
      });
      await finishStage(
        {
          id: stage.id,
          modelId,
          inputTokens: tokensIn,
          outputTokens: tokensOut,
        },
        tx,
      );
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "rates",
      modelId,
      inputTokens: tokensIn,
      outputTokens: tokensOut,
      itemCount: rates.items.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "rates",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}

async function runChecks(input: {
  payload: ScopeGeneration;
  runId: string;
  packet: EvidencePacket;
}): Promise<void> {
  const hash = inputHash({
    stage: "checks",
    segments: input.packet.segments.map((segment) => segment.id),
  });
  const stage = await stageRow({
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    scopeKey: walkthroughScopeKey,
    stage: "checks",
    generation: input.payload.generation,
    nextHash: hash,
  });
  if (stage.skip) {
    return;
  }
  logPipeline("scope.stage.start", {
    organizationId: input.payload.organizationId,
    walkthroughId: input.payload.walkthroughId,
    runId: input.runId,
    generation: input.payload.generation,
    stage: "checks",
  });
  try {
    const checks = await withCurrentRevision(input.payload, async (db) => {
      const observationStage = await db.aiStageRun.findFirst({
        where: {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
          generation: { lte: input.payload.generation },
          run: { evidenceRevision: input.payload.evidenceRevision },
          stage: "OBSERVE",
          status: "SUCCEEDED",
        },
        orderBy: { generation: "desc" },
        select: { generation: true },
      });
      const scope = await db.scope.findFirst({
        where: {
          organizationId: input.payload.organizationId,
          walkthroughId: input.payload.walkthroughId,
        },
        include: {
          items: {
            include: {
              evidenceLinks: { where: deletedEvidenceCite },
              promotedFrom: {
                include: { evidenceLinks: { where: deletedEvidenceCite } },
              },
            },
          },
          questions: { where: { evidenceLinks: { none: deletedEvidenceCite } } },
          observations: {
            where: {
              evidence: { none: deletedEvidenceCite },
              ...(observationStage
                ? {
                    OR: [
                      { reviewState: { not: "SUGGESTED" } },
                      { generation: observationStage.generation },
                    ],
                  }
                : {}),
            },
          },
        },
      });
      const checks = reviewChecks({
        items: (scope?.items ?? []).map((item) => ({
          title: item.title,
          areaId: null,
          quantity: item.quantity?.toString() ?? null,
          requiresReview:
            item.requiresReview ||
            item.evidenceLinks.length > 0 ||
            (item.promotedFrom?.evidenceLinks.length ?? 0) > 0,
        })),
        measurements: input.packet.measurements,
        questions: (scope?.questions ?? []).map((question) => ({
          body: question.body,
          critical: question.critical,
          status: question.status,
        })),
        assumptions: (scope?.observations ?? [])
          .filter((observation) => observation.kind === "ASSUMPTION")
          .map((observation) => ({
            body: observation.body,
            reviewState: observation.reviewState,
          })),
        droppedUnknown: 0,
        estimatedRooms: input.packet.dimensions
          .filter((dimension) => dimension.requiresReview)
          .map((dimension) => ({
            areaId: dimension.areaId,
            label:
              input.packet.areas.find((area) => area.id === dimension.areaId)?.label ??
              "A room",
          })),
      });
      if (scope) {
        await db.scopeCheck.deleteMany({
          where: { organizationId: input.payload.organizationId, scopeId: scope.id },
        });
        if (checks.length > 0) {
          await db.scopeCheck.createMany({
            data: checks.map((check) => ({
              id: createId(),
              organizationId: input.payload.organizationId,
              scopeId: scope.id,
              code: check.code,
              message: check.message,
            })),
          });
        }
      }
      await finishStage(
        { id: stage.id, modelId: null, inputTokens: 0, outputTokens: 0 },
        db,
      );
      return checks;
    });
    logPipeline("scope.stage.succeed", {
      organizationId: input.payload.organizationId,
      walkthroughId: input.payload.walkthroughId,
      runId: input.runId,
      generation: input.payload.generation,
      stage: "checks",
      checkCount: checks.length,
    });
  } catch (error) {
    await failStage(stage.id, error);
    logPipeline(
      "scope.stage.fail",
      {
        organizationId: input.payload.organizationId,
        walkthroughId: input.payload.walkthroughId,
        runId: input.runId,
        generation: input.payload.generation,
        stage: "checks",
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
}
