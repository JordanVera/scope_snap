import { Screen } from "@scopesnap/ui-native";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ComponentType } from "react";
import { Text } from "react-native";
import { isExpoGo } from "@/capture/runtime";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function ReviewLoader({ walkthroughId }: { walkthroughId: string }) {
  const [Review, setReview] = useState<ComponentType<{ walkthroughId: string }> | null>(null);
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
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">
          {failed ? "This install cannot open the saved walkthrough." : "Opening the review…"}
        </Text>
      </Screen>
    );
  }

  return <Review walkthroughId={walkthroughId} />;
}

export default function ReviewRoute() {
  const { walkthroughId } = useLocalSearchParams<{ walkthroughId: string }>();

  if (isExpoGo()) {
    return (
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">
          Saved walkthroughs need a development build. Expo Go cannot open them.
        </Text>
      </Screen>
    );
  }

  if (!publishableKey) {
    return (
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before opening a
          walkthrough.
        </Text>
      </Screen>
    );
  }

  if (!walkthroughId) {
    return (
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">This walkthrough is not on this phone.</Text>
      </Screen>
    );
  }

  return <ReviewLoader walkthroughId={walkthroughId} />;
}
