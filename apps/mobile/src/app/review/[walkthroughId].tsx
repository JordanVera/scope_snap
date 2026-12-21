import { Banner, EmptyState, LoadingState, Screen } from "@scopesnap/ui-native";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ComponentType } from "react";
import { isExpoGo } from "@/capture/runtime";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/(tabs)/capture");
}

function ReviewLoader({ walkthroughId }: { walkthroughId: string }) {
  const [Review, setReview] = useState<ComponentType<{
    walkthroughId: string;
    onBack: () => void;
  }> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void import("@/capture/review-screen")
      .then((module) => {
        if (live) {
          setReview(() => module.ReviewScreen);
        }
      })
      .catch(() => {
        if (live) {
          setFailed(true);
        }
      });
    return () => {
      live = false;
    };
  }, []);

  if (failed || !Review) {
    return (
      <Screen title="Review" eyebrow="Walkthrough" onBack={goBack} safeBottom scroll>
        {failed ? (
          <Banner title="This install cannot open saved walkthroughs" tone="danger" />
        ) : (
          <LoadingState label="Opening saved walkthrough" />
        )}
      </Screen>
    );
  }

  return <Review walkthroughId={walkthroughId} onBack={goBack} />;
}

export default function ReviewRoute() {
  const { walkthroughId } = useLocalSearchParams<{ walkthroughId?: string | string[] }>();

  if (isExpoGo()) {
    return (
      <Screen title="Review" onBack={goBack} safeBottom scroll>
        <EmptyState
          title="Development build required"
          detail="Expo Go cannot open saved walkthroughs. Use a ScopeSnap development build."
        />
      </Screen>
    );
  }

  if (!publishableKey) {
    return (
      <Screen title="Review" onBack={goBack} safeBottom scroll>
        <Banner
          title="Sign-in is not configured"
          detail="This install needs a Clerk publishable key to open company walkthroughs."
          tone="warning"
        />
      </Screen>
    );
  }

  if (typeof walkthroughId !== "string" || !walkthroughId) {
    return (
      <Screen title="Review" onBack={goBack} safeBottom scroll>
        <EmptyState
          title="No walkthrough selected"
          detail="Open a saved walkthrough from Capture."
        />
      </Screen>
    );
  }

  return <ReviewLoader walkthroughId={walkthroughId} />;
}
