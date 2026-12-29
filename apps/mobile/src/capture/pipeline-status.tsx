import {
  Banner,
  Button,
  Card,
  PipelineLoader,
  SectionHeader,
  StepRail,
} from "@scopesnap/ui-native";
import { BlurTargetView } from "expo-blur";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { BackHandler, View } from "react-native";
import type { PipelineProgress } from "./use-pipeline-progress";

/**
 * Glass overlay on the current page for work the person cannot skip. The
 * Android back button is swallowed. The only control it can show is "Try again"
 * after a failure.
 */
export function PipelineLoaderModal({
  progress,
  blurTarget,
}: {
  progress: PipelineProgress;
  blurTarget?: RefObject<View | null>;
}) {
  const { current, phase, retry, retrying, retryFailed, steps } = progress;
  const failed = phase === "failed";
  const visible = current !== null;

  useEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [visible]);

  if (!visible) return null;

  return (
    <PipelineLoader
      steps={steps}
      blurTarget={blurTarget}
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
  );
}

export function PipelineLoaderHost({
  progress,
  show,
  children,
}: {
  progress: PipelineProgress;
  show: boolean;
  children: ReactNode;
}) {
  const blurTarget = useRef<View | null>(null);
  return (
    <View className="flex-1">
      <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
      {show ? <PipelineLoaderModal progress={progress} blurTarget={blurTarget} /> : null}
    </View>
  );
}

export function PipelineStatus({
  progress,
  remaining,
  configurationError,
}: {
  progress: PipelineProgress;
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
  const complete = phase === "ready_for_review";
  // Scope on this page carries its own sample and configuration banners.
  if (complete) return null;

  return (
    <View className="gap-3">
      {review?.mock || review?.run?.mock ? (
        <Banner
          title="Sample results"
          tone="warning"
          detail="Rooms and scope are sample data, not results from your files."
        />
      ) : null}
      {blocked ? (
        <Banner title={blocked} tone="warning" detail="Saved files stay on this phone." />
      ) : null}
      {complete ? (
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
