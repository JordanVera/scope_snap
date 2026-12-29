import {
  Banner,
  Button,
  CameraScrim,
  CaptureControls,
  GlassSurface,
  IconButton,
  LiveIndicator,
} from "@scopesnap/ui-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router, useFocusEffect, useIsFocused, usePreventRemove } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ArrowLeft } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MeasurementUnit } from "./decisions";
import { discardEvidenceCacheCopy } from "./files";
import {
  leaveRecorder,
  RecorderGuard,
  RecorderTools,
  type RecorderPanel,
} from "./recorder-presenter";
import { formatElapsed, recorderPresentation, type Phase } from "./recorder-state";
import {
  getCompanyWalkthrough,
  hasConsent,
  recoverInterruptedWalkthroughs,
  saveMeasurement,
  saveNote,
  savePhoto,
  saveVideoSegment,
  saveVoiceSegment,
  type WalkthroughView,
} from "./repository";

type Notice = { title: string; detail?: string; tone?: "success" | "warning" | "danger" };
type VideoCapture = {
  camera: CameraView;
  startedMs: number;
  confirmed: boolean;
  bookmarks: { offsetMs: number }[];
};

const notSaved: Notice = {
  title: "The capture couldn’t be saved on this phone.",
  tone: "danger",
};
const backgroundStop: Notice = {
  title: "Recording can’t continue in the background.",
  tone: "warning",
};

function feedback(event: "recording" | "photo" | "bookmark" | "saved") {
  // Haptics are optional, including when a device suppresses them with the camera active.
  void Promise.resolve()
    .then(() => {
      if (event === "saved")
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (event === "bookmark") return Haptics.selectionAsync();
      return Haptics.impactAsync(
        event === "photo"
          ? Haptics.ImpactFeedbackStyle.Light
          : Haptics.ImpactFeedbackStyle.Medium,
      );
    })
    .catch(() => undefined);
}

export function Recorder({
  walkthroughId,
  orgId,
  evidenceMode = false,
}: {
  walkthroughId: string;
  orgId: string;
  evidenceMode?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const cameraRef = useRef<CameraView>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [cameraPermission, requestCameraPermission, getCameraPermission] =
    useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission, getMicrophonePermission] =
    useMicrophonePermissions();
  const [walkthrough, setWalkthrough] = useState<WalkthroughView | null | undefined>(
    undefined,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [cameraStatus, setCameraStatus] = useState<"opening" | "ready" | "unavailable">(
    "opening",
  );
  const [permissionBusy, setPermissionBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [panel, setPanel] = useState<RecorderPanel | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [returnAfterSave, setReturnAfterSave] = useState(false);
  const [canRecordEvidence, setCanRecordEvidence] = useState(false);
  const phaseRef = useRef<Phase>("idle");
  const mounted = useRef(true);
  const leaving = useRef(false);
  const permissionPending = useRef(false);
  const interrupted = useRef(false);
  const video = useRef<VideoCapture | null>(null);
  const voiceStartedMs = useRef(0);
  const interruptRef = useRef<(background: boolean) => void>(() => undefined);

  const presentation = recorderPresentation(phase);
  const { cameraMode } = presentation;
  const permissionsGranted = cameraPermission?.granted && microphonePermission?.granted;

  function moveTo(next: Phase) {
    phaseRef.current = next;
    if (mounted.current) setPhase(next);
  }

  function show(next: Notice | null) {
    if (mounted.current) setNotice(next);
  }

  function saved(title: string, wasInterrupted = false) {
    feedback("saved");
    show(
      wasInterrupted ? { ...backgroundStop, detail: title } : { title, tone: "success" },
    );
  }

  function resetVideoMode() {
    if (mounted.current) setCameraStatus("opening");
    moveTo("idle");
  }

  function cancelArmingVideo() {
    if (phaseRef.current === "armingVideo") resetVideoMode();
  }

  useFocusEffect(
    useCallback(() => {
      leaving.current = false;
      try {
        if (recoverInterruptedWalkthroughs().includes(walkthroughId)) {
          if (evidenceMode) {
            router.dismissTo(`/review/${walkthroughId}`);
          } else {
            router.replace(`/review/${walkthroughId}`);
          }
          return;
        }
        const current = getCompanyWalkthrough(orgId, walkthroughId);
        setWalkthrough(current);
        if (evidenceMode) setCanRecordEvidence(hasConsent());
        setLoadFailed(false);
      } catch {
        setLoadFailed(true);
      }
      return () => setCameraStatus("opening");
    }, [evidenceMode, orgId, walkthroughId]),
  );

  usePreventRemove(phase !== "idle", () => {
    if (phaseRef.current === "video" || phaseRef.current === "voice") {
      show({ title: "Stop recording before leaving.", tone: "warning" });
    } else {
      show({ title: "Wait for capture to finish before leaving.", tone: "warning" });
    }
  });

  useEffect(() => {
    if (!returnAfterSave || phase !== "idle" || !focused || leaving.current) return;
    leaving.current = true;
    router.dismissTo(`/review/${walkthroughId}`);
  }, [focused, phase, returnAfterSave, walkthroughId]);

  useEffect(() => {
    if (phase !== "voice") return;
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - voiceStartedMs.current) / 1000));
    }, 250);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (permissionsGranted) return;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && !permissionPending.current) {
        void Promise.all([getCameraPermission(), getMicrophonePermission()]).catch(
          () => undefined,
        );
      }
    });
    return () => subscription.remove();
  }, [getCameraPermission, getMicrophonePermission, permissionsGranted]);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") interruptRef.current(next === "background");
    });
    return () => {
      mounted.current = false;
      subscription.remove();
      interruptRef.current(true);
    };
  }, []);

  function canStart() {
    const appState = AppState.currentState;
    return (
      phaseRef.current === "idle" &&
      !leaving.current &&
      focused &&
      appState !== "background" &&
      appState !== "inactive"
    );
  }

  function armVideo() {
    if (!canStart() || cameraStatus !== "ready" || !cameraRef.current) return;
    interrupted.current = false;
    setElapsed(0);
    show(null);
    // On Android the video use case and still capture are separate camera bindings.
    setCameraStatus("opening");
    moveTo("armingVideo");
  }

  async function recordVideo(camera: CameraView) {
    const capture: VideoCapture = {
      camera,
      startedMs: Date.now(),
      confirmed: false,
      bookmarks: [],
    };
    video.current = capture;
    moveTo("startingVideo");
    try {
      const result = await camera.recordAsync({ progressUpdateInterval: 0.25 });
      if (!result?.uri) {
        show(notSaved);
        return;
      }
      const durationMs = Math.max(0, Date.now() - capture.startedMs);
      moveTo("savingVideo");
      feedback("recording");
      await saveVideoSegment({
        walkthroughId,
        cacheUri: result.uri,
        startedAt: new Date(capture.startedMs).toISOString(),
        durationMs,
        bookmarks: capture.bookmarks,
      });
      if (evidenceMode) discardEvidenceCacheCopy(result.uri);
      saved("Video saved on this phone.", interrupted.current);
      if (evidenceMode && mounted.current && AppState.currentState === "active") {
        setReturnAfterSave(true);
      }
    } catch {
      show(notSaved);
    } finally {
      video.current = null;
      resetVideoMode();
    }
  }

  function videoProgress(duration: number) {
    const capture = video.current;
    const current = phaseRef.current;
    if (
      !capture ||
      (current !== "startingVideo" && current !== "video" && current !== "stoppingVideo")
    )
      return;
    if (!capture.confirmed) {
      capture.confirmed = true;
      capture.startedMs = Date.now() - Math.round(duration * 1000);
      if (current === "stoppingVideo") {
        // The stop may have raced the native start; progress confirms it can now stop.
        stopNativeVideo(capture);
        return;
      }
      moveTo("video");
      feedback("recording");
    }
    if (current !== "stoppingVideo" && mounted.current) {
      setElapsed(Math.floor(duration));
    }
  }

  function stopNativeVideo(capture: VideoCapture) {
    try {
      capture.camera.stopRecording();
    } catch {
      if (mounted.current) {
        moveTo(capture.confirmed ? "video" : "startingVideo");
        show({ title: "Couldn’t stop video. Try again.", tone: "warning" });
      }
    }
  }

  function stopVideo() {
    const capture = video.current;
    if (
      !capture ||
      (phaseRef.current !== "video" && phaseRef.current !== "startingVideo")
    )
      return;
    moveTo("stoppingVideo");
    stopNativeVideo(capture);
  }

  async function releaseMicrophone() {
    // Cleanup must not affect the result of a local repository commit.
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: false }).catch(
      () => undefined,
    );
  }

  async function startVoice() {
    if (!canStart()) return;
    interrupted.current = false;
    moveTo("startingVoice");
    show(null);
    let audioModeSet = false;
    const canceled = () =>
      !mounted.current || interrupted.current || AppState.currentState === "background";
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (canceled()) return;
      if (!permission.granted) {
        show({
          title: "Microphone access is needed to record a voice note.",
          tone: "warning",
        });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      audioModeSet = true;
      if (canceled()) return;
      await recorder.prepareToRecordAsync();
      if (canceled()) return;
      if (AppState.currentState === "inactive") {
        show(backgroundStop);
        return;
      }
      recorder.record();
      if (!recorder.isRecording) throw new Error("Microphone did not start.");
      voiceStartedMs.current = Date.now();
      setElapsed(0);
      moveTo("voice");
      feedback("recording");
    } catch {
      show({ title: "Couldn’t start a voice note.", tone: "danger" });
    } finally {
      if (phaseRef.current === "startingVoice") {
        if (audioModeSet) await releaseMicrophone();
        moveTo("idle");
      }
    }
  }

  async function finishVoice() {
    if (phaseRef.current !== "voice") return;
    moveTo("savingVoice");
    const durationMs = Math.max(0, Date.now() - voiceStartedMs.current);
    try {
      await recorder.stop();
      feedback("recording");
      const uri = recorder.uri;
      if (!uri) {
        show(notSaved);
        return;
      }
      await saveVoiceSegment({
        walkthroughId,
        cacheUri: uri,
        startedAt: new Date(voiceStartedMs.current).toISOString(),
        durationMs,
      });
      saved("Voice note saved on this phone.", interrupted.current);
    } catch {
      show(notSaved);
    } finally {
      await releaseMicrophone();
      moveTo("idle");
    }
  }

  interruptRef.current = (background) => {
    const current = phaseRef.current;
    if (
      !["armingVideo", "startingVideo", "video", "voice"].includes(current) &&
      !(current === "startingVoice" && background)
    )
      return;
    interrupted.current = true;
    show(backgroundStop);
    if (current === "armingVideo") resetVideoMode();
    if (current === "startingVideo" || current === "video") stopVideo();
    if (current === "voice") void finishVoice();
  };

  async function takePhoto() {
    const camera = cameraRef.current;
    if (!canStart() || !camera || cameraStatus !== "ready") return;
    moveTo("takingPhoto");
    show(null);
    try {
      const picture = await camera.takePictureAsync();
      if (!picture?.uri) {
        show(notSaved);
        return;
      }
      feedback("photo");
      moveTo("savingPhoto");
      await savePhoto(walkthroughId, picture.uri);
      saved("Photo saved on this phone.");
    } catch {
      show(notSaved);
    } finally {
      moveTo("idle");
    }
  }

  function queueBookmark() {
    const capture = video.current;
    if (phaseRef.current !== "video" || !capture) return;
    capture.bookmarks.push({ offsetMs: Math.max(0, Date.now() - capture.startedMs) });
    feedback("bookmark");
    const count = capture.bookmarks.length;
    show({
      title: count === 1 ? "Bookmark queued" : `${count} bookmarks queued`,
      detail: "Bookmarks save with the video. No photo is taken.",
    });
  }

  function commitEntry(action: () => void, title: string) {
    if (!canStart()) return false;
    try {
      action();
    } catch {
      return false;
    }
    saved(title);
    return true;
  }

  function commitNote(note: string) {
    return commitEntry(() => saveNote(walkthroughId, note), "Note saved on this phone.");
  }

  function commitMeasurement(value: string, unit: MeasurementUnit) {
    return commitEntry(
      () => saveMeasurement(walkthroughId, value, unit),
      "Measurement saved on this phone.",
    );
  }

  function navigate(action: () => void) {
    if (phaseRef.current !== "idle" || leaving.current) return;
    leaving.current = true;
    action();
  }

  const openReview = () => navigate(() => {
    if (evidenceMode) {
      router.dismissTo(`/review/${walkthroughId}`);
    } else {
      router.push(`/review/${walkthroughId}`);
    }
  });

  async function requestPermissions() {
    if (permissionPending.current) return;
    permissionPending.current = true;
    setPermissionBusy(true);
    show(null);
    try {
      if (cameraPermission?.canAskAgain && !cameraPermission.granted)
        await requestCameraPermission();
      if (
        mounted.current &&
        microphonePermission?.canAskAgain &&
        !microphonePermission.granted
      ) {
        await requestMicrophonePermission();
      }
    } catch {
      show({
        title: "Couldn’t request access. Try again or check Settings.",
        tone: "warning",
      });
    } finally {
      permissionPending.current = false;
      if (mounted.current) setPermissionBusy(false);
    }
  }

  if (loadFailed)
    return <RecorderGuard message="Couldn’t open this walkthrough on this phone." />;
  if (walkthrough === undefined)
    return <RecorderGuard message="Opening the walkthrough…" busy />;
  if (!walkthrough)
    return <RecorderGuard message="This walkthrough is not on this phone." />;
  if (evidenceMode && !canRecordEvidence) {
    return (
      <RecorderGuard title="Record video" message="Confirm recording permission in Evidence first.">
        <Button label="Back to Evidence" onPress={openReview} />
      </RecorderGuard>
    );
  }
  if (!walkthrough.canRecord || walkthrough.status !== "recording") {
    return (
      <RecorderGuard
        title={walkthrough.projectName}
        message={
          walkthrough.canRecord
            ? "This walkthrough is in review."
            : "Your role can’t record this walkthrough."
        }
      >
        <Button label={evidenceMode ? "Back to Evidence" : "Open review"} onPress={openReview} />
      </RecorderGuard>
    );
  }
  if (!cameraPermission || !microphonePermission) {
    return <RecorderGuard message="Checking camera and microphone access…" busy />;
  }
  if (!cameraPermission.granted || !microphonePermission.granted) {
    const missing = [
      !cameraPermission.granted && cameraPermission,
      !microphonePermission.granted && microphonePermission,
    ];
    return (
      <RecorderGuard
        title="Camera and microphone access"
        message="Allow both to record this walkthrough."
      >
        <Banner
          title="Permissions"
          detail={`Camera: ${cameraPermission.granted ? "Allowed" : "Not allowed"}. Microphone: ${microphonePermission.granted ? "Allowed" : "Not allowed"}.`}
        />
        {notice ? <Banner {...notice} /> : null}
        {missing.some((item) => item && item.canAskAgain) ? (
          <Button
            label="Allow camera and microphone"
            busy={permissionBusy}
            onPress={() => void requestPermissions()}
          />
        ) : null}
        {missing.some((item) => item && !item.canAskAgain) ? (
          <Button
            label="Open settings"
            variant="secondary"
            disabled={permissionBusy}
            onPress={() => {
              void Linking.openSettings().catch(() =>
                show({ title: "Couldn’t open Settings.", tone: "warning" }),
              );
            }}
          />
        ) : null}
      </RecorderGuard>
    );
  }

  const statusText =
    cameraStatus === "unavailable"
      ? "Camera preview unavailable"
      : cameraStatus === "opening"
        ? "Opening camera…"
        : null;

  return (
    <View className="flex-1 bg-black">
      {focused ? (
        <>
          <StatusBar style="light" />
          <CameraView
            key={cameraMode}
            ref={cameraRef}
            facing="back"
            mode={cameraMode}
            mute={false}
            style={StyleSheet.absoluteFill}
            onCameraReady={() => {
              if (cameraMode === "picture" && phaseRef.current !== "armingVideo")
                setCameraStatus("ready");
              if (
                cameraMode === "video" &&
                phaseRef.current === "armingVideo" &&
                cameraRef.current
              ) {
                setCameraStatus("ready");
                void recordVideo(cameraRef.current);
              }
            }}
            onMountError={() => {
              if (cameraMode === "video" && phaseRef.current === "armingVideo") {
                cancelArmingVideo();
                show({ title: "Couldn’t open the video camera.", tone: "danger" });
              } else if (cameraMode === "picture") {
                setCameraStatus("unavailable");
              }
            }}
            onRecordingProgress={({ duration }) => videoProgress(duration)}
          />
        </>
      ) : null}
      <CameraScrim edge="top" />
      <CameraScrim edge="bottom" />
      <View
        className="flex-1 justify-between gap-2"
        pointerEvents="box-none"
        style={{
          paddingTop: insets.top + 10,
          paddingBottom: Math.max(insets.bottom, 8) + 10,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
      >
        <View className="w-full max-w-[680px] self-center gap-2" pointerEvents="box-none">
          <View className="flex-row items-start gap-3">
            {phase === "idle" ? (
              <IconButton
                label={evidenceMode ? "Back to Evidence" : "Go back"}
                onPress={evidenceMode ? openReview : () => navigate(leaveRecorder)}
                variant="camera"
                icon={<ArrowLeft color="#fff" size={23} />}
              />
            ) : null}
            <GlassSurface radius={22} glassStyle="clear" style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10 }}>
              <View className="gap-1">
                <Text
                  accessibilityRole="header"
                  className="font-display text-xl text-white"
                  numberOfLines={2}
                >
                  {evidenceMode ? "Record video" : walkthrough.projectName}
                </Text>
                <Text className="font-sans text-sm text-stone-200" numberOfLines={2}>
                  {evidenceMode
                    ? "Your video will be saved to Evidence."
                    : walkthrough.activeAreaName ??
                      "Walk the space. Rooms are found from the photos and video."}
                </Text>
                {presentation.kind === "controls" ? (
                  presentation.mode === "idle" && statusText ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      className="font-sans text-sm text-white"
                    >
                      {statusText}
                    </Text>
                  ) : (
                    <LiveIndicator
                      mode={presentation.mode}
                      elapsed={formatElapsed(elapsed)}
                    />
                  )
                ) : presentation.kind === "setup" ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    className="font-sans text-sm text-white"
                  >
                    {presentation.label}
                  </Text>
                ) : null}
              </View>
            </GlassSurface>
          </View>
        </View>
        <View className="w-full max-w-[500px] self-center gap-2" pointerEvents="box-none">
          {notice ? <Banner {...notice} /> : null}
          {presentation.kind === "setup" ? (
            <Button
              label={presentation.action}
              variant="camera"
              onPress={phase === "armingVideo" ? cancelArmingVideo : stopVideo}
            />
          ) : presentation.kind === "busy" ? (
            <Button label={presentation.label} variant="recording" busy />
          ) : evidenceMode ? (
            <Button
              label={presentation.mode === "video" ? "Stop recording" : "Record video"}
              variant="recording"
              onPress={presentation.mode === "video" ? stopVideo : armVideo}
              disabled={cameraStatus !== "ready"}
            />
          ) : (
            <CaptureControls
              mode={presentation.mode}
              busy={false}
              ready={cameraStatus === "ready"}
              onRecord={armVideo}
              onStop={
                presentation.mode === "voice" ? () => void finishVoice() : stopVideo
              }
              onStill={
                presentation.mode === "video" ? queueBookmark : () => void takePhoto()
              }
              onReview={openReview}
              onTools={() => {
                if (canStart()) setPanel("tools");
              }}
            />
          )}
        </View>
      </View>
      {!evidenceMode ? (
        <RecorderTools
          panel={panel}
          onPanel={setPanel}
          onVoice={() => void startVoice()}
          onNote={commitNote}
          onMeasurement={commitMeasurement}
        />
      ) : null}
    </View>
  );
}
