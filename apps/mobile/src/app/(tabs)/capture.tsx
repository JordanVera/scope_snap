import { EmptyState, LoadingState, Screen } from "@scopesnap/ui-native";
import { useEffect, useState, type ComponentType } from "react";
import { isExpoGo } from "@/capture/runtime";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function CaptureHomeLoader() {
  const [Home, setHome] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void import("@/capture/capture-home")
      .then((module) => {
        if (live) {
          setHome(() => module.CaptureHome);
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

  if (failed) {
    return (
      <Screen title="Capture" eyebrow="Field capture" scroll>
        <EmptyState
          title="Capture couldn’t open"
          detail="Close and reopen the app. If Capture still won’t open, contact the person who set up this build."
        />
      </Screen>
    );
  }

  if (!Home) {
    return (
      <Screen title="Capture" eyebrow="Field capture">
        <LoadingState label="Opening Capture" />
      </Screen>
    );
  }

  return <Home />;
}

export default function CaptureScreen() {
  if (isExpoGo()) {
    return (
      <Screen title="Capture" eyebrow="Field capture" scroll>
        <EmptyState
          title="Recording needs a development build"
          detail="Expo Go can’t open ScopeSnap’s camera or local capture storage. Open the ScopeSnap development build to record a walkthrough."
        />
      </Screen>
    );
  }

  if (!publishableKey) {
    return (
      <Screen title="Capture" eyebrow="Field capture" scroll>
        <EmptyState
          title="Sign-in isn’t configured"
          detail="This install can’t open company projects. Contact the person who set up this build."
        />
      </Screen>
    );
  }

  return <CaptureHomeLoader />;
}
