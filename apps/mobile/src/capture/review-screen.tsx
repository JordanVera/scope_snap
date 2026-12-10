import { Button, Screen } from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import {
  finishWalkthrough,
  getWalkthrough,
  leaveWalkthrough,
  listTimeline,
  recoverInterruptedWalkthroughs,
  type TimelineRow,
  type WalkthroughView,
} from "./repository";

const labels: Record<TimelineRow["kind"], string> = {
  video: "Video",
  photo: "Photo",
  bookmark: "Bookmark",
  voice: "Voice note",
  note: "Note",
  measurement: "Measurement",
  room: "Room",
};

export function ReviewScreen({ walkthroughId }: { walkthroughId: string }) {
  const [walkthrough, setWalkthrough] = useState<WalkthroughView | null | undefined>(undefined);
  const [rows, setRows] = useState<TimelineRow[]>([]);

  const reload = useCallback(() => {
    setWalkthrough(getWalkthrough(walkthroughId));
    setRows(listTimeline(walkthroughId));
  }, [walkthroughId]);

  useFocusEffect(
    useCallback(() => {
      recoverInterruptedWalkthroughs();
      reload();
    }, [reload]),
  );

  if (walkthrough === undefined) {
    return (
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">Opening the review…</Text>
      </Screen>
    );
  }

  if (!walkthrough) {
    return (
      <Screen title="Review">
        <Text className="font-sans text-base text-muted">This walkthrough is not on this phone.</Text>
      </Screen>
    );
  }

  return (
    <Screen title={walkthrough.projectName} subtitle="Walkthrough review" scroll>
      <Text className="font-sans text-sm text-muted">
        {walkthrough.customerName} · {walkthrough.propertyName}
      </Text>
      <Text className="font-sans text-base text-muted">
        Upload is not built. These files stay on this phone.
      </Text>
      {walkthrough.interrupted ? (
        <Text className="font-sans text-base text-foreground">
          The OS stopped the recording. Segments saved before the interruption are still here.
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <Text className="font-sans text-base text-muted">Nothing has been saved on this walkthrough yet.</Text>
      ) : null}
      {rows.map((row) => (
        <View key={row.id} className="gap-1 rounded-md border border-border bg-surface px-4 py-3">
          <Text className="font-sans text-base text-foreground">{labels[row.kind]}</Text>
          {row.detail ? <Text className="font-sans text-sm text-muted">{row.detail}</Text> : null}
        </View>
      ))}
      {walkthrough.status === "recording" && walkthrough.canRecord ? (
        <Button label="Back to camera" onPress={() => router.push(`/walkthrough/${walkthroughId}`)} />
      ) : null}
      {walkthrough.status === "recording" ? (
        <Button
          label="End walkthrough"
          onPress={() => {
            finishWalkthrough(walkthroughId);
            reload();
          }}
        />
      ) : (
        <Button
          label="Leave review"
          onPress={() => {
            leaveWalkthrough(walkthroughId);
            router.back();
          }}
        />
      )}
    </Screen>
  );
}
