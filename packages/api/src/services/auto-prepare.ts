export type AutoPrepareWalkthrough = {
  status: string;
  uploadsCompletedAt: Date | string | null;
};

export type AutoPrepareSnapshot = {
  walkthrough: AutoPrepareWalkthrough | null;
  triggerConfigured: boolean;
  pendingRunCount: number;
  proposedRoomCount: number;
  mediaFailed: boolean;
  audioReady: boolean;
  existingRunCount: number;
};

export type AutoPrepareDecision =
  | {
      status: "waiting";
      reason:
        | "missing_walkthrough"
        | "walkthrough_not_in_review"
        | "uploads_not_marked"
        | "media_failed"
        | "audio_not_ready";
    }
  | { status: "not_configured"; reason: "missing_trigger_secret" }
  | { status: "exists"; reason: "pending_run" | "run_already_exists" }
  | { status: "accept_leftover_rooms"; reason: "accepted_leftover_rooms" }
  | { status: "queue"; reason: "audio_ready" };

/** Pure start decision for the unattended pipeline. Side effects stay in autoPrepareScope. */
export function decideAutoPrepare(input: AutoPrepareSnapshot): AutoPrepareDecision {
  if (!input.walkthrough) {
    return { status: "waiting", reason: "missing_walkthrough" };
  }
  if (input.walkthrough.status !== "REVIEW") {
    return { status: "waiting", reason: "walkthrough_not_in_review" };
  }
  if (!input.walkthrough.uploadsCompletedAt) {
    return { status: "waiting", reason: "uploads_not_marked" };
  }
  if (!input.triggerConfigured) {
    return { status: "not_configured", reason: "missing_trigger_secret" };
  }
  if (input.pendingRunCount > 0) {
    return { status: "exists", reason: "pending_run" };
  }
  if (input.proposedRoomCount > 0) {
    return { status: "accept_leftover_rooms", reason: "accepted_leftover_rooms" };
  }
  if (input.mediaFailed) {
    return { status: "waiting", reason: "media_failed" };
  }
  if (!input.audioReady) {
    return { status: "waiting", reason: "audio_not_ready" };
  }
  if (input.existingRunCount > 0) {
    return { status: "exists", reason: "run_already_exists" };
  }
  return { status: "queue", reason: "audio_ready" };
}
