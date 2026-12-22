import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import "./load-env";
import { autoPrepareScope } from "@scopesnap/api";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import {
  derivedObjectKey,
  getStorageClient,
  stageAction,
  stagesForUploadKind,
  type UploadKindName,
} from "@scopesnap/storage";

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
  await runCommand(ffmpegBinary(), ["-y", "-i", input.sourcePath, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", output]);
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
      const saved = await storage.downloadToFile({ key: sourceKey, filePath: sourcePath });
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
      const status = job.status === "SUCCEEDED" ? "succeeded" : job.status === "FAILED" ? "failed" : "pending";
      if (stageAction(status) === "skip") {
        continue;
      }

      try {
        if (stage === "probe") {
          await sourceFile();
        }

        if (stage === "thumbnail") {
          const file = await sourceFile();
          const output = path.join(directory, "thumbnail.jpg");
          await runCommand(ffmpegBinary(), ["-y", "-i", file, "-frames:v", "1", "-vf", "scale=640:-2", output]);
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
          const bookmarks = await db.evidenceReference.findMany({
            where: {
              organizationId: asset.organizationId,
              segmentId: asset.segmentId,
              kind: "BOOKMARK",
            },
          });
          if (bookmarks.length > 0) {
            const file = await sourceFile();
            for (const bookmark of bookmarks) {
              const existing = await db.evidenceReference.findFirst({
                where: {
                  organizationId: asset.organizationId,
                  segmentId: asset.segmentId,
                  kind: "FRAME",
                  offsetMs: bookmark.offsetMs,
                },
                select: { id: true },
              });
              if (existing) {
                continue;
              }
              const frameId = createId();
              const output = path.join(directory, `${frameId}.jpg`);
              const seconds = ((bookmark.offsetMs ?? 0) / 1000).toFixed(3);
              await runCommand(ffmpegBinary(), ["-y", "-ss", seconds, "-i", file, "-frames:v", "1", output]);
              const objectKey = derivedObjectKey({
                organizationId: asset.organizationId,
                walkthroughId: asset.walkthroughId,
                assetId: frameId,
              });
              const uploaded = await storage.uploadFile({
                key: objectKey,
                contentType: "image/jpeg",
                filePath: output,
              });
              await db.mediaAsset.create({
                data: {
                  id: frameId,
                  organizationId: asset.organizationId,
                  walkthroughId: asset.walkthroughId,
                  segmentId: asset.segmentId,
                  parentAssetId: asset.id,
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
                  organizationId: asset.organizationId,
                  walkthroughId: asset.walkthroughId,
                  segmentId: asset.segmentId,
                  mediaAssetId: frameId,
                  kind: "FRAME",
                  offsetMs: bookmark.offsetMs,
                  createdAt: bookmark.createdAt,
                },
              });
            }
          }
        }

        await db.processingJob.update({
          where: { id: job.id },
          data: { status: "SUCCEEDED", lastError: null },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "The media stage failed.";
        await db.processingJob.update({
          where: { id: job.id },
          data: { status: "FAILED", lastError: message.slice(0, 500) },
        });
        throw error;
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  // The last file to finish starts the pipeline. Nothing else needs to be pressed.
  await autoPrepareScope({ organizationId: asset.organizationId, walkthroughId: asset.walkthroughId });
}
