import type { ProjectGallery } from "@scopesnap/validators";
import { deleteCommittedFile, downloadCaptureFile } from "./files";
import { acknowledgeEvidenceRemovals, isAcknowledgedEvidenceRemoval, isRemovedEvidence } from "./evidence-removal";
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
  return walkthrough.status === "review" && walkthrough.uploadsCompletedAt !== null;
}

/** Copy a project's server gallery onto this phone so Evidence can show and play it. */
export async function hydrateProjectEvidence(
  client: GalleryClient,
  projectId: string,
  isCurrentCompany: () => boolean = () => true,
): Promise<string | null> {
  const gallery = await client.walkthroughs.forProject.query({ id: projectId });
  for (const walkthrough of gallery.walkthroughs) {
    if (!isCurrentCompany()) return null;
    rememberServerWalkthrough({
      id: walkthrough.id,
      projectId,
      status: walkthrough.status,
      startedAt: walkthrough.startedAt,
      endedAt: walkthrough.endedAt,
      interrupted: walkthrough.interrupted,
      uploadsMarked: uploadsMarked(walkthrough),
    });
    acknowledgeEvidenceRemovals(
      walkthrough.id,
      walkthrough.deletedEvidence ?? [],
      walkthrough.evidenceRevision ?? 0,
      walkthrough.processedEvidenceRevision ?? 0,
    );
  }
  // Apply every deletion before fetching bytes: one expired URL must not
  // postpone tombstones for another walkthrough in the same project.
  for (const walkthrough of gallery.walkthroughs) {
    for (const item of walkthrough.items) {
      if (!isCurrentCompany()) return null;
      if (item.kind !== "video" && item.kind !== "voice" && item.kind !== "photo") {
        continue;
      }
      if (!item.playbackUrl || isRemovedEvidence(walkthrough.id, item.id)) {
        continue;
      }
      const relativePath = await downloadCaptureFile(
        walkthrough.id,
        item.id,
        item.playbackUrl,
        extensionFor(item.kind),
      ).catch(() => null);
      if (!relativePath) continue;
      if (!isCurrentCompany()) return null;
      if (isRemovedEvidence(walkthrough.id, item.id)) {
        // A server-confirmed removal may have arrived while this stale gallery was downloading.
        // The local removal queue still owns the original path until it is acknowledged.
        if (isAcknowledgedEvidenceRemoval(walkthrough.id, item.id)) deleteCommittedFile(relativePath);
        continue;
      }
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
