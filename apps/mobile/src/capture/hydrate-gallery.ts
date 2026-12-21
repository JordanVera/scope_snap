import type { ProjectGallery } from "@scopesnap/validators";
import { downloadCaptureFile } from "./files";
import {
  rememberServerPhoto,
  rememberServerSegment,
  rememberServerWalkthrough,
  walkthroughForProject,
} from "./repository";

type GalleryClient = {
  walkthroughs: {
    forProject: {
      query: (input: { id: string }) => Promise<ProjectGallery>;
    };
  };
};

function durationMsFromDetail(detail: string | null): number | null {
  const match = detail?.match(/^(\d+) seconds$/);
  return match ? Number(match[1]) * 1000 : null;
}

function extensionFor(kind: "video" | "voice" | "photo"): string {
  if (kind === "photo") return "jpg";
  if (kind === "voice") return "m4a";
  return "mp4";
}

function uploadsMarked(walkthrough: ProjectGallery["walkthroughs"][number]): boolean {
  if (walkthrough.status !== "review") {
    return false;
  }
  const media = walkthrough.items.filter(
    (item) => item.kind === "video" || item.kind === "voice" || item.kind === "photo",
  );
  return media.length > 0 && media.every((item) => Boolean(item.playbackUrl));
}

/** Copy a project's server gallery onto this phone so Evidence can show and play it. */
export async function hydrateProjectEvidence(
  client: GalleryClient,
  projectId: string,
): Promise<string | null> {
  const gallery = await client.walkthroughs.forProject.query({ id: projectId });
  for (const walkthrough of gallery.walkthroughs) {
    rememberServerWalkthrough({
      id: walkthrough.id,
      projectId,
      status: walkthrough.status,
      startedAt: walkthrough.startedAt,
      endedAt: walkthrough.endedAt,
      interrupted: walkthrough.interrupted,
      uploadsMarked: uploadsMarked(walkthrough),
    });
    for (const item of walkthrough.items) {
      if (item.kind !== "video" && item.kind !== "voice" && item.kind !== "photo") {
        continue;
      }
      if (!item.playbackUrl) {
        continue;
      }
      const relativePath = await downloadCaptureFile(
        walkthrough.id,
        item.id,
        item.playbackUrl,
        extensionFor(item.kind),
      );
      if (item.kind === "photo") {
        rememberServerPhoto({
          id: item.id,
          walkthroughId: walkthrough.id,
          relativePath,
          createdAt: item.createdAt,
        });
        continue;
      }
      rememberServerSegment({
        id: item.id,
        walkthroughId: walkthrough.id,
        kind: item.kind,
        relativePath,
        durationMs: durationMsFromDetail(item.detail),
        startedAt: item.createdAt,
      });
    }
  }
  return walkthroughForProject(projectId);
}
