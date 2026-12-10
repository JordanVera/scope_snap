import { Screen } from "@scopesnap/ui-native";
import { Text, View } from "react-native";

export default function CaptureScreen() {
  return (
    <Screen title="Capture" subtitle="The camera surface arrives with walkthrough recording.">
      <View className="min-h-56 items-center justify-center rounded-md border border-border bg-surface">
        <Text className="font-sans text-base text-muted">Camera preview is not active.</Text>
      </View>
      <Text className="font-sans text-sm text-muted">
        Video, photos, notes, and room transitions are Phase 3. This build does not record.
      </Text>
    </Screen>
  );
}
