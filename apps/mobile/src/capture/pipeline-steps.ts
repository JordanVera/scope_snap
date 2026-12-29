import type { RailStep } from "@scopesnap/ui-native";
import type { PipelinePhase, ScopeReview } from "@scopesnap/validators";

type Stage = ScopeReview["stages"][number];
const draftingStages = ["dimensions", "observe", "scope", "clarify", "gaps", "rates"] as const;

type Progress = {
  remaining: number;
  phase: PipelinePhase;
  stages: readonly Pick<Stage, "stage" | "status">[];
  saving?: boolean;
  waitingForSync?: boolean;
};

function draftingState(
  statuses: Map<Stage["stage"], Stage["status"]>,
  phase: PipelinePhase,
): RailStep["state"] {
  if (draftingStages.some((stage) => statuses.get(stage) === "failed") || phase === "failed") {
    return draftingStages.some((stage) => statuses.get(stage) === "failed") ? "failed" : "upcoming";
  }
  if (draftingStages.every((stage) => statuses.get(stage) === "succeeded")) {
    return "done";
  }
  if (draftingStages.some((stage) => statuses.get(stage) === "pending" || statuses.get(stage) === "succeeded")) {
    return "active";
  }
  return "upcoming";
}

export function pipelineSteps({
  remaining,
  phase,
  stages,
  saving,
  waitingForSync,
}: Progress): RailStep[] {
  const uploading = saving || remaining > 0 || waitingForSync;
  const statuses = new Map(stages.map(({ stage, status }) => [stage, status]));
  const ready =
    phase === "ready_for_review" ||
    (phase === "drafting_scope" &&
      statuses.get("checks") === "succeeded" &&
      draftingStages.every((stage) => statuses.get(stage) === "succeeded"));
  const count = `${remaining} ${remaining === 1 ? "item" : "items"} left to sync.`;
  const phone = saving
    ? "Saving files on this phone."
    : waitingForSync
      ? `Waiting to sync. ${remaining ? count : "Files stay on this phone."}`
      : count;
  const mediaFailed =
    phase === "failed" && stages.every((stage) => stage.status === "not_started");
  const started =
    !uploading && phase !== "not_started" && phase !== "preparing_media" && !mediaFailed;
  const transcribe = statuses.get("transcribe");
  const rooms = statuses.get("rooms");
  const checks = statuses.get("checks");
  const draft = draftingState(statuses, phase);
  const roomsFailed =
    rooms === "failed" ||
    (phase === "failed" && transcribe === "succeeded" && rooms !== "succeeded");
  const steps: RailStep[] = [
    {
      id: "upload",
      label: "Uploading",
      state: uploading ? (waitingForSync && !saving ? "waiting" : "active") : "done",
      ...(uploading
        ? { detail: `${phone} Processing starts once the server has the files.` }
        : {}),
    },
    {
      id: "media",
      label: "Preparing media",
      state: uploading
        ? "upcoming"
        : mediaFailed
          ? "failed"
          : phase === "not_started"
            ? "waiting"
            : phase === "preparing_media"
              ? "active"
              : "done",
      ...(!uploading && phase === "not_started"
        ? { detail: "Waiting for the server to start processing." }
        : {}),
      ...(!uploading && phase === "preparing_media"
        ? { detail: "Making thumbnails, audio and frames." }
        : {}),
    },
    {
      id: "transcribe",
      label: "Transcribing",
      state: !started
        ? "upcoming"
        : ready || transcribe === "succeeded"
          ? "done"
          : phase === "failed" && transcribe === "failed"
            ? "failed"
            : transcribe === "pending" || transcribe === "not_started" || !transcribe
              ? "active"
              : "upcoming",
      ...(!started
        ? {}
        : transcribe !== "succeeded" && phase !== "failed" && !ready
          ? { detail: "Turning what was said into text." }
          : {}),
    },
    {
      id: "rooms",
      label: "Finding rooms",
      state: !started
        ? "upcoming"
        : ready || rooms === "succeeded"
          ? "done"
          : roomsFailed
            ? "failed"
            : transcribe === "succeeded"
              ? "active"
              : "upcoming",
      ...(started && transcribe === "succeeded" && rooms !== "succeeded" && phase !== "failed" && !ready
        ? { detail: "Spotting the rooms and areas in your evidence." }
        : {}),
    },
    {
      id: "draft",
      label: "Drafting scope",
      state: !started
        ? "upcoming"
        : ready
          ? "done"
          : phase !== "failed" && draft === "upcoming" && rooms === "succeeded"
            ? "active"
            : draft,
      ...(started &&
      phase !== "failed" &&
      (draft === "active" || (draft === "upcoming" && rooms === "succeeded")) &&
      !ready
        ? { detail: "Identifying work, organizing scope, and pricing unmatched lines." }
        : {}),
    },
    {
      id: "checks",
      label: "Ready for review",
      state: !started
        ? "upcoming"
        : ready || checks === "succeeded"
          ? "done"
          : phase === "failed" && checks === "failed"
            ? "failed"
            : draft === "done"
              ? "active"
              : "upcoming",
      ...(started && draft === "done" && checks !== "succeeded" && !ready && phase !== "failed"
        ? { detail: "Running the final checks." }
        : {}),
    },
  ];
  return steps;
}

export type VisibleStep = {
  step: RailStep;
  index: number;
  total: number;
  completed: number;
};

/** The one step the full-screen loader shows: failed, then active, then waiting. */
export function visibleStep(steps: readonly RailStep[]): VisibleStep | null {
  let index = steps.findIndex((step) => step.state === "failed");
  if (index < 0) index = steps.findIndex((step) => step.state === "active");
  if (index < 0) index = steps.findIndex((step) => step.state === "waiting");
  if (index < 0) {
    const lastDone = steps.map((step) => step.state).lastIndexOf("done");
    index = lastDone < 0 ? 0 : lastDone;
  }
  const step = steps[index];
  if (!step) return null;
  return {
    step,
    index,
    total: steps.length,
    completed: steps.filter((item) => item.state === "done").length,
  };
}
