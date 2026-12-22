import {
  AbortMultipartUploadCommand,
  DeleteObjectCommand,
  ListMultipartUploadsCommand,
} from "@aws-sdk/client-s3";
import { expect, it, vi } from "vitest";
import { createR2Client } from "./r2";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const sdk = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  return {
    ...sdk,
    S3Client: class {
      send = send;
    },
  };
});

it("aborts all multipart uploads of the exact key and deletes the R2 object", async () => {
  send.mockReset();
  const key = "originals/retired";
  send.mockImplementation(async (command: unknown) => {
    if (command instanceof ListMultipartUploadsCommand) {
      expect(command.input.Prefix).toBe(key);
      if (command.input.UploadIdMarker) {
        return { Uploads: [{ Key: key, UploadId: "second" }] };
      }
      return {
        IsTruncated: true,
        NextKeyMarker: key,
        NextUploadIdMarker: "first",
        Uploads: [
          { Key: key, UploadId: "first" },
          { Key: `${key}-other`, UploadId: "ignore" },
        ],
      };
    }
    if (
      command instanceof AbortMultipartUploadCommand &&
      command.input.UploadId === "first"
    ) {
      throw Object.assign(new Error("Already gone"), { name: "NoSuchUpload" });
    }
    return {};
  });
  const storage = createR2Client({
    endpoint: "https://r2.test",
    bucket: "test",
    accessKeyId: "example",
    secretAccessKey: "example",
  });

  await storage.purgeObject({ key, multipart: true });

  const commands = send.mock.calls.map(([command]) => command as unknown);
  expect(
    commands
      .filter((command) => command instanceof AbortMultipartUploadCommand)
      .map(({ input }) => [input.Key, input.UploadId]),
  ).toEqual([
    [key, "first"],
    [key, "second"],
  ]);
  expect(commands.at(-1)).toBeInstanceOf(DeleteObjectCommand);
  expect(commands.at(-1)).toMatchObject({ input: { Bucket: "test", Key: key } });
});
