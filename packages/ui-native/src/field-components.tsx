import {
  Bookmark,
  Camera,
  Circle,
  FileText,
  Mic,
  Settings2,
  Square,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useEffect } from "react";
import { GlassSurface } from "./glass";
import { Banner, Button, Card, Chip, ListRow, Sheet } from "./instrument";
import { useFieldTheme } from "./theme";

export function CaptureControls({
  mode,
  busy,
  ready,
  onRecord,
  onStop,
  onStill,
  onReview,
  onTools,
}: {
  mode: "idle" | "video" | "voice";
  busy: boolean;
  ready: boolean;
  onRecord: () => void;
  onStop: () => void;
  onStill: () => void;
  onReview: () => void;
  onTools: () => void;
}) {
  const theme = useFieldTheme();
  const active = mode !== "idle";
  const RecordIcon = mode === "voice" ? Mic : active ? Square : Circle;
  const Still = mode === "video" ? Bookmark : Camera;
  return (
    <GlassSurface radius={28} glassStyle="clear" style={{ padding: 12 }}>
      <View className="gap-2">
        <Button
          label={
            busy
              ? "Working…"
              : mode === "voice"
                ? "Stop voice note"
                : active
                  ? "Stop recording"
                  : "Record"
          }
          variant="recording"
          busy={busy}
          disabled={!ready && !active}
          onPress={active ? onStop : onRecord}
          icon={
            <RecordIcon
              color={theme.onLive}
              size={22}
              fill={mode === "voice" ? "none" : theme.onLive}
            />
          }
        />
        <View className="flex-row flex-wrap justify-center gap-2">
          {mode !== "voice" ? (
            <Button
              label={mode === "video" ? "Bookmark" : "Photo"}
              variant="camera"
              disabled={busy || (!ready && !active)}
              onPress={onStill}
              icon={<Still color="#fff" size={18} />}
            />
          ) : null}
          {!active ? (
            <>
              <Button
                label="Review"
                variant="camera"
                disabled={busy}
                onPress={onReview}
                icon={<FileText color="#fff" size={18} />}
              />
              <Button
                label="Tools"
                variant="camera"
                disabled={busy}
                onPress={onTools}
                icon={<Settings2 color="#fff" size={18} />}
              />
            </>
          ) : null}
        </View>
      </View>
    </GlassSurface>
  );
}

export function LiveIndicator({
  mode,
  elapsed,
}: {
  mode: "idle" | "video" | "voice";
  elapsed: string;
}) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value =
      mode === "idle"
        ? 1
        : withRepeat(
            withTiming(0.42, {
              duration: 720,
              easing: Easing.inOut(Easing.quad),
              reduceMotion: ReduceMotion.System,
            }),
            -1,
            true,
            undefined,
            ReduceMotion.System,
          );
  }, [mode, opacity]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View className="flex-row items-center gap-2">
      {mode !== "idle" ? (
        <Animated.View
          style={[
            pulse,
            {
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: "#FF6679",
              shadowColor: "#FF6679",
              shadowOpacity: 0.8,
              shadowRadius: 8,
            },
          ]}
        />
      ) : null}
      <Text
        className="font-sans text-sm text-white"
        style={{ fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] }}
      >
        {mode === "video"
          ? `VIDEO · ${elapsed}`
          : mode === "voice"
            ? `VOICE · ${elapsed}`
            : "STANDBY"}
      </Text>
    </View>
  );
}

export function SyncChip({ status }: { status: string }) {
  const known =
    status === "synchronized"
      ? { label: "Synced", tone: "synced" as const }
      : status === "failed" || status === "requires_attention"
        ? { label: "Needs attention", tone: "warning" as const }
        : status === "synchronizing"
          ? { label: "Syncing", tone: "neutral" as const }
          : status === "uploaded"
            ? { label: "Uploaded", tone: "neutral" as const }
            : status === "processing"
              ? { label: "Preparing media", tone: "neutral" as const }
              : { label: "Waiting to sync", tone: "offline" as const };
  return <Chip {...known} />;
}

export function CaptureTimelineRow({
  title,
  time,
  detail,
  status,
  children,
}: {
  title: string;
  time?: string;
  detail?: string | null;
  status?: string | null;
  children?: ReactNode;
}) {
  return (
    <Card>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="font-display text-lg text-foreground">{title}</Text>
        {time ? (
          <Text
            className="font-sans text-sm text-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {time}
          </Text>
        ) : null}
      </View>
      {detail ? (
        <Text
          className="font-sans text-sm text-muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {detail}
        </Text>
      ) : null}
      {status ? <SyncChip status={status} /> : null}
      {children}
    </Card>
  );
}

export function ScopeSuggestionCard({
  title,
  state,
  detail,
  needsReview,
  action,
}: {
  title: string;
  state: string;
  detail?: string;
  needsReview?: boolean;
  action?: ReactNode;
}) {
  return (
    <Card>
      <Text
        className="font-sans text-base text-foreground"
        style={{ fontFamily: "Inter_700Bold" }}
      >
        {title}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Chip
          label={state}
          tone={
            state === "Suggested"
              ? "suggested"
              : state === "Approved"
                ? "success"
                : "neutral"
          }
        />
        {needsReview ? <Chip label="Needs review" tone="warning" /> : null}
      </View>
      {detail ? (
        <Text
          className="font-sans text-sm text-muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {detail}
        </Text>
      ) : null}
      {action}
    </Card>
  );
}

export function ConsentSheet({
  onClose,
  onAccept,
  busy = false,
}: {
  onClose: () => void;
  onAccept: () => void;
  busy?: boolean;
}) {
  return (
    <Sheet
      title="Before you record"
      onClose={onClose}
      footer={
        <>
          <Button label="I have permission" busy={busy} onPress={onAccept} />
          <Button label="Not now" variant="ghost" onPress={onClose} />
        </>
      }
    >
      <Banner
        title="Check with everyone on site"
        tone="warning"
        detail="Walkthroughs can include private spaces and people’s voices. Get permission before recording."
      />
      <Text className="font-sans text-base text-muted">
        Capture is saved on this phone first. When sync is available, files can upload to
        your company workspace.
      </Text>
    </Sheet>
  );
}

export function CompanySwitcherRow({
  name,
  active,
  onPress,
  disabled,
}: {
  name: string;
  active: boolean;
  onPress?: () => void;
  disabled?: boolean;
}) {
  return (
    <ListRow
      title={name}
      selected={active}
      onPress={active ? undefined : onPress}
      disabled={disabled}
      trailing={active ? <Chip label="Active" tone="success" /> : undefined}
    />
  );
}
