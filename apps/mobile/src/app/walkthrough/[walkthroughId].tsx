import { useAuth } from "@clerk/expo";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ComponentType } from "react";
import { Platform } from "react-native";
import { RecorderGuard } from "@/capture/recorder-presenter";
import { isExpoGo } from "@/capture/runtime";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function RecorderLoader({
  walkthroughId,
  orgId,
  evidenceMode,
}: {
  walkthroughId: string;
  orgId: string;
  evidenceMode: boolean;
}) {
  const [RecorderScreen, setRecorderScreen] = useState<ComponentType<{
    walkthroughId: string;
    orgId: string;
    evidenceMode?: boolean;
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
      <RecorderGuard
        busy={!failed}
        message={failed ? "This install couldn’t load capture." : "Opening capture…"}
      />
    );
  }

  return <RecorderScreen walkthroughId={walkthroughId} orgId={orgId} evidenceMode={evidenceMode} />;
}

export default function WalkthroughRoute() {
  const { walkthroughId, evidence } = useLocalSearchParams<{
    walkthroughId: string;
    evidence?: string;
  }>();
  const { isLoaded, orgId } = useAuth();

  if (isExpoGo()) {
    return (
      <RecorderGuard message="ScopeSnap capture needs a development build. It isn’t available in Expo Go." />
    );
  }

  if (!publishableKey) {
    return (
      <RecorderGuard message="Sign-in isn’t configured for this install. Contact the person who set up this build." />
    );
  }

  if (!walkthroughId) {
    return <RecorderGuard message="This walkthrough is not on this phone." />;
  }

  if (!isLoaded) return <RecorderGuard busy message="Checking company access…" />;
  if (!orgId)
    return (
      <RecorderGuard message="Select the company that owns this walkthrough before recording." />
    );
  return (
    <RecorderLoader
      key={`${orgId}:${walkthroughId}`}
      walkthroughId={walkthroughId}
      orgId={orgId}
      evidenceMode={Platform.OS === "ios" && evidence === "1"}
    />
  );
}
