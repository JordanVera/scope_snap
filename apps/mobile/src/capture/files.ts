import { Directory, File, Paths } from "expo-file-system";
import { createId } from "@scopesnap/domain";
import { isDocumentRelativePath } from "./decisions";

const savedMessage = "The capture was not saved on this phone.";

function fileExtension(uri: string, fallback: string): string {
  const clean = uri.split("?")[0] ?? uri;
  const dot = clean.lastIndexOf(".");
  const raw = dot >= 0 ? clean.slice(dot + 1).toLowerCase() : "";
  if (/^[a-z0-9]{1,5}$/.test(raw)) {
    return raw;
  }
  return fallback;
}

export function captureFile(relativePath: string): File {
  const parts = relativePath.split("/").filter((part) => part.length > 0);
  return new File(Paths.document, ...parts);
}

/**
 * Copy a camera or recorder cache file into the document directory.
 * A cache URI is never returned. A failed copy deletes the partial file.
 */
export async function commitCaptureFile(
  walkthroughId: string,
  cacheUri: string,
  fallbackExtension: string,
): Promise<string> {
  if (!cacheUri || isDocumentRelativePath(cacheUri)) {
    throw new Error(savedMessage);
  }
  const extension = fileExtension(cacheUri, fallbackExtension);
  const filename = `${createId()}.${extension}`;
  const relativePath = `walkthroughs/${walkthroughId}/${filename}`;
  if (!isDocumentRelativePath(relativePath)) {
    throw new Error(savedMessage);
  }

  const directory = new Directory(Paths.document, "walkthroughs", walkthroughId);
  const destination = new File(directory, filename);
  try {
    directory.create({ intermediates: true, idempotent: true });
    const source = new File(cacheUri);
    await source.copy(destination);
  } catch {
    if (destination.exists) {
      destination.delete();
    }
    throw new Error(savedMessage);
  }

  if (!destination.exists) {
    throw new Error(savedMessage);
  }
  return relativePath;
}

export function discardEvidenceCacheCopy(uri: string) {
  try {
    const cache = `${Paths.cache.uri.replace(/\/+$/, "")}/`;
    const relative = uri.startsWith(cache) ? uri.slice(cache.length) : "";
    if (!/^(?:Camera|ImagePicker|ImageManipulator)\/[a-z0-9._-]+\.[a-z0-9]+$/i.test(relative)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Managed cache files are also eligible for cleanup by the OS.
  }
}

export function deleteCommittedFile(relativePath: string): void {
  if (!isDocumentRelativePath(relativePath)) {
    return;
  }
  const file = captureFile(relativePath);
  if (file.exists) {
    file.delete();
  }
}

/** Download a gallery file into the walkthrough folder so Evidence can play it offline. */
export async function downloadCaptureFile(
  walkthroughId: string,
  itemId: string,
  url: string,
  extension: string,
): Promise<string> {
  const filename = `${itemId}.${extension}`;
  const relativePath = `walkthroughs/${walkthroughId}/${filename}`;
  if (!isDocumentRelativePath(relativePath)) {
    throw new Error(savedMessage);
  }
  const directory = new Directory(Paths.document, "walkthroughs", walkthroughId);
  const destination = new File(directory, filename);
  if (destination.exists && destination.size > 0) {
    return relativePath;
  }
  try {
    directory.create({ intermediates: true, idempotent: true });
    await File.downloadFileAsync(url, destination);
  } catch {
    if (destination.exists) {
      destination.delete();
    }
    throw new Error(savedMessage);
  }
  if (!destination.exists || destination.size < 1) {
    throw new Error(savedMessage);
  }
  return relativePath;
}
