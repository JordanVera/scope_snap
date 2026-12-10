import { Screen } from "@scopesnap/ui-native";
import { useEffect, useState, type ComponentType } from "react";
import { Text } from "react-native";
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
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">
          Camera preview is not active. This install cannot open the capture database.
        </Text>
      </Screen>
    );
  }

  if (!Home) {
    return (
      <Screen title="Capture">
        <Text className="font-sans text-base text-muted">Opening capture…</Text>
      </Screen>
    );
  }

  return <Home />;
}

export default function CaptureScreen() {
  if (isExpoGo()) {
    return (
      <Screen title="Capture" subtitle="Recording needs a development build.">
        <ViewUnavailable />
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

  return <CaptureHomeLoader />;
}

function ViewUnavailable() {
  return (
    <Text className="font-sans text-base text-muted">
      Camera preview is not active. Expo Go cannot load the camera. Use a development build from
      expo run:ios or expo run:android.
    </Text>
  );
}
