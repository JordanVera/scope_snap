import type { TimelineRow, WalkthroughView } from "./repository";

export type EvidenceItem = { id: string; kind: "photo" | "video" };
export type EvidenceGridItem = Omit<TimelineRow, "kind"> & EvidenceItem;

export function evidenceGridItems(rows: readonly TimelineRow[]): EvidenceGridItem[] {
  return rows
    .filter(
      (row): row is EvidenceGridItem => row.kind === "photo" || row.kind === "video",
    )
    .reverse();
}

export function selectedEvidence(
  items: readonly EvidenceGridItem[],
  selection: ReadonlySet<string>,
): EvidenceItem[] {
  return items
    .filter(({ id }) => selection.has(id))
    .map(({ id, kind }) => ({ id, kind }));
}

export function evidenceDuration(detail: string | null): string | null {
  const value = Number(detail?.match(/^(\d+) seconds?$/)?.[1]);
  if (!Number.isSafeInteger(value)) return null;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export function evidenceGridActions(
  visit: Pick<
    WalkthroughView,
    | "evidenceDraft"
    | "status"
    | "uploadsMarked"
    | "canRecord"
    | "canEditEstimate"
    | "evidenceRevision"
    | "processedEvidenceRevision"
    | "revisionSubmitRequested"
  >,
  mediaCount: number,
  pendingRemoval = false,
) {
  const draft =
    visit.evidenceDraft || (!visit.uploadsMarked && visit.status === "recording");
  const revised =
    visit.evidenceRevision > visit.processedEvidenceRevision || pendingRemoval;
  const waitingForRevision = visit.revisionSubmitRequested;
  const canAdd = draft && visit.canRecord;
  const canRemove = draft ? visit.canRecord : visit.canEditEstimate;
  const canSubmit =
    mediaCount > 0 &&
    !waitingForRevision &&
    (draft ? visit.canRecord : visit.uploadsMarked && revised && visit.canEditEstimate);
  return { draft, revised, waitingForRevision, canAdd, canRemove, canSubmit };
}
