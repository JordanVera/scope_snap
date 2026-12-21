import {
  Banner,
  Button,
  Card,
  PipelineLoader,
  SectionHeader,
  StepRail,
} from "@scopesnap/ui-native";
import { Modal, View } from "react-native";
import type { PipelineProgress } from "./use-pipeline-progress";

/**
 * Full-screen cover for work the person cannot skip. A native modal blocks the
 * edge-swipe back gesture, and the Android back button is swallowed. The only
 * control it can show is "Try again" after a failure.
 */
export function PipelineLoaderModal({ progress }: { progress: PipelineProgress }) {
  const { current, phase, retry, retrying, retryFailed } = progress;
  const failed = phase === "failed";
  return (
    <Modal
      visible={current !== null}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      supportedOrientations={["portrait"]}
      onRequestClose={() => undefined}
    >
      {current ? (
        <PipelineLoader
          step={current.step}
          index={current.index}
          total={current.total}
          completed={current.completed}
          footnote={
            failed
              ? "Your evidence is safe on this phone and on the server."
              : "Files stay on this phone until the server confirms them."
          }
        >
          {failed ? (
            <View className="gap-3">
              {retryFailed ? (
                <Banner title="Could not start the retry" tone="danger" />
              ) : null}
              <Button label="Try again" busy={retrying} onPress={retry} />
            </View>
          ) : null}
        </PipelineLoader>
      ) : null}
    </Modal>
  );
}

export function PipelineStatus({
  progress,
  showingScope,
  remaining,
  configurationError,
}: {
  progress: PipelineProgress;
  showingScope: boolean;
  remaining: number;
  configurationError: string | null;
}) {
  const {
    read,
    review,
    phase,
    blocked,
    steps,
    checkServer,
    retry,
    retrying,
    retryFailed,
  } = progress;

  if (checkServer && read.kind === "error") {
    return (
      <Banner
        title="Could not check progress"
        tone="warning"
        detail="Your capture is safe. Check your connection."
        action={
          <Button label="Try again" variant="secondary" onPress={progress.refresh} />
        }
      />
    );
  }

  if (checkServer && read.kind === "loading" && !configurationError) {
    return <SectionHeader title="Checking progress" />;
  }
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
