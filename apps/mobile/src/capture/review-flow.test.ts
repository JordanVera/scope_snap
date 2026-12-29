import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  evidenceDuration,
  evidenceGridActions,
  evidenceGridItems,
  selectedEvidence,
} from "./evidence-grid-model";
import type { TimelineRow, WalkthroughView } from "./repository";

const dir = path.dirname(fileURLToPath(import.meta.url));

function source(name: string): string {
  return readFileSync(path.join(dir, name), "utf8");
}

describe("unattended review flow", () => {
  it("does not render room editing on review or the recorder", () => {
    const review = source("review-screen.tsx");
    const recorder = source("recorder.tsx");
    const tools = source("recorder-presenter.tsx");
    expect(review).not.toMatch(/RoomConfirmation|Save rooms/);
    expect(recorder).not.toMatch(/No room selected|Save rooms/);
    expect(tools).not.toMatch(/Room tool|onRoom|panel: "room"/);
    expect(review).toMatch(/Generate scope/);
    expect(review).toMatch(/ScopeApprovalList/);
  });
});

const draft = {
  evidenceDraft: true,
  status: "recording",
  uploadsMarked: false,
  canRecord: true,
  canEditEstimate: true,
  evidenceRevision: 0,
  processedEvidenceRevision: 0,
  revisionSubmitRequested: false,
} satisfies Partial<WalkthroughView>;

const submitted = {
  ...draft,
  evidenceDraft: false,
  status: "review",
  uploadsMarked: true,
} satisfies Partial<WalkthroughView>;

function row(
  id: string,
  kind: TimelineRow["kind"],
  detail: string | null = null,
): TimelineRow {
  return {
    id,
    kind,
    detail,
    createdAt: "2026-12-22T00:00:00Z",
    relativePath: null,
    syncStatus: "local_only",
    syncError: null,
  };
}

describe("iOS Evidence", () => {
  it("shows picked photos and saved videos together, newest first, and selects a mixed batch", () => {
    const items = evidenceGridItems([
      row("picked-photo", "photo"),
      row("voice", "voice"),
      row("recorded-video", "video", "65 seconds"),
      row("note", "note"),
    ]);

    expect(items.map(({ id }) => id)).toEqual(["recorded-video", "picked-photo"]);
    expect(evidenceDuration(items[0]?.detail ?? null)).toBe("1:05");
    expect(evidenceDuration("duration unavailable")).toBeNull();
    expect(
      selectedEvidence(items, new Set(["picked-photo", "recorded-video", "voice"])),
    ).toEqual([
      { id: "recorded-video", kind: "video" },
      { id: "picked-photo", kind: "photo" },
    ]);
  });

  it("enables the first submission only when an authorized draft has evidence", () => {
    expect(evidenceGridActions(draft, 0)).toMatchObject({
      canAdd: true,
      canSubmit: false,
    });
    expect(evidenceGridActions(draft, 1)).toMatchObject({
      canAdd: true,
      canRemove: true,
      canSubmit: true,
    });
    expect(evidenceGridActions({ ...draft, canRecord: false }, 1)).toMatchObject({
      canAdd: false,
      canRemove: false,
      canSubmit: false,
    });
  });

  it("queues a revision after a removal for editors, unless already queued or empty", () => {
    expect(evidenceGridActions(submitted, 2)).toMatchObject({
      canAdd: false,
      canRemove: true,
      canSubmit: false,
      revised: false,
    });
    expect(evidenceGridActions(submitted, 2, true)).toMatchObject({
      revised: true,
      canSubmit: true,
    });
    expect(evidenceGridActions({ ...submitted, evidenceRevision: 1 }, 2).canSubmit).toBe(
      true,
    );
    expect(evidenceGridActions({ ...submitted, evidenceRevision: 1 }, 0).canSubmit).toBe(
      false,
    );
    expect(
      evidenceGridActions({ ...submitted, canEditEstimate: false }, 2, true),
    ).toMatchObject({
      canRemove: false,
      canSubmit: false,
    });
    expect(
      evidenceGridActions({ ...submitted, revisionSubmitRequested: true }, 2, true)
        .canSubmit,
    ).toBe(false);
  });

  it("wires persistent import, video return and current-only results into the iOS review", () => {
    const review = source("evidence-review.tsx");
    const hook = source("use-evidence.ts");
    const recorder = source("recorder.tsx");
    const route = source("../app/walkthrough/[walkthroughId].tsx");

    expect(source("review-screen.tsx")).toMatch(
      /if \(ios\)[\s\S]*<IPhoneEvidenceReview[\s\S]*<ActiveReview/,
    );
    expect(review).toMatch(/persistent: true/);
    expect(review).not.toMatch(/End walkthrough|Generate scope/);
    expect(source("evidence-grid.tsx")).toMatch(/numColumns=\{3\}[\s\S]*label="Submit"/);
    expect(review).toMatch(/params: \{ walkthroughId, evidence: "1" \}/);
    expect(route).toMatch(/Platform\.OS === "ios" && evidence === "1"/);
    expect(recorder).toMatch(/await saveVideoSegment[\s\S]+setReturnAfterSave\(true\)/);
    expect(hook).toMatch(
      /if \(persistent\) \{[\s\S]+await saveLibraryEvidence\(walkthroughId, file\)/,
    );
    expect(hook).toMatch(
      /submitting\.current \|\| pickerPending\.current \|\| removingBatch\.current/,
    );
    expect(review).toMatch(/serverCurrent && pipeline\.phase === "ready_for_review"/);
    expect(review).toMatch(/lead=\{[\s\S]*<ScopeApprovalList/);
    expect(review).not.toMatch(/openResults|Review scope and estimate|Scope review/);
    expect(source("priced-review.tsx")).toMatch(/OverflowMenu/);
    expect(source("priced-review.tsx")).not.toMatch(/Needs review/);
    expect(source("priced-review.tsx")).not.toMatch(
      /label="Remove line"\s+variant="secondary"/,
    );
    expect(source("priced-review.tsx")).toMatch(/<ConfirmDialog[\s\S]*label="Remove line"/);
    expect(source("priced-review.tsx")).toMatch(/Quantity missing/);
  });
});
