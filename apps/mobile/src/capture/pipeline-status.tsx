import { Banner, Button, Card, Chip } from "@scopesnap/ui-native";
import type { PipelinePhase, ScopeReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { visitUploadsRemaining } from "./repository";

type Client = ReturnType<typeof createMobileClient>;
type Tone = "neutral" | "success" | "warning" | "danger" | "suggested";

const pollMs = 5000;
const stopPhases: readonly PipelinePhase[] = ["awaiting_rooms", "ready_for_review", "failed"];

const phaseDetail: Record<PipelinePhase, { tone: Tone; detail: string }> = {
  not_started: {
    tone: "neutral",
    detail: "Your walkthrough is saved. Scope drafting starts once everything has uploaded.",
  },
  preparing_media: {
    tone: "suggested",
    detail: "Uploaded video and audio are being prepared for the AI.",
  },
  finding_rooms: {
    tone: "suggested",
    detail: "Listening for the rooms you announced and checking them against the video.",
  },
  awaiting_rooms: {
    tone: "warning",
    detail: "Check the rooms below. Nothing is drafted until you confirm them.",
  },
  drafting_scope: {
    tone: "suggested",
    detail: "Drafting scope for each room. Suggestions stay unconfirmed until you approve them.",
  },
  ready_for_review: {
    tone: "success",
    detail: "Review the suggested scope. Approving an item updates the draft estimate.",
  },
  failed: {
    tone: "danger",
    detail: "Processing stopped. Your capture is safe. Try again, and check the failed stage below.",
  },
};

type Read =
  | { kind: "loading" }
  | { kind: "waiting" }
  | { kind: "error" }
  | { kind: "ready"; review: ScopeReview };

function uploadsLeft(walkthroughId: string): number {
  try {
    return visitUploadsRemaining(walkthroughId);
  } catch {
    return 0;
  }
}

/**
 * One line that says where a finished walkthrough is. Phone upload comes first, then the server's
 * named phase. It polls while work continues and stops once the run needs a person.
 */
export function PipelineStatus({
  client,
  walkthroughId,
  pollKey,
  onPhase,
}: {
  client: Client;
  walkthroughId: string;
  /** Change this to read again after the person confirms rooms. */
  pollKey: number;
  onPhase: (phase: PipelinePhase, review: ScopeReview) => void;
}) {
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [left, setLeft] = useState(() => uploadsLeft(walkthroughId));
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const phaseCallback = useRef(onPhase);
  phaseCallback.current = onPhase;

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const run = async () => {
      setLeft(uploadsLeft(walkthroughId));
      let again = true;
      try {
        const review = await client.scope.review.query(
          { walkthroughId },
          { signal: controller.signal },
        );
        if (!active) return;
        setRead({ kind: "ready", review });
        phaseCallback.current(review.pipeline.phase, review);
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
  }, [client, walkthroughId, pollKey, tick]);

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

  if (read.kind === "loading") {
    return (
      <Card>
        <Text className="font-sans text-base text-muted">Checking progress</Text>
      </Card>
    );
  }
  if (read.kind === "error") {
    return (
      <Banner
        title="Could not check progress"
        tone="warning"
        detail="Your capture is safe. Check your connection."
        action={
          <Button label="Try again" variant="secondary" onPress={() => setTick((value) => value + 1)} />
        }
      />
    );
  }

  const uploading = left > 0;
  const phase: PipelinePhase = read.kind === "ready" ? read.review.pipeline.phase : "not_started";
  const label = uploading
    ? "Uploading"
    : read.kind === "waiting"
      ? "Waiting to sync"
      : read.review.pipeline.label;
  const detail = uploading
    ? `${left} ${left === 1 ? "item is" : "items are"} still uploading. Keep the app open on a good connection.`
    : read.kind === "waiting"
      ? "The walkthrough has not reached the server yet. It syncs when you are online."
      : phaseDetail[phase].detail;
  const tone: Tone = uploading || read.kind === "waiting" ? "warning" : phaseDetail[phase].tone;

  return (
    <Card>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text accessibilityRole="header" className="font-display text-xl text-foreground">
          {label}
        </Text>
        <Chip label={uploading ? "Phone to server" : phase.replace(/_/g, " ")} tone={tone} />
      </View>
      <Text className="font-sans text-base text-muted">{detail}</Text>
      {read.kind === "ready" && read.review.mock ? (
        <Banner
          title="Sample results"
          tone="warning"
          detail="AI is not configured for this company, so rooms and scope are sample data, not read from your video."
        />
      ) : null}
      {phase === "failed" && !uploading ? (
        <>
          {retryFailed ? <Banner title="Could not start the retry" tone="danger" /> : null}
          <Button label="Try again" variant="secondary" busy={retrying} onPress={retry} />
        </>
      ) : null}
    </Card>
  );
}
