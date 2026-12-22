export type CompletedPart = {
  partNumber: number;
  etag: string;
};

export type SignedTarget = {
  url: string;
  expiresAt: string;
};

export type StorageClient = {
  /** `fake` is the in-memory test double. The app never uses it as a successful upload. */
  readonly name: "r2" | "fake";
  createMultipartUpload(input: {
    key: string;
    contentType: string;
  }): Promise<{ uploadId: string }>;
  presignUploadPart(input: {
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<SignedTarget>;
  completeMultipartUpload(input: {
    key: string;
    uploadId: string;
    parts: CompletedPart[];
  }): Promise<{ etag: string }>;
  abortMultipartUpload(input: { key: string; uploadId: string }): Promise<void>;
  /** Remove bytes and optionally all incomplete multipart uploads for this exact key. */
  purgeObject(input: { key: string; multipart: boolean }): Promise<void>;
  presignDownload(input: {
    key: string;
    expiresInSeconds: number;
  }): Promise<SignedTarget>;
  downloadToFile(input: {
    key: string;
    filePath: string;
  }): Promise<{ byteSize: number; sha256: string }>;
  uploadFile(input: {
    key: string;
    contentType: string;
    filePath: string;
  }): Promise<{ byteSize: number; sha256: string }>;
};
