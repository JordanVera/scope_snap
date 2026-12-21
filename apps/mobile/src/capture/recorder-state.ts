export type Phase =
  | "idle"
  | "armingVideo"
  | "startingVideo"
  | "video"
  | "stoppingVideo"
  | "savingVideo"
  | "startingVoice"
  | "voice"
  | "savingVoice"
  | "takingPhoto"
  | "savingPhoto";

type CameraMode = "picture" | "video";
type Presentation =
  | { kind: "controls"; cameraMode: CameraMode; mode: "idle" | "video" | "voice" }
  | { kind: "setup"; cameraMode: "video"; label: string; action: string }
  | { kind: "busy"; cameraMode: CameraMode; label: string };

export function recorderPresentation(phase: Phase): Presentation {
  switch (phase) {
    case "idle":
      return { kind: "controls", cameraMode: "picture", mode: "idle" };
    case "armingVideo":
      return {
        kind: "setup",
        cameraMode: "video",
        label: "Opening video camera…",
        action: "Cancel camera setup",
      };
    case "startingVideo":
      return {
        kind: "setup",
        cameraMode: "video",
        label: "Starting video…",
        action: "Stop video setup",
      };
    case "video":
      return { kind: "controls", cameraMode: "video", mode: "video" };
    case "stoppingVideo":
      return { kind: "busy", cameraMode: "video", label: "Stopping video…" };
    case "savingVideo":
      return { kind: "busy", cameraMode: "video", label: "Saving video…" };
    case "startingVoice":
      return { kind: "busy", cameraMode: "picture", label: "Opening microphone…" };
    case "voice":
      return { kind: "controls", cameraMode: "picture", mode: "voice" };
    case "savingVoice":
      return { kind: "busy", cameraMode: "picture", label: "Saving voice note…" };
    case "takingPhoto":
      return { kind: "busy", cameraMode: "picture", label: "Taking photo…" };
    case "savingPhoto":
      return { kind: "busy", cameraMode: "picture", label: "Saving photo…" };
  }
}

export function formatElapsed(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${(whole % 60).toString().padStart(2, "0")}`;
}
