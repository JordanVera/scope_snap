import { useAuth } from "@clerk/expo";
import { Button, Screen } from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import { BrandMark } from "@/components/brand-mark";
import { countOutbox, readActiveOrganizationId } from "@/capture/repository";
import { runSync } from "@/capture/sync-engine";
import { useCompanyClient } from "@/lib/use-company-client";

export default function HomeScreen() {
  const { isLoaded, isSignedIn, orgId, getToken } = useAuth();
  const client = useCompanyClient();
  const [message, setMessage] = useState<string | null>(null);
  const [counts, setCounts] = useState({ waiting: 0, attention: 0 });

  const refreshCounts = useCallback(() => {
    const organizationId = readActiveOrganizationId();
    setCounts(organizationId ? countOutbox(organizationId) : { waiting: 0, attention: 0 });
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshCounts();
    }, [refreshCounts]),
  );

  async function sync() {
    if (!isSignedIn) {
      setMessage("Sign in to sync. Files stay on this phone.");
      return;
    }
    const result = await runSync({
      client,
      getToken: () => getToken({ skipCache: true }),
      manual: true,
    });
    setMessage(result);
    refreshCounts();
  }

  return (
    <Screen header={<BrandMark />} subtitle="Capture. Estimate. Propose. Win.">
      {isLoaded && !orgId ? (
        <Text className="font-sans text-base text-muted">
          Choose or create a company in Settings before you record.
        </Text>
      ) : null}
      <Button label="Start walkthrough" onPress={() => router.push("/capture")} />
      <Button label="Sync" onPress={() => void sync()} />
      <Text className="font-sans text-sm text-muted">
        {message ??
          (counts.attention > 0
            ? `${counts.attention} items need attention. Files stay on this phone.`
            : counts.waiting > 0
              ? `${counts.waiting} items are waiting to sync. Files stay on this phone until the server confirms them.`
              : "Files stay on this phone until the server confirms them and you clear storage.")}
      </Text>
    </Screen>
  );
}
