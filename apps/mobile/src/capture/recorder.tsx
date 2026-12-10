import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
} from "expo-audio";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, TextField } from "@scopesnap/ui-native";
import { measurementUnits, stillIntent, type MeasurementUnit } from "./decisions";
import {
  addLocalArea,
  getWalkthrough,
  listAreas,
  recoverInterruptedWalkthroughs,
  saveMeasurement,
  saveNote,
  savePhoto,
  saveRoom,
  saveVideoSegment,
  saveVoiceSegment,
  type AreaChoice,
  type WalkthroughView,
} from "./repository";

type Mode = "idle" | "video" | "voice";
type Panel = "note" | "measurement" | "room" | null;

const savedMessage = "The capture was not saved on this phone.";

export function Recorder({ walkthroughId }: { walkthroughId: string }) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = useMicrophonePermissions();
  const [walkthrough, setWalkthrough] = useState<WalkthroughView | null | undefined>(undefined);
  const [mode, setMode] = useState<Mode>("idle");
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState("");
  const [measurement, setMeasurement] = useState("");
  const [unit, setUnit] = useState<MeasurementUnit>("ft");
  const [roomLabel, setRoomLabel] = useState("");
  const [areas, setAreas] = useState<AreaChoice[]>([]);
  const modeRef = useRef<Mode>("idle");
  const mounted = useRef(true);
  const startedAt = useRef<string>("");
  const startedMs = useRef(0);
  const bookmarks = useRef<{ offsetMs: number }[]>([]);
  const saving = useRef(false);
  const stopVoiceRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const recovered = recoverInterruptedWalkthroughs();
    if (recovered.includes(walkthroughId)) {
      router.replace(`/review/${walkthroughId}`);
      return;
    }
    const current = getWalkthrough(walkthroughId);
    setWalkthrough(current);
    if (current) {
      setAreas(listAreas(current.projectId));
    }
  }, [walkthroughId]);

  function refresh() {
    const current = getWalkthrough(walkthroughId);
    if (mounted.current) {
      setWalkthrough(current);
      if (current) {
        setAreas(listAreas(current.projectId));
      }
    }
  }

  async function finishVoice() {
    if (modeRef.current !== "voice" || saving.current) {
      return;
    }
    modeRef.current = "idle";
    if (mounted.current) {
      setMode("idle");
    }
    saving.current = true;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        if (mounted.current) {
          setNotice(savedMessage);
        }
        return;
      }
      await saveVoiceSegment({
        walkthroughId,
        cacheUri: uri,
        startedAt: startedAt.current,
        durationMs: Date.now() - startedMs.current,
      });
      refresh();
    } catch {
      if (mounted.current) {
        setNotice(savedMessage);
      }
    } finally {
      saving.current = false;
    }
  }

  stopVoiceRef.current = finishVoice;

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        return;
      }
      if (modeRef.current === "video" || modeRef.current === "voice") {
        setNotice("Recording cannot continue in the background.");
      }
      if (modeRef.current === "video") {
        cameraRef.current?.stopRecording();
      }
      if (modeRef.current === "voice") {
        void stopVoiceRef.current();
      }
    });
    return () => {
      mounted.current = false;
      subscription.remove();
      if (modeRef.current === "video") {
        cameraRef.current?.stopRecording();
      }
      if (modeRef.current === "voice") {
        void stopVoiceRef.current();
      }
    };
  }, [walkthroughId]);

  async function startVideo() {
    if (!cameraRef.current || modeRef.current !== "idle" || saving.current) {
      return;
    }
    bookmarks.current = [];
    startedAt.current = new Date().toISOString();
    startedMs.current = Date.now();
    modeRef.current = "video";
    setMode("video");
    setNotice("");
    try {
      const result = await cameraRef.current.recordAsync();
      const marks = bookmarks.current;
      const durationMs = Date.now() - startedMs.current;
      const started = startedAt.current;
      modeRef.current = "idle";
      if (mounted.current) {
        setMode("idle");
      }
      if (!result?.uri) {
        if (mounted.current) {
          setNotice(savedMessage);
        }
        return;
      }
      saving.current = true;
      await saveVideoSegment({
        walkthroughId,
        cacheUri: result.uri,
        startedAt: started,
        durationMs,
        bookmarks: marks,
      });
      refresh();
    } catch {
      modeRef.current = "idle";
      if (mounted.current) {
        setMode("idle");
        setNotice(savedMessage);
      }
    } finally {
      saving.current = false;
      bookmarks.current = [];
    }
  }

  function stopVideo() {
    if (modeRef.current !== "video") {
      return;
    }
    cameraRef.current?.stopRecording();
  }

  async function startVoice() {
    if (modeRef.current !== "idle" || saving.current) {
      return;
    }
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setNotice(`Microphone: ${permission.status}.`);
      return;
    }
    startedAt.current = new Date().toISOString();
    startedMs.current = Date.now();
    modeRef.current = "voice";
    setMode("voice");
    setNotice("");
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      modeRef.current = "idle";
      setMode("idle");
      setNotice(savedMessage);
    }
  }

  function addBookmark() {
    if (modeRef.current !== "video") {
      return;
    }
    bookmarks.current = [...bookmarks.current, { offsetMs: Date.now() - startedMs.current }];
    setNotice("Bookmark saved with this segment when the recording stops.");
  }

  async function takePhoto() {
    if (!cameraRef.current || modeRef.current !== "idle" || saving.current) {
      return;
    }
    saving.current = true;
    try {
      const picture = await cameraRef.current.takePictureAsync();
      if (!picture?.uri) {
        setNotice(savedMessage);
        return;
      }
      await savePhoto(walkthroughId, picture.uri);
      setNotice("");
      refresh();
    } catch {
      setNotice(savedMessage);
    } finally {
      saving.current = false;
    }
  }

  function onStill() {
    const intent = stillIntent(modeRef.current === "video");
    if (intent === "bookmark") {
      addBookmark();
      return;
    }
    void takePhoto();
  }

  function commitNote() {
    try {
      saveNote(walkthroughId, note);
      setNote("");
      setPanel(null);
      setNotice("");
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : savedMessage);
    }
  }

  function commitMeasurement() {
    try {
      saveMeasurement(walkthroughId, measurement, unit);
      setMeasurement("");
      setPanel(null);
      setNotice("");
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : savedMessage);
    }
  }

  function chooseRoom(areaId: string, label: string) {
    try {
      saveRoom(walkthroughId, areaId, label);
      setRoomLabel("");
      setPanel(null);
      setNotice("");
      refresh();
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : savedMessage);
    }
  }

  function commitTypedRoom() {
    if (!walkthrough) {
      return;
    }
    try {
      const area = addLocalArea(walkthrough.projectId, roomLabel);
      chooseRoom(area.areaId, area.name);
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : savedMessage);
    }
  }

  async function openReview() {
    if (modeRef.current === "video") {
      stopVideo();
    }
    if (modeRef.current === "voice") {
      await finishVoice();
    }
    router.push(`/review/${walkthroughId}`);
  }

  if (walkthrough === undefined) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-5">
        <Text className="font-sans text-base text-muted">Opening the walkthrough…</Text>
      </View>
    );
  }

  if (!walkthrough) {
    return (
      <View className="flex-1 justify-center bg-background px-5">
        <Text className="font-sans text-base text-muted">This walkthrough is not on this phone.</Text>
      </View>
    );
  }

  if (!walkthrough.canRecord) {
    return (
      <View className="flex-1 justify-center gap-4 bg-background px-5">
        <Text className="font-display text-3xl text-foreground">{walkthrough.projectName}</Text>
        <Text className="font-sans text-base text-muted">Your role cannot record.</Text>
        <Button label="Open review" onPress={() => router.push(`/review/${walkthroughId}`)} />
      </View>
    );
  }

  if (walkthrough.status !== "recording") {
    return (
      <View className="flex-1 justify-center gap-4 bg-background px-5">
        <Text className="font-display text-3xl text-foreground">{walkthrough.projectName}</Text>
        <Text className="font-sans text-base text-muted">This walkthrough is in review.</Text>
        <Button label="Open review" onPress={() => router.push(`/review/${walkthroughId}`)} />
      </View>
    );
  }

  if (!cameraPermission || !microphonePermission) {
    return (
      <View className="flex-1 justify-center bg-background px-5">
        <Text className="font-sans text-base text-muted">Checking camera and microphone access…</Text>
      </View>
    );
  }

  if (!cameraPermission.granted || !microphonePermission.granted) {
    return (
      <View className="flex-1 justify-center gap-4 bg-background px-5" style={{ paddingTop: insets.top }}>
        <Text className="font-sans text-base text-foreground">
          Camera: {cameraPermission.status}. Microphone: {microphonePermission.status}.
        </Text>
        <Button
          label="Allow camera and microphone"
          onPress={() => {
            void requestCameraPermission();
            void requestMicrophonePermission();
          }}
        />
      </View>
    );
  }

  const recordingVideo = mode === "video";

  return (
    <View className="flex-1 bg-background">
      <CameraView ref={cameraRef} facing="back" mode="video" mute={false} style={{ flex: 1 }} />
      <View className="absolute right-4 left-4 gap-2" style={{ top: insets.top + 12 }}>
        <View className="rounded-md bg-surface px-4 py-3">
          <Text className="font-sans text-base text-foreground">{walkthrough.projectName}</Text>
          <Text className="mt-1 font-sans text-sm text-muted">
            {walkthrough.activeAreaName ?? "No room selected"}
          </Text>
          {recordingVideo ? (
            <Text className="mt-1 font-sans text-sm text-recording">Recording</Text>
          ) : null}
          {notice ? <Text className="mt-1 font-sans text-sm text-muted">{notice}</Text> : null}
        </View>
      </View>
      <View className="absolute right-4 left-4 flex-row flex-wrap gap-3" style={{ bottom: insets.bottom + 12 }}>
        {recordingVideo ? (
          <Pressable
            accessibilityRole="button"
            onPress={stopVideo}
            className="min-h-12 items-center justify-center rounded-md bg-recording px-4"
          >
            <Text className="font-sans text-base text-primary-foreground">Stop</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={mode !== "idle"}
            onPress={() => void startVideo()}
            className="min-h-12 items-center justify-center rounded-md bg-recording px-4 disabled:opacity-50"
          >
            <Text className="font-sans text-base text-primary-foreground">Record</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={!recordingVideo && mode !== "idle"}
          onPress={onStill}
          className="min-h-12 items-center justify-center rounded-md bg-surface px-4 disabled:opacity-50"
        >
          <Text className="font-sans text-base text-foreground">
            {recordingVideo ? "Bookmark" : "Photo"}
          </Text>
        </Pressable>
        {mode === "voice" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void finishVoice()}
            className="min-h-12 items-center justify-center rounded-md bg-surface px-4"
          >
            <Text className="font-sans text-base text-foreground">Stop voice note</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={mode !== "idle"}
            onPress={() => void startVoice()}
            className="min-h-12 items-center justify-center rounded-md bg-surface px-4 disabled:opacity-50"
          >
            <Text className="font-sans text-base text-foreground">Voice note</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={mode !== "idle"}
          onPress={() => setPanel("note")}
          className="min-h-12 items-center justify-center rounded-md bg-surface px-4 disabled:opacity-50"
        >
          <Text className="font-sans text-base text-foreground">Note</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={mode !== "idle"}
          onPress={() => setPanel("measurement")}
          className="min-h-12 items-center justify-center rounded-md bg-surface px-4 disabled:opacity-50"
        >
          <Text className="font-sans text-base text-foreground">Measurement</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={mode !== "idle"}
          onPress={() => setPanel("room")}
          className="min-h-12 items-center justify-center rounded-md bg-surface px-4 disabled:opacity-50"
        >
          <Text className="font-sans text-base text-foreground">Room</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void openReview()}
          className="min-h-12 items-center justify-center rounded-md bg-surface px-4"
        >
          <Text className="font-sans text-base text-foreground">Review</Text>
        </Pressable>
      </View>
      {panel ? (
        <ScrollView
          className="bg-background"
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          contentContainerStyle={{
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingHorizontal: 20,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="gap-4">
          {panel === "note" ? (
            <>
              <TextField label="Note" value={note} onChangeText={setNote} placeholder="What did you see?" />
              <Button label="Save note" onPress={commitNote} />
            </>
          ) : null}
          {panel === "measurement" ? (
            <>
              <TextField
                label="Measurement"
                value={measurement}
                onChangeText={setMeasurement}
                placeholder="12.5"
              />
              <View className="flex-row flex-wrap gap-3">
                {measurementUnits.map((choice) => (
                  <Pressable
                    key={choice}
                    accessibilityRole="button"
                    onPress={() => setUnit(choice)}
                    className={
                      choice === unit
                        ? "min-h-12 items-center justify-center rounded-md bg-primary px-4"
                        : "min-h-12 items-center justify-center rounded-md bg-surface px-4"
                    }
                  >
                    <Text
                      className={
                        choice === unit
                          ? "font-sans text-base text-primary-foreground"
                          : "font-sans text-base text-foreground"
                      }
                    >
                      {choice}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Button label="Save measurement" onPress={commitMeasurement} />
            </>
          ) : null}
          {panel === "room" ? (
            <>
              {areas.map((area) => (
                <Pressable
                  key={area.areaId}
                  accessibilityRole="button"
                  onPress={() => chooseRoom(area.areaId, area.name)}
                  className="min-h-12 justify-center rounded-md border border-border bg-surface px-4"
                >
                  <Text className="font-sans text-base text-foreground">{area.name}</Text>
                </Pressable>
              ))}
              <TextField label="Or type a room" value={roomLabel} onChangeText={setRoomLabel} placeholder="Kitchen" />
              <Button label="Use this room" onPress={commitTypedRoom} />
            </>
          ) : null}
          <Button label="Close" onPress={() => setPanel(null)} />
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}
