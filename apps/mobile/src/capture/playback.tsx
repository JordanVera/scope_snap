import { Banner, Button, useFieldTheme } from "@scopesnap/ui-native";
import { useEvent } from "expo";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { Mic, Pause, Play, Video } from "lucide-react-native";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { captureFile } from "./files";

type MediaKind = "video" | "voice" | "photo";
const mediaName: Record<MediaKind, string> = {
  video: "Video",
  voice: "Voice note",
  photo: "Photo",
};

function MediaUnavailable({ kind, missing }: { kind: MediaKind; missing?: boolean }) {
  return (
    <Banner
      title={`${mediaName[kind]} unavailable`}
      detail={
        missing
          ? "The original file is not on this phone."
          : "This file could not be opened on this phone."
      }
      tone="warning"
    />
  );
}

function VideoClip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => instance.play());
  const { status } = useEvent(player, "statusChange", { status: player.status });
  if (status === "error") return <MediaUnavailable kind="video" />;

  return (
    <View className="aspect-video overflow-hidden rounded-md border border-border bg-black">
      <VideoView
        nativeControls
        contentFit="contain"
        player={player}
        style={{ width: "100%", height: "100%" }}
      />
    </View>
  );
}

function clock(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function VoiceClip({ uri }: { uri: string }) {
  const theme = useFieldTheme();
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const started = useRef(false);
  useLayoutEffect(() => () => operation.current?.abort(), []);

  const { currentTime, duration, isLoaded, playing, isBuffering } = status;
  useEffect(() => {
    if (!isLoaded || started.current) return;
    started.current = true;
    try {
      player.play();
    } catch {
      setFailed(true);
    }
  }, [isLoaded, player]);
  const progress =
    Number.isFinite(currentTime) && Number.isFinite(duration) && duration > 0
      ? Math.max(0, Math.min(100, Math.round((currentTime / duration) * 100)))
      : 0;

  async function toggle() {
    if (operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setWorking(true);
    try {
      if (playing) {
        player.pause();
      } else {
        if (status.didJustFinish || (duration > 0 && currentTime >= duration))
          await player.seekTo(0);
        if (!request.signal.aborted) player.play();
      }
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      operation.current = null;
      if (!request.signal.aborted) setWorking(false);
    }
  }

  if (failed || status.error || status.playbackState === "failed") {
    return <MediaUnavailable kind="voice" />;
  }

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text
          className="font-sans text-sm text-muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {clock(currentTime)} / {isLoaded ? clock(duration) : "–:––"}
        </Text>
        {isBuffering || !isLoaded ? (
          <Text className="font-sans text-sm text-muted">Loading audio…</Text>
        ) : null}
      </View>
      <View
        className="h-1 overflow-hidden rounded-full bg-surface-2"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Voice note progress"
        accessibilityValue={{ min: 0, max: 100, now: progress }}
      >
        <View
          className="h-full rounded-full bg-primary"
          style={{ width: `${progress}%` }}
        />
      </View>
      <Button
        label={playing ? "Pause voice note" : "Play voice note"}
        variant="secondary"
        busy={working}
        disabled={!isLoaded}
        icon={
          playing ? (
            <Pause color={theme.ink} size={18} />
          ) : (
            <Play color={theme.ink} size={18} />
          )
        }
        onPress={() => void toggle()}
      />
    </View>
  );
}

function Photo({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <MediaUnavailable kind="photo" />
  ) : (
    <View className="aspect-video overflow-hidden rounded-md border border-border bg-black">
      <Image
        accessibilityLabel="Walkthrough photo"
        resizeMode="contain"
        source={{ uri }}
        onError={() => setFailed(true)}
        style={{ width: "100%", height: "100%" }}
      />
    </View>
  );
}

export function LocalMedia({
  kind,
  relativePath,
  walkthroughId,
  open,
  onToggle,
}: {
  kind: MediaKind;
  relativePath: string | null;
  walkthroughId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const theme = useFieldTheme();
  const parts = relativePath?.split("/");
  if (
    !relativePath ||
    parts?.length !== 3 ||
    parts[0] !== "walkthroughs" ||
    parts[1] !== walkthroughId ||
    !/^[a-z0-9-]+\.[a-z0-9]+$/i.test(parts[2] ?? "")
  ) {
    return <MediaUnavailable kind={kind} missing />;
  }

  let uri: string;
  try {
    const file = captureFile(relativePath);
    if (!file.exists) return <MediaUnavailable kind={kind} missing />;
    uri = file.uri;
  } catch {
    return <MediaUnavailable kind={kind} />;
  }

  if (kind === "photo") return <Photo uri={uri} key={uri} />;
  if (!open) {
    const Icon = kind === "voice" ? Mic : Video;
    return (
      <View
        className={
          kind === "video"
            ? "min-h-28 justify-center rounded-md bg-surface-2 px-4"
            : "rounded-md bg-surface-2 p-2"
        }
      >
        <Button
          label={`Play ${mediaName[kind].toLowerCase()}`}
          variant="secondary"
          icon={<Icon color={theme.ink} size={19} />}
          onPress={onToggle}
        />
      </View>
    );
  }
  return (
    <View className="gap-1">
      {kind === "voice" ? (
        <VoiceClip uri={uri} key={uri} />
      ) : (
        <VideoClip uri={uri} key={uri} />
      )}
      <Button label="Close player" variant="ghost" onPress={onToggle} />
    </View>
  );
}
