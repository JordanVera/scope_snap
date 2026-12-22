import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import "./load-env";
import { autoPrepareScope, errorName, logPipeline } from "@scopesnap/api";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import {
  derivedObjectKey,
  getStorageClient,
  stageAction,
  stagesForUploadKind,
  type UploadKindName,
} from "@scopesnap/storage";
import { planFrameOffsets, visitFrameCap } from "./frame-sample";

const stageEnum = {
  probe: "PROBE",
  thumbnail: "THUMBNAIL",
  audio: "AUDIO",
  frames: "FRAMES",
} as const;

function ffmpegBinary(): string {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

function runCommand(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", () => {
      // Discard tool output. It can include file paths and must not be logged.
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

function probeDurationMs(filePath: string): Promise<number> {
  const probe = process.env.FFPROBE_PATH || "ffprobe";
  return new Promise((resolve, reject) => {
    const child = spawn(
      probe,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", () => {
      // Probe errors can include file paths and must not be logged.
    });
    child.on("error", () => {
      reject(new Error("ffprobe could not be started."));
    });
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe exited ${code ?? "unknown"}.`));
        return;
      }
      const seconds = Number(stdout.trim());
      if (!Number.isFinite(seconds) || seconds <= 0) {
        resolve(0);
        return;
      }
      resolve(Math.round(seconds * 1000));
    });
  });
}

async function extractFrame(input: {
  organizationId: string;
  walkthroughId: string;
  parentAssetId: string;
  segmentId: string;
  offsetMs: number;
  sourcePath: string;
  directory: string;
  createdAt?: Date;
}): Promise<boolean> {
  const db = getDb();
  const existing = await db.evidenceReference.findFirst({
    where: {
      organizationId: input.organizationId,
      segmentId: input.segmentId,
      kind: "FRAME",
      offsetMs: input.offsetMs,
    },
    select: { id: true },
  });
  if (existing) {
    return false;
  }
  const frameId = createId();
  const output = path.join(input.directory, `${frameId}.jpg`);
  const seconds = (input.offsetMs / 1000).toFixed(3);
  await runCommand(ffmpegBinary(), [
    "-y",
    "-ss",
    seconds,
    "-i",
    input.sourcePath,
    "-frames:v",
    "1",
    output,
  ]);
  const objectKey = derivedObjectKey({
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    assetId: frameId,
  });
  const uploaded = await getStorageClient().uploadFile({
    key: objectKey,
    contentType: "image/jpeg",
    filePath: output,
  });
  await db.mediaAsset.create({
    data: {
      id: frameId,
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      segmentId: input.segmentId,
      parentAssetId: input.parentAssetId,
      kind: "FRAME",
      objectKey,
      contentType: "image/jpeg",
      byteSize: uploaded.byteSize,
      checksumSha256: uploaded.sha256,
    },
  });
  await db.evidenceReference.create({
    data: {
      id: createId(),
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      segmentId: input.segmentId,
      mediaAssetId: frameId,
      kind: "FRAME",
      offsetMs: input.offsetMs,
      createdAt: input.createdAt,
    },
  });
  return true;
}

async function ensureDerived(input: {
  organizationId: string;
  walkthroughId: string;
  parentAssetId: string;
  segmentId: string | null;
  kind: "THUMBNAIL" | "AUDIO";
  contentType: string;
  filePath: string;
}): Promise<void> {
  const db = getDb();
  const existing = await db.mediaAsset.findFirst({
    where: {
      organizationId: input.organizationId,
      parentAssetId: input.parentAssetId,
      kind: input.kind,
    },
    select: { id: true },
  });
  if (existing) {
    return;
  }
  const assetId = createId();
  const objectKey = derivedObjectKey({
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    assetId,
  });
  const uploaded = await getStorageClient().uploadFile({
    key: objectKey,
    contentType: input.contentType,
    filePath: input.filePath,
  });
  await db.mediaAsset.create({
    data: {
      id: assetId,
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      segmentId: input.segmentId,
      parentAssetId: input.parentAssetId,
      kind: input.kind,
      objectKey,
      contentType: input.contentType,
      byteSize: uploaded.byteSize,
      checksumSha256: uploaded.sha256,
    },
  });
}

async function ensureSpeechWav(input: {
  organizationId: string;
  walkthroughId: string;
  parentAssetId: string;
  segmentId: string | null;
  sourcePath: string;
  directory: string;
}): Promise<void> {
  const db = getDb();
  const audio = await db.mediaAsset.findFirst({
    where: {
      organizationId: input.organizationId,
      parentAssetId: input.parentAssetId,
      kind: "AUDIO",
      contentType: "audio/mp4",
    },
    select: { id: true },
  });
  if (!audio) {
    throw new Error("Extracted audio was not stored.");
  }
  const existing = await db.mediaAsset.findFirst({
    where: {
      organizationId: input.organizationId,
      parentAssetId: audio.id,
      contentType: "audio/wav",
    },
    select: { id: true },
  });
  if (existing) {
    return;
  }
  const output = path.join(input.directory, "speech.wav");
  await runCommand(ffmpegBinary(), [
    "-y",
    "-i",
    input.sourcePath,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    output,
  ]);
  const assetId = createId();
  const objectKey = derivedObjectKey({
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    assetId,
  });
  const uploaded = await getStorageClient().uploadFile({
    key: objectKey,
    contentType: "audio/wav",
    filePath: output,
  });
  await db.mediaAsset.create({
    data: {
      id: assetId,
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      segmentId: input.segmentId,
      parentAssetId: audio.id,
      kind: "AUDIO",
      objectKey,
      contentType: "audio/wav",
      byteSize: uploaded.byteSize,
      checksumSha256: uploaded.sha256,
    },
  });
}

export async function processMediaAsset(input: {
  organizationId: string;
  mediaAssetId: string;
}): Promise<void> {
  const db = getDb();
  const asset = await db.mediaAsset.findFirst({
    where: { id: input.mediaAssetId, organizationId: input.organizationId },
    include: { jobs: true },
  });
  if (!asset) {
    throw new Error("Media asset was not found.");
  }
  if (asset.kind !== "VIDEO" && asset.kind !== "VOICE" && asset.kind !== "PHOTO") {
    return;
  }
  logPipeline("media.process.start", {
    organizationId: asset.organizationId,
    walkthroughId: asset.walkthroughId,
    mediaAssetId: asset.id,
    kind: asset.kind,
    byteSize: asset.byteSize,
    jobCount: asset.jobs.length,
  });

  // Touch pending checkpoints so a review poll does not queue a second run while this one works.
  await db.processingJob.updateMany({
    where: {
      organizationId: asset.organizationId,
      mediaAssetId: asset.id,
      status: "PENDING",
    },
    data: { lastError: null },
  });

  const kind: UploadKindName =
    asset.kind === "VIDEO" ? "video" : asset.kind === "VOICE" ? "voice" : "photo";
  const storage = getStorageClient();
  const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-"));
  const sourcePath = path.join(directory, "source");
  const sourceKey = asset.objectKey;
  const sourceBytes = asset.byteSize;
  const sourceId = asset.id;
  let downloaded = false;

  async function sourceFile(): Promise<string> {
    if (!downloaded) {
      const saved = await storage.downloadToFile({
        key: sourceKey,
        filePath: sourcePath,
      });
      if (saved.byteSize !== sourceBytes) {
        throw new Error("Object size does not match the upload.");
      }
      await db.mediaAsset.update({
        where: { id: sourceId },
        data: { checksumSha256: saved.sha256 },
      });
      downloaded = true;
    }
    return sourcePath;
  }

  try {
    for (const stage of stagesForUploadKind[kind]) {
      const job = asset.jobs.find((row) => row.stage === stageEnum[stage]);
      if (!job) {
        continue;
      }
      const status =
        job.status === "SUCCEEDED"
          ? "succeeded"
          : job.status === "FAILED"
            ? "failed"
            : "pending";
      if (stageAction(status) === "skip") {
        logPipeline("media.stage.skip", {
          organizationId: asset.organizationId,
          walkthroughId: asset.walkthroughId,
          mediaAssetId: asset.id,
          stage,
          status: "succeeded",
          reason: "already_succeeded",
        });
        continue;
      }

      const started = Date.now();
      logPipeline("media.stage.start", {
        organizationId: asset.organizationId,
        walkthroughId: asset.walkthroughId,
        mediaAssetId: asset.id,
        stage,
        kind: asset.kind,
      });
      try {
        if (stage === "probe") {
          await sourceFile();
        }

        if (stage === "thumbnail") {
          const file = await sourceFile();
          const output = path.join(directory, "thumbnail.jpg");
          await runCommand(ffmpegBinary(), [
            "-y",
            "-i",
            file,
            "-frames:v",
            "1",
            "-vf",
            "scale=640:-2",
            output,
          ]);
          await ensureDerived({
            organizationId: asset.organizationId,
            walkthroughId: asset.walkthroughId,
            parentAssetId: asset.id,
            segmentId: asset.segmentId,
            kind: "THUMBNAIL",
            contentType: "image/jpeg",
            filePath: output,
          });
        }

        if (stage === "audio" && kind === "video") {
          const file = await sourceFile();
          const output = path.join(directory, "audio.m4a");
          await runCommand(ffmpegBinary(), [
            "-y",
            "-i",
            file,
            "-vn",
            "-ac",
            "1",
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            output,
          ]);
          await ensureDerived({
            organizationId: asset.organizationId,
            walkthroughId: asset.walkthroughId,
            parentAssetId: asset.id,
            segmentId: asset.segmentId,
            kind: "AUDIO",
            contentType: "audio/mp4",
            filePath: output,
          });
          await ensureSpeechWav({
            organizationId: asset.organizationId,
            walkthroughId: asset.walkthroughId,
            parentAssetId: asset.id,
            segmentId: asset.segmentId,
            sourcePath: output,
            directory,
          });
        }

        if (stage === "frames" && asset.segmentId) {
          const [bookmarks, segment, existingFrames] = await Promise.all([
            db.evidenceReference.findMany({
              where: {
                organizationId: asset.organizationId,
                segmentId: asset.segmentId,
                kind: "BOOKMARK",
              },
            }),
            db.walkthroughSegment.findFirst({
              where: { id: asset.segmentId, organizationId: asset.organizationId },
              select: { durationMs: true },
            }),
            db.evidenceReference.count({
              where: {
                organizationId: asset.organizationId,
                walkthroughId: asset.walkthroughId,
                kind: "FRAME",
              },
            }),
          ]);
          const file = await sourceFile();
          let durationMs = segment?.durationMs ?? 0;
          if (durationMs <= 0) {
            durationMs = await probeDurationMs(file);
            if (durationMs > 0) {
              await db.walkthroughSegment.update({
                where: { id: asset.segmentId },
                data: { durationMs },
              });
            }
          }
          const remainingCap = Math.max(0, visitFrameCap - existingFrames);
          if (remainingCap === 0) {
            logPipeline("media.frames.skip", {
              organizationId: asset.organizationId,
              walkthroughId: asset.walkthroughId,
              mediaAssetId: asset.id,
              durationMs,
              bookmarkCount: bookmarks.length,
              sampledCount: 0,
              existingFrameCount: existingFrames,
              reason: "visit_frame_cap",
            });
          } else {
            const offsets = planFrameOffsets({
              durationMs,
              bookmarkOffsets: bookmarks.map((bookmark) => bookmark.offsetMs ?? 0),
              cap: remainingCap,
            });
            logPipeline("media.frames.start", {
              organizationId: asset.organizationId,
              walkthroughId: asset.walkthroughId,
              mediaAssetId: asset.id,
              durationMs,
              bookmarkCount: bookmarks.length,
              plannedCount: offsets.length,
              existingFrameCount: existingFrames,
              offsetsMs: offsets,
            });
            let sampledCount = 0;
            const bookmarkByOffset = new Map(
              bookmarks.map((bookmark) => [bookmark.offsetMs ?? 0, bookmark]),
            );
            for (const offsetMs of offsets) {
              const created = await extractFrame({
                organizationId: asset.organizationId,
                walkthroughId: asset.walkthroughId,
                parentAssetId: asset.id,
                segmentId: asset.segmentId,
                offsetMs,
                sourcePath: file,
                directory,
                createdAt: bookmarkByOffset.get(offsetMs)?.createdAt,
              });
              if (created) {
                sampledCount += 1;
              }
            }
            logPipeline("media.frames.succeed", {
              organizationId: asset.organizationId,
              walkthroughId: asset.walkthroughId,
              mediaAssetId: asset.id,
              durationMs,
              bookmarkCount: bookmarks.length,
              sampledCount,
              plannedCount: offsets.length,
            });
          }
        }

        await db.processingJob.update({
          where: { id: job.id },
          data: { status: "SUCCEEDED", lastError: null },
        });
        logPipeline("media.stage.succeed", {
          organizationId: asset.organizationId,
          walkthroughId: asset.walkthroughId,
          mediaAssetId: asset.id,
          stage,
          durationMs: Date.now() - started,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The media stage failed.";
        await db.processingJob.update({
          where: { id: job.id },
          data: { status: "FAILED", lastError: message.slice(0, 500) },
        });
        logPipeline(
          "media.stage.fail",
          {
            organizationId: asset.organizationId,
            walkthroughId: asset.walkthroughId,
            mediaAssetId: asset.id,
            stage,
            durationMs: Date.now() - started,
            errorName: errorName(error),
          },
          "warn",
        );
        throw error;
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  // The last file to finish starts the pipeline. Nothing else needs to be pressed.
  const pipeline = await autoPrepareScope({
    organizationId: asset.organizationId,
    walkthroughId: asset.walkthroughId,
  });
  logPipeline("media.process.done", {
    organizationId: asset.organizationId,
    walkthroughId: asset.walkthroughId,
    mediaAssetId: asset.id,
    pipeline,
  });
}
