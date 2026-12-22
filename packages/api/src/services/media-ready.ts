export type MediaJobSnapshot = {
  kind: string;
  parentAssetId: string | null;
  jobs: readonly { stage: string; status: string }[];
};

function originals(assets: readonly MediaJobSnapshot[]): MediaJobSnapshot[] {
  return assets.filter((asset) => asset.parentAssetId === null);
}

function jobSucceeded(asset: MediaJobSnapshot, stage: string): boolean {
  return asset.jobs.some((job) => job.stage === stage && job.status === "SUCCEEDED");
}

function jobFailed(asset: MediaJobSnapshot, stage: string): boolean {
  return asset.jobs.some((job) => job.stage === stage && job.status === "FAILED");
}

/** Transcription can start once every video has extracted audio and every voice note has been probed. */
export function visitAudioReady(assets: readonly MediaJobSnapshot[]): boolean {
  for (const asset of originals(assets)) {
    if (asset.kind === "VIDEO" && !jobSucceeded(asset, "AUDIO")) {
      return false;
    }
    if (asset.kind === "VOICE" && !jobSucceeded(asset, "PROBE")) {
      return false;
    }
  }
  return true;
}

export function visitAudioFailed(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets).some(
    (asset) =>
      (asset.kind === "VIDEO" && jobFailed(asset, "AUDIO")) ||
      (asset.kind === "VOICE" && jobFailed(asset, "PROBE")),
  );
}

/** Any original file whose processing checkpoint failed. Later stages cannot start. */
export function visitMediaFailed(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets).some((asset) => asset.jobs.some((job) => job.status === "FAILED"));
}

/** Room detection needs bookmark frames from every video. A visit with no video is ready. */
export function visitFramesReady(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets)
    .filter((asset) => asset.kind === "VIDEO")
    .every((asset) => jobSucceeded(asset, "FRAMES"));
}

export function visitFramesFailed(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets).some((asset) => asset.kind === "VIDEO" && jobFailed(asset, "FRAMES"));
}

/** Room detection needs sampled video frames and processed photos. */
export function visitVisualReady(assets: readonly MediaJobSnapshot[]): boolean {
  return visitFramesReady(assets) && visitPhotosReady(assets);
}

export function visitVisualFailed(assets: readonly MediaJobSnapshot[]): boolean {
  return visitFramesFailed(assets) || visitPhotosFailed(assets);
}

/** Observation needs photo probe and thumbnail jobs. A visit with no photos is ready. */
export function visitPhotosReady(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets)
    .filter((asset) => asset.kind === "PHOTO")
    .every((asset) => jobSucceeded(asset, "PROBE") && jobSucceeded(asset, "THUMBNAIL"));
}

export function visitPhotosFailed(assets: readonly MediaJobSnapshot[]): boolean {
  return originals(assets).some(
    (asset) => asset.kind === "PHOTO" && (jobFailed(asset, "PROBE") || jobFailed(asset, "THUMBNAIL")),
  );
}
