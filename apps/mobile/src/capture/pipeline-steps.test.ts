import { expect, it } from "vitest";
import { pipelineSteps, visibleStep } from "./pipeline-steps";

it("puts phone uploads ahead of even a completed server run", () => {
  const steps = pipelineSteps({ remaining: 3, phase: "ready_for_review", stages: [] });
  expect(steps[0]).toMatchObject({
    label: "Uploading",
    state: "active",
    detail: expect.stringContaining("3 items"),
  });
  expect(steps.slice(1).every((step) => step.state === "upcoming")).toBe(true);
});

it("shows drafting as one step after rooms, not four serial labels", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "drafting_scope",
    stages: [
      { stage: "transcribe", status: "succeeded" },
      { stage: "rooms", status: "succeeded" },
      { stage: "observe", status: "pending" },
      { stage: "scope", status: "pending" },
      { stage: "clarify", status: "pending" },
      { stage: "gaps", status: "pending" },
    ],
  });
  expect(steps.map((step) => step.label)).toEqual([
    "Uploading",
    "Preparing media",
    "Transcribing",
    "Finding rooms",
    "Drafting scope",
    "Ready for review",
  ]);
  expect(steps.filter((step) => step.state === "active")).toEqual([
    expect.objectContaining({ label: "Drafting scope" }),
  ]);
  expect(steps.some((step) => step.label === "Confirm rooms")).toBe(false);
});

it("marks preparing media failed when no AI stage has started", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "failed",
    stages: [],
  });
  expect(steps[1]).toMatchObject({ label: "Preparing media", state: "failed" });
  expect(steps.slice(2).every((step) => step.state === "upcoming")).toBe(true);
});

it("marks the failed drafting step and leaves later stages upcoming", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "failed",
    stages: [
      { stage: "transcribe", status: "succeeded" },
      { stage: "rooms", status: "succeeded" },
      { stage: "observe", status: "succeeded" },
      { stage: "scope", status: "failed" },
    ],
  });
  expect(steps[4]).toMatchObject({ label: "Drafting scope", state: "failed" });
  expect(steps[5]?.state).toBe("upcoming");
});

it("advances a photo-only visit through transcribe and rooms with no confirm step", () => {
  const transcribing = pipelineSteps({
    remaining: 0,
    phase: "finding_rooms",
    stages: [{ stage: "transcribe", status: "succeeded" }],
  });
  expect(transcribing.map((step) => step.label)).toEqual([
    "Uploading",
    "Preparing media",
    "Transcribing",
    "Finding rooms",
    "Drafting scope",
    "Ready for review",
  ]);
  expect(transcribing[2]).toMatchObject({ label: "Transcribing", state: "done" });
  expect(transcribing[3]).toMatchObject({ label: "Finding rooms", state: "active" });
  expect(transcribing.some((step) => step.label === "Confirm rooms")).toBe(false);
});

it("completes the rail when checks succeed", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "ready_for_review",
    stages: [{ stage: "checks", status: "succeeded" }],
  });
  expect(steps.every((step) => step.state === "done")).toBe(true);
});

it("does not show server progress when waiting for sync", () => {
  const steps = pipelineSteps({
    remaining: 1,
    phase: "preparing_media",
    stages: [],
    waitingForSync: true,
  });
  expect(steps[0]?.state).toBe("waiting");
  expect(steps[1]?.state).toBe("upcoming");
});

it("shows one step at a time, with uploads ahead of server stages", () => {
  const uploading = visibleStep(
    pipelineSteps({ remaining: 2, phase: "ready_for_review", stages: [] }),
  );
  expect(uploading).toMatchObject({
    index: 0,
    completed: 0,
    step: { label: "Uploading" },
  });

  const drafting = visibleStep(
    pipelineSteps({
      remaining: 0,
      phase: "drafting_scope",
      stages: [
        { stage: "transcribe", status: "succeeded" },
        { stage: "rooms", status: "succeeded" },
        { stage: "observe", status: "pending" },
      ],
    }),
  );
  expect(drafting).toMatchObject({
    index: 4,
    total: 6,
    completed: 4,
    step: { label: "Drafting scope", state: "active" },
  });
});

it("marks Finding rooms failed when visual media stops after transcription", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "failed",
    stages: [{ stage: "transcribe", status: "succeeded" }],
  });
  expect(steps[3]).toMatchObject({ label: "Finding rooms", state: "failed" });
  expect(steps[4]?.state).toBe("upcoming");
});

it("keeps a failed step in view and falls back to the last finished step", () => {
  const failed = visibleStep(
    pipelineSteps({
      remaining: 0,
      phase: "failed",
      stages: [
        { stage: "transcribe", status: "succeeded" },
        { stage: "rooms", status: "failed" },
      ],
    }),
  );
  expect(failed?.step).toMatchObject({ label: "Finding rooms", state: "failed" });

  const finished = visibleStep(
    pipelineSteps({ remaining: 0, phase: "ready_for_review", stages: [] }),
  );
  expect(finished?.step.label).toBe("Ready for review");
  expect(visibleStep([])).toBeNull();
});
