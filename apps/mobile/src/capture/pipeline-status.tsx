import { Banner, Button, Card, SectionHeader, StepRail } from "@scopesnap/ui-native";
import type { PipelinePhase, ScopeReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { pipelineSteps } from "./pipeline-steps";

type Client = ReturnType<typeof createMobileClient>;

const pollMs = 5000;
const stopPhases: readonly PipelinePhase[] = [
  "awaiting_rooms",
  "ready_for_review",
  "failed",
];

type Read =
  | { kind: "loading" }
  | { kind: "waiting" }
  | { kind: "error" }
  | { kind: "ready"; review: ScopeReview };

export function PipelineStatus({
  client,
  walkthroughId,
  pollKey,
  onPhase,
  showingScope,
  remaining,
  saving,
  online,
  syncing,
  configurationError,
}: {
  client: Client;
  walkthroughId: string;
  /** Change this to read again after the person confirms rooms. */
  pollKey: number;
  onPhase: (phase: PipelinePhase) => void;
  showingScope: boolean;
  remaining: number;
  saving: boolean;
  online: boolean;
  syncing: boolean;
  configurationError: string | null;
}) {
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const checkServer = online && !saving && remaining === 0;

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

  if (checkServer && read.kind === "error") {
    return (
      <Banner
        title="Could not check progress"
        tone="warning"
        detail="Your capture is safe. Check your connection."
        action={
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => setTick((value) => value + 1)}
          />
        }
      />
    );
  }

  const review = checkServer && read.kind === "ready" ? read.review : null;
  if (checkServer && read.kind === "loading" && !configurationError) {
    return <SectionHeader title="Checking progress" />;
  }
  const phase = review?.pipeline.phase ?? "not_started";
  const steps = pipelineSteps({
    remaining,
    saving,
    waitingForSync: !online || (remaining > 0 && !syncing) || read.kind === "waiting",
    phase,
    stages: review?.stages ?? [],
  });
  const blocked =
    configurationError ??
    (review && !review.processingConfigured
      ? "Media processing is not configured."
      : null);
  const paused = phase === "awaiting_rooms";
  const complete = phase === "ready_for_review";
  // ScopeApprovalList carries its own sample and configuration banners.
  if (complete && showingScope) return null;

  return (
    <View className="gap-3">
      {!paused && (review?.mock || review?.run?.mock) ? (
        <Banner
          title="Sample results"
          tone="warning"
          detail="Rooms and scope are sample data, not results from your files."
        />
      ) : null}
      {blocked ? (
        <Banner title={blocked} tone="warning" detail="Saved files stay on this phone." />
      ) : null}
      {paused ? (
        <SectionHeader
          title="Confirm rooms"
          detail="Check the rooms before scope is drafted."
        />
      ) : complete ? (
        <SectionHeader
          title="Ready for review"
          detail="Suggestions need your approval."
        />
      ) : !blocked || remaining > 0 || phase === "failed" ? (
        <Card>
          {review &&
          !steps.some((step) => step.state === "active" || step.state === "waiting") ? (
            <SectionHeader title={review.pipeline.label} />
          ) : null}
          <StepRail steps={steps} />
        </Card>
      ) : null}
      {phase === "failed" ? (
        <>
          <Banner
            title="Processing stopped"
            tone="danger"
            detail="Your evidence is safe. Retry the failed run."
          />
          {retryFailed ? (
            <Banner title="Could not start the retry" tone="danger" />
          ) : null}
          <Button label="Try again" variant="secondary" busy={retrying} onPress={retry} />
        </>
      ) : null}
    </View>
  );
}
