import type { ImagePickerAsset } from "expo-image-picker";
import { discardEvidenceCacheCopy } from "./files";
import { savePhoto, saveVideoSegment } from "./repository";

export type LibraryEvidence = { uri: string; size: number } & (
  { kind: "photo" } | { kind: "video"; durationMs: number }
);

function libraryMime(
  asset: Pick<ImagePickerAsset, "type" | "mimeType" | "uri">,
): string | null {
  const mime = asset.mimeType?.toLowerCase() ?? "";
  if (mime === "image/jpg") return "image/jpeg";
  if (mime) return mime;
  if (asset.type === "image") return "image/jpeg";
  if (asset.type === "video") return "video/mp4";
  return null;
}

/** The native picker reads duration from the video file, in milliseconds. */
export function inspectEvidence(
  asset: Pick<ImagePickerAsset, "uri" | "type" | "mimeType" | "duration">,
  size: number,
): LibraryEvidence | string {
  const { uri, type, duration } = asset;
  const mimeType = libraryMime(asset);
  if (!Number.isSafeInteger(size) || size <= 0)
    return "The file is empty or unavailable.";
  if (type === "image" && mimeType === "image/jpeg") {
    if (size > 30 * 1024 ** 2) return "The photo exceeds 30 MiB.";
    return { kind: "photo", uri, size };
  }
  if (type === "video" && mimeType === "video/mp4") {
    if (size > 1024 ** 3) return "The video exceeds 1 GiB.";
    if (
      !duration ||
      !Number.isSafeInteger(Math.round(duration)) ||
      Math.round(duration) < 1
    ) {
      return "The video duration could not be read.";
    }
    return { kind: "video", uri, size, durationMs: Math.round(duration) };
  }
  return `Unsupported format (${asset.mimeType || "unknown"}). Choose a photo or video from the library.`;
}

export async function pickEvidence({ normalizePhotos = false } = {}) {
  const picker = await import("expo-image-picker");
  const { File } = await import("expo-file-system");
  const permission = await picker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return { files: [], errors: ["Photo library access is needed to add evidence."] };
  }
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    selectionLimit: 0,
    // Use iOS's compatible picker representation and export videos as MP4.
    preferredAssetRepresentationMode:
      picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    videoExportPreset: picker.VideoExportPreset.HighestQuality,
    quality: 1,
  });
  const files: LibraryEvidence[] = [];
  const errors: string[] = [];
  for (const asset of result.assets ?? []) {
    let uri = asset.uri;
    try {
      let mimeType = asset.mimeType;
      // PHPicker can still return HEIC, PNG, or another native photo format
      // in compatible mode. Keep the existing JPEG upload contract.
      if (normalizePhotos && asset.type === "image" && libraryMime(asset) !== "image/jpeg") {
        const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
        const context = ImageManipulator.manipulate(uri);
        const image = await context.renderAsync();
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
        uri = saved.uri;
        mimeType = "image/jpeg";
        discardEvidenceCacheCopy(asset.uri);
      }
      const file = inspectEvidence({ ...asset, uri, mimeType }, new File(uri).size);
      if (typeof file === "string") {
        errors.push(file);
        if (normalizePhotos) discardEvidenceCacheCopy(uri);
      } else {
        files.push(file);
      }
    } catch {
      errors.push("The file could not be opened on this phone.");
      if (normalizePhotos) discardEvidenceCacheCopy(uri);
    }
  }
  return { files, errors };
}

export function saveLibraryEvidence(walkthroughId: string, file: LibraryEvidence) {
  if (file.kind === "photo") return savePhoto(walkthroughId, file.uri);
  return saveVideoSegment({
    walkthroughId,
    cacheUri: file.uri,
    startedAt: new Date().toISOString(),
    durationMs: file.durationMs,
    bookmarks: [],
  });
}
