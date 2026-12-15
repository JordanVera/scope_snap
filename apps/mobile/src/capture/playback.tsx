import { useAudioPlayer } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { Image, View } from "react-native";
import { Button } from "@scopesnap/ui-native";

function VideoClip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return (
    <VideoView
      nativeControls
      player={player}
      style={{ width: "100%", height: 192, borderRadius: 6 }}
    />
  );
}

function VoiceClip({ uri }: { uri: string }) {
  const player = useAudioPlayer({ uri });
  return <Button label="Play voice note" onPress={() => player.play()} />;
}

export function LocalMedia({
  kind,
  uri,
}: {
  kind: "video" | "voice" | "photo";
  uri: string;
}) {
  if (kind === "photo") {
    return (
      <Image
        accessibilityLabel="Photo"
        resizeMode="cover"
        source={{ uri }}
        style={{ width: "100%", height: 192, borderRadius: 6 }}
      />
    );
  }
  return <View>{kind === "voice" ? <VoiceClip uri={uri} /> : <VideoClip uri={uri} />}</View>;
}
