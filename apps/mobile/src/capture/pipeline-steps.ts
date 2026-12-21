import type { RailStep } from "@scopesnap/ui-native";
import type { PipelinePhase, ScopeReview } from "@scopesnap/validators";

type Stage = ScopeReview["stages"][number];
const labels = {
  transcribe: "Transcribing",
  rooms: "Finding rooms",
  observe: "Identifying work",
  scope: "Organizing scope",
  clarify: "Preparing questions",
  gaps: "Finding gaps",
  checks: "Ready for review",
} satisfies Record<Stage["stage"], string>;

const captions = {
  transcribe: "Turning what was said into text.",
  rooms: "Spotting the rooms and areas in your evidence.",
  observe: "Picking out the work that needs doing.",
  scope: "Grouping that work into a scope.",
  clarify: "Drafting questions about anything unclear.",
  gaps: "Checking for anything missing.",
  checks: "Running the final checks.",
} satisfies Record<Stage["stage"], string>;

type Progress = {
  remaining: number;
  phase: PipelinePhase;
  stages: readonly Pick<Stage, "stage" | "status">[];
  saving?: boolean;
  waitingForSync?: boolean;
};

export function pipelineSteps({
  remaining,
  phase,
  stages,
  saving,
  waitingForSync,
}: Progress): RailStep[] {
  const uploading = saving || remaining > 0 || waitingForSync;
  const statuses = new Map(stages.map(({ stage, status }) => [stage, status]));
  const order = Object.keys(labels) as Stage["stage"][];
  const failed = order.find((name) => statuses.get(name) === "failed");
  const pending = order.find((name) => statuses.get(name) === "pending");
  const ready =
    phase === "ready_for_review" ||
    (phase === "drafting_scope" &&
      statuses.get("checks") === "succeeded" &&
      !pending &&
      !failed);
  const count = `${remaining} ${remaining === 1 ? "item" : "items"} left to sync.`;
  const phone = saving
    ? "Saving files on this phone."
    : waitingForSync
      ? `Waiting to sync. ${remaining ? count : "Files stay on this phone."}`
      : count;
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
  ];
  for (const name of order) {
    let state: RailStep["state"] = "upcoming";
    if (!uploading && phase !== "not_started" && phase !== "preparing_media") {
      if (phase === "awaiting_rooms") {
        if (name === "transcribe" || name === "rooms") state = "done";
      } else if (ready) {
        state = "done";
      } else if (phase === "failed" && name === failed) {
        state = "failed";
      } else if (name === pending && phase !== "failed") {
        state = "active";
      } else if (statuses.get(name) === "succeeded") {
        state = "done";
      }
    }
    steps.push({
      id: name,
      label: labels[name],
      state,
      ...(state === "active" ? { detail: captions[name] } : {}),
    });
    if (!uploading && name === "rooms" && phase === "awaiting_rooms") {
      steps.push({ id: "confirm", label: "Confirm rooms", state: "waiting" });
    }
  }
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
