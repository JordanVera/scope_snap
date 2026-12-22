import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { StorageClient } from "./types";

type StoredObject = {
  contentType: string;
  body: Buffer;
};

type OpenUpload = {
  key: string;
  contentType: string;
  parts: Map<number, Buffer>;
};

/**
 * In-memory stand-in for tests. `name` is `fake` so a caller cannot treat it as R2.
 * The running app does not construct this.
 */
export function createFakeStorage(): StorageClient {
  const objects = new Map<string, StoredObject>();
  const uploads = new Map<string, OpenUpload>();
  let uploadSequence = 0;

  return {
    name: "fake",
    async createMultipartUpload(input) {
      uploadSequence += 1;
      const uploadId = `fake-upload-${uploadSequence}`;
      uploads.set(uploadId, {
        key: input.key,
        contentType: input.contentType,
        parts: new Map(),
      });
      return { uploadId };
    },
    async presignUploadPart(input) {
      const upload = uploads.get(input.uploadId);
      if (!upload || upload.key !== input.key) {
        throw new Error("The upload is not open.");
      }
      const expiresAt = new Date(
        Date.now() + input.expiresInSeconds * 1000,
      ).toISOString();
      const url = `https://fake-storage.test/${encodeURIComponent(input.key)}?uploadId=${input.uploadId}&part=${input.partNumber}&exp=${encodeURIComponent(expiresAt)}`;
      return { url, expiresAt };
    },
    async completeMultipartUpload(input) {
      const upload = uploads.get(input.uploadId);
      if (!upload || upload.key !== input.key) {
        throw new Error("The upload is not open.");
      }
      const ordered = [...input.parts].sort(
        (left, right) => left.partNumber - right.partNumber,
      );
      const chunks: Buffer[] = [];
      for (const part of ordered) {
        const body = upload.parts.get(part.partNumber) ?? Buffer.alloc(0);
        chunks.push(body);
      }
      objects.set(upload.key, {
        contentType: upload.contentType,
        body: Buffer.concat(chunks),
      });
      uploads.delete(input.uploadId);
      return { etag: `"fake-${ordered.length}"` };
    },
    async abortMultipartUpload(input) {
      const upload = uploads.get(input.uploadId);
      if (upload && upload.key === input.key) {
        uploads.delete(input.uploadId);
      }
    },
    async purgeObject(input) {
      if (input.multipart) {
        for (const [uploadId, upload] of uploads) {
          if (upload.key === input.key) {
            uploads.delete(uploadId);
          }
        }
      }
      objects.delete(input.key);
    },
    async presignDownload(input) {
      if (!objects.has(input.key)) {
        throw new Error("The object is not in storage.");
      }
      const expiresAt = new Date(
        Date.now() + input.expiresInSeconds * 1000,
      ).toISOString();
      const url = `https://fake-storage.test/${encodeURIComponent(input.key)}?exp=${encodeURIComponent(expiresAt)}`;
      return { url, expiresAt };
    },
    async downloadToFile(input) {
      const object = objects.get(input.key);
      if (!object) {
        throw new Error("The object is not in storage.");
      }
      await writeFile(input.filePath, object.body);
      return {
        byteSize: object.body.length,
        sha256: createHash("sha256").update(object.body).digest("hex"),
      };
    },
    async uploadFile(input) {
      const body = await readFile(input.filePath);
      objects.set(input.key, { contentType: input.contentType, body });
      return {
        byteSize: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      };
    },
  };
}
