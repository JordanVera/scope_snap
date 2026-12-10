import { useAuth } from "@clerk/expo";
import { Button, Screen } from "@scopesnap/ui-native";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { BrandMark } from "@/components/brand-mark";
import { useCompanyClient } from "@/lib/use-company-client";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function SessionLine() {
  const { isLoaded, isSignedIn } = useAuth();
  const client = useCompanyClient();
  const [message, setMessage] = useState("Checking the session…");

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    let cancelled = false;
    client.session.current
      .query()
      .then((session) => {
        if (cancelled) {
          return;
        }
        setMessage(
          session.role
            ? `Signed in. Workspace role ${session.role}.`
            : "Signed in. Membership has not been mirrored yet.",
        );
      })
      .catch(() => {
        if (!cancelled) {
          setMessage(isSignedIn ? "The API rejected this session." : "Not signed in.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, isLoaded, isSignedIn]);

  return <Text className="font-sans text-base text-muted">{message}</Text>;
}

export default function HomeScreen() {
  return (
    <Screen header={<BrandMark />} subtitle="Capture. Estimate. Propose. Win.">
      {publishableKey ? (
        <SessionLine />
      ) : (
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before signing in.
          Protected API calls stay rejected.
        </Text>
      )}
      <Button label="Start walkthrough" onPress={() => router.push("/capture")} />
      {publishableKey ? (
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      ) : null}
      <Text className="font-sans text-sm text-muted">
        Offline sync is not built yet. Nothing on this phone is uploading.
      </Text>
    </Screen>
  );
}
