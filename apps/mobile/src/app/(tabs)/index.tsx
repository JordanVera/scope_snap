import { useAuth } from "@clerk/expo";
import { Button, Screen } from "@scopesnap/ui-native";
import { router } from "expo-router";
import { Text } from "react-native";
import { BrandMark } from "@/components/brand-mark";

export default function HomeScreen() {
  const { isLoaded, orgId } = useAuth();

  return (
    <Screen header={<BrandMark />} subtitle="Capture. Estimate. Propose. Win.">
      {isLoaded && !orgId ? (
        <Text className="font-sans text-base text-muted">
          Choose or create a company in Settings before you record.
        </Text>
      ) : null}
      <Button label="Start walkthrough" onPress={() => router.push("/capture")} />
      <Text className="font-sans text-sm text-muted">
        Offline sync is not built yet. Nothing on this phone is uploading.
      </Text>
    </Screen>
  );
}
