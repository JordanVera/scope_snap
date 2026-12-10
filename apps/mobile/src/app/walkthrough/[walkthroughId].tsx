import { Screen } from "@scopesnap/ui-native";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ComponentType } from "react";
import { Text } from "react-native";
import { isExpoGo } from "@/capture/runtime";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function RecorderLoader({ walkthroughId }: { walkthroughId: string }) {
  const [RecorderScreen, setRecorderScreen] = useState<ComponentType<{
    walkthroughId: string;
  }> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void import("@/capture/recorder")
      .then((module) => {
        if (live) {
          setRecorderScreen(() => module.Recorder);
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

  if (failed || !RecorderScreen) {
    return (
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">
          {failed
            ? "Camera preview is not active. This install cannot load the camera."
            : "Opening the camera…"}
        </Text>
      </Screen>
    );
  }

  return <RecorderScreen walkthroughId={walkthroughId} />;
}

export default function WalkthroughRoute() {
  const { walkthroughId } = useLocalSearchParams<{ walkthroughId: string }>();

  if (isExpoGo()) {
    return (
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">
          Camera preview is not active. Expo Go cannot load the camera.
        </Text>
      </Screen>
    );
  }

  if (!publishableKey) {
    return (
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before recording a
          walkthrough.
        </Text>
      </Screen>
    );
  }

  if (!walkthroughId) {
    return (
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">This walkthrough is not on this phone.</Text>
      </Screen>
    );
  }

  return <RecorderLoader walkthroughId={walkthroughId} />;
}
