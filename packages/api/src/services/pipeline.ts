import type { AiStageName } from "@scopesnap/ai";
import type { PipelinePhase } from "@scopesnap/validators";

type StageStatus = "pending" | "succeeded" | "failed" | "not_started";

export type PipelineInput = {
  /** Media processing has not finished for every file on the visit. */
  mediaPending: boolean;
  /** Latest status of each stage across generations. */
  stages: Partial<Record<AiStageName, StageStatus>>;
  run: { status: "pending" | "succeeded" | "failed" } | null;
  roomsState: "none" | "awaiting_confirmation" | "confirmed";
};

const labels: Record<PipelinePhase, string> = {
  preparing_media: "Preparing media",
  finding_rooms: "Finding rooms",
  awaiting_rooms: "Confirm rooms",
  drafting_scope: "Drafting scope",
  ready_for_review: "Ready to review",
  failed: "Needs a retry",
  not_started: "Waiting to start",
};

/**
 * One named phase for the whole capture-to-scope pipeline. It is read from stored state and does
 * not report a percentage.
 */
export function derivePipeline(input: PipelineInput): { phase: PipelinePhase; label: string } {
  const phase = ((): PipelinePhase => {
    if (input.roomsState === "awaiting_confirmation") {
      return "awaiting_rooms";
    }
    if (input.run?.status === "failed") {
      return "failed";
    }
    if (!input.run) {
      return input.mediaPending ? "preparing_media" : "not_started";
    }
    if (input.run.status === "pending") {
      const early = input.stages.transcribe !== "succeeded" || input.stages.rooms !== "succeeded";
      return early && input.roomsState !== "confirmed" ? "finding_rooms" : "drafting_scope";
    }
    return input.stages.checks === "succeeded" ? "ready_for_review" : "drafting_scope";
  })();
  return { phase, label: labels[phase] };
}
