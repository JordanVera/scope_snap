import type { ImagePickerAsset } from "expo-image-picker";
import { savePhoto, saveVideoSegment } from "./repository";

export type LibraryEvidence = { uri: string; size: number } & (
  { kind: "photo" } | { kind: "video"; durationMs: number }
);

/** The native picker reads duration from the video file, in milliseconds. */
export function inspectEvidence(
  asset: Pick<ImagePickerAsset, "uri" | "type" | "mimeType" | "duration">,
  size: number,
): LibraryEvidence | string {
  const { uri, type, mimeType, duration } = asset;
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
  return `Unsupported format (${mimeType || "unknown"}). Choose a JPEG or MP4.`;
}

export async function pickEvidence() {
  const picker = await import("expo-image-picker");
  const { File } = await import("expo-file-system");
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    selectionLimit: 0,
    preferredAssetRepresentationMode:
      picker.UIImagePickerPreferredAssetRepresentationMode.Current,
    videoExportPreset: picker.VideoExportPreset.Passthrough,
    quality: 1,
  });
  const files: LibraryEvidence[] = [];
  const errors: string[] = [];
  for (const asset of result.assets ?? []) {
    try {
      const file = inspectEvidence(asset, new File(asset.uri).size);
      if (typeof file === "string") errors.push(file);
      else files.push(file);
    } catch {
      errors.push("The file could not be opened on this phone.");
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
