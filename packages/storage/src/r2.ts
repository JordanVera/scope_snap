import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  paginateListMultipartUploads,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageClient } from "./types";

export type StorageConfig = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export function readStorageConfig(env: NodeJS.ProcessEnv): StorageConfig | null {
  const endpoint = env.S3_ENDPOINT?.trim() ?? "";
  const bucket = env.S3_BUCKET?.trim() ?? "";
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() ?? "";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

function expiresAt(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export function createR2Client(config: StorageConfig): StorageClient {
  const client = new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 15_000, throwOnRequestTimeout: true },
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return {
    name: "r2",
    async createMultipartUpload(input) {
      const created = await client.send(
        new CreateMultipartUploadCommand({
          Bucket: config.bucket,
          Key: input.key,
          ContentType: input.contentType,
        }),
      );
      if (!created.UploadId) {
        throw new Error("Object storage did not open an upload.");
      }
      return { uploadId: created.UploadId };
    },
    async presignUploadPart(input) {
      const url = await getSignedUrl(
        client,
        new UploadPartCommand({
          Bucket: config.bucket,
          Key: input.key,
          UploadId: input.uploadId,
          PartNumber: input.partNumber,
        }),
        { expiresIn: input.expiresInSeconds },
      );
      return { url, expiresAt: expiresAt(input.expiresInSeconds) };
    },
    async completeMultipartUpload(input) {
      const completed = await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: config.bucket,
          Key: input.key,
          UploadId: input.uploadId,
          MultipartUpload: {
            Parts: [...input.parts]
              .sort((left, right) => left.partNumber - right.partNumber)
              .map((part) => ({
                PartNumber: part.partNumber,
                ETag: part.etag,
              })),
          },
        }),
      );
      return { etag: completed.ETag ?? "" };
    },
    async abortMultipartUpload(input) {
      await abortMultipartUpload(input);
    },
    async purgeObject(input) {
      if (input.multipart) {
        // A create response can be lost before the upload ID reaches the database.
        // List by prefix, but never abort uploads belonging to another object.
        for await (const page of paginateListMultipartUploads(
          { client },
          { Bucket: config.bucket, Prefix: input.key },
        )) {
          await Promise.all(
            (page.Uploads ?? []).flatMap((upload) =>
              upload.Key === input.key && upload.UploadId
                ? [abortMultipartUpload({ key: input.key, uploadId: upload.UploadId })]
                : [],
            ),
          );
        }
      }
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: input.key }));
    },
    async presignDownload(input) {
      const url = await getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: input.key,
        }),
        { expiresIn: input.expiresInSeconds },
      );
      return { url, expiresAt: expiresAt(input.expiresInSeconds) };
    },
    async downloadToFile(input) {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: input.key,
        }),
      );
      if (!response.Body) {
        throw new Error("The object is not in storage.");
      }
      const hash = createHash("sha256");
      let byteSize = 0;
      if (response.Body instanceof Readable) {
        const hasher = new Transform({
          transform(chunk: Buffer | Uint8Array, _encoding, callback) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            hash.update(buffer);
            byteSize += buffer.length;
            callback(null, buffer);
          },
        });
        await pipeline(response.Body, hasher, createWriteStream(input.filePath));
        return { byteSize, sha256: hash.digest("hex") };
      }
      const bytes = await response.Body.transformToByteArray();
      await writeFile(input.filePath, bytes);
      hash.update(bytes);
      return { byteSize: bytes.length, sha256: hash.digest("hex") };
    },
    async uploadFile(input) {
      const info = await stat(input.filePath);
      const hash = createHash("sha256");
      await pipeline(createReadStream(input.filePath), hash);
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: input.key,
          ContentType: input.contentType,
          Body: createReadStream(input.filePath),
          ContentLength: info.size,
        }),
      );
      return { byteSize: info.size, sha256: hash.digest("hex") };
    },
  };

  async function abortMultipartUpload(input: { key: string; uploadId: string }) {
    try {
      await client.send(
        new AbortMultipartUploadCommand({
          Bucket: config.bucket,
          Key: input.key,
          UploadId: input.uploadId,
        }),
      );
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "NoSuchUpload") {
        throw error;
      }
    }
  }
}
