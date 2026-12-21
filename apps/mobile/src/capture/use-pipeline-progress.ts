import type { PipelinePhase, ScopeReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { createMobileClient } from "@/lib/trpc";
import { pipelineSteps, visibleStep } from "./pipeline-steps";

type Client = ReturnType<typeof createMobileClient>;

const pollMs = 5000;
const stopPhases: readonly PipelinePhase[] = [
  "awaiting_rooms",
  "ready_for_review",
  "failed",
];
/** Phases where the person has nothing to do but wait. */
const busyPhases: readonly PipelinePhase[] = [
  "not_started",
  "preparing_media",
  "finding_rooms",
  "drafting_scope",
];

export type PipelineRead =
  | { kind: "loading" }
  | { kind: "waiting" }
  | { kind: "error" }
  | { kind: "ready"; review: ScopeReview };

export type PipelineProgressInput = {
  client: Client;
  walkthroughId: string;
  /** Change this to read again after the person confirms rooms. */
  pollKey: number;
  /** Poll only while the review shows progress. */
  enabled: boolean;
  onPhase: (phase: PipelinePhase) => void;
  remaining: number;
  saving: boolean;
  online: boolean;
  syncing: boolean;
  /** True once this session has handed evidence to the sync queue. */
  submitted: boolean;
  configurationError: string | null;
};

/**
 * Reads server pipeline progress and decides when the full-screen loader owns
 * the review. The loader releases when the person has something to do (rooms),
 * when the review is ready, or when the phone is offline.
 */
export function usePipelineProgress({
  client,
  walkthroughId,
  pollKey,
  enabled,
  onPhase,
  remaining,
  saving,
  online,
  syncing,
  submitted,
  configurationError,
}: PipelineProgressInput) {
  const [read, setRead] = useState<PipelineRead>({ kind: "loading" });
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const checkServer = enabled && online && !saving && remaining === 0;

  // A new poll key starts a fresh read, as a remount did before.
  useEffect(() => {
    setRead({ kind: "loading" });
  }, [pollKey]);

  useEffect(() => {
    if (!checkServer) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const run = async () => {
      let again = true;
      try {
        const review = await client.scope.review.query(
          { walkthroughId },
          { signal: controller.signal },
        );
        if (!active) return;
        setRead({ kind: "ready", review });
        onPhase(review.pipeline.phase);
        again = !stopPhases.includes(review.pipeline.phase);
      } catch (error) {
        if (!active) return;
        const code = error instanceof TRPCClientError ? error.data?.code : undefined;
        setRead(code === "NOT_FOUND" ? { kind: "waiting" } : { kind: "error" });
      }
      if (active && again) timer = setTimeout(run, pollMs);
    };
    void run();
    return () => {
      active = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [client, walkthroughId, pollKey, tick, checkServer, onPhase]);

  const retry = useCallback(async () => {
    setRetrying(true);
    setRetryFailed(false);
    try {
      await client.scope.retry.mutate({ walkthroughId });
      setTick((value) => value + 1);
    } catch {
      setRetryFailed(true);
    } finally {
      setRetrying(false);
    }
  }, [client, walkthroughId]);
  const refresh = useCallback(() => setTick((value) => value + 1), []);

  const review = checkServer && read.kind === "ready" ? read.review : null;
  const phase: PipelinePhase = review?.pipeline.phase ?? "not_started";
  const blocked =
    configurationError ??
    (review && !review.processingConfigured
      ? "Media processing is not configured."
      : null);
  const steps = useMemo(
    () =>
      pipelineSteps({
        remaining,
        saving,
        waitingForSync: !online || (remaining > 0 && !syncing) || read.kind === "waiting",
        phase,
        stages: review?.stages ?? [],
      }),
    [remaining, saving, online, syncing, read.kind, phase, review],
  );

  const handedOff = submitted && read.kind !== "ready" && read.kind !== "error";
  const uploading = (submitted || syncing) && remaining > 0;
  const serverBusy = review !== null && !blocked && busyPhases.includes(phase);
  const failed = review !== null && phase === "failed";
  // Saving is a short local write, so it holds the screen even when offline.
  const locked =
    enabled &&
    (saving ||
      (online &&
        !configurationError &&
        (uploading || (checkServer && handedOff) || serverBusy || failed)));

  return {
    read,
    review,
    phase,
    blocked,
    steps,
    checkServer,
    locked,
    current: locked ? visibleStep(steps) : null,
    retry,
    retrying,
    retryFailed,
    refresh,
  };
}

export type PipelineProgress = ReturnType<typeof usePipelineProgress>;
