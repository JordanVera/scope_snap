import { createR2Client, readStorageConfig } from "./r2";
import { StorageNotConfiguredError } from "./limits";
import type { StorageClient } from "./types";

let testClient: StorageClient | null = null;

/** Tests inject the in-memory fake here. Production leaves this unset. */
export function setStorageClientForTests(client: StorageClient | null): void {
  testClient = client;
}

export function getStorageClient(): StorageClient {
  if (testClient) {
    return testClient;
  }
  const config = readStorageConfig(process.env);
  if (!config) {
    throw new StorageNotConfiguredError();
  }
  return createR2Client(config);
}
