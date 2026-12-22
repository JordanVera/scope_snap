import { createId } from "@scopesnap/domain";
import {
  Banner,
  Button,
  Card,
  Chip,
  LoadingState,
  SectionHeader,
  Sheet,
  TextField,
} from "@scopesnap/ui-native";
import type { RoomsReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import {
  addRoom,
  defaultSplitMs,
  formatClock,
  mergeIntoPrevious,
  removeRoom,
  renameRoom,
  roomDurationMs,
  roomListIssue,
  splitBounds,
  splitRoom,
  toConfirmInput,
  type EditableRoom,
} from "./room-edit";

type Client = ReturnType<typeof createMobileClient>;
type Load =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; review: RoomsReview; rooms: EditableRoom[] };

const stepMs = 5000;

function toEditable(review: RoomsReview): EditableRoom[] {
  return review.rooms
    .filter((room) => room.status === "PROPOSED" || room.status === "CONFIRMED")
    .map((room) => ({
      id: room.id,
      name: room.name,
      ranges: room.ranges,
      needsReview: room.needsReview,
      announcedByVoice: room.announcedByVoice,
      confidence: room.confidence,
      announcement: room.announcement,
      thumbnailUrl: room.thumbnailUrl,
    }));
}

function roomTimes(room: EditableRoom): string {
  if (room.ranges.length === 0) {
    return "Added by hand";
  }
  const spans = room.ranges
    .map((range) => `${formatClock(range.startMs)}–${formatClock(range.endMs)}`)
    .join(", ");
  return `${spans} (${formatClock(roomDurationMs(room))} total)`;
}

function confirmFailure(error: unknown): string {
  if (error instanceof TRPCClientError && error.data?.code === "BAD_REQUEST") {
    return error.message;
  }
  if (error instanceof TRPCClientError && error.data?.code === "FORBIDDEN") {
    return "Your role cannot change rooms.";
  }
  return "Rooms were not saved. Check your connection and try again.";
}

/**
 * Optional room editor after scope is drafted. A person can rename, merge, split, remove or
 * add rooms, then save to redraft suggested scope.
 */
export function RoomConfirmation({
  client,
  walkthroughId,
  isCurrentCompany,
  onConfirmed,
}: {
  client: Client;
  walkthroughId: string;
  isCurrentCompany: () => boolean;
  onConfirmed: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [newRoom, setNewRoom] = useState("");
  const [splitting, setSplitting] = useState<{ id: string; atMs: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ kind: "loading" });
    client.rooms.review
      .query({ walkthroughId }, { signal: controller.signal })
      .then((review) => {
        if (!controller.signal.aborted) {
          setLoad({ kind: "ready", review, rooms: toEditable(review) });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ kind: "error" });
      });
    return () => controller.abort();
  }, [client, walkthroughId, reloadKey]);

  useEffect(() => () => operation.current?.abort(), []);

  const edit = useCallback((change: (rooms: EditableRoom[]) => EditableRoom[]) => {
    setMessage(null);
    setLoad((current) =>
      current.kind === "ready" ? { ...current, rooms: change(current.rooms) } : current,
    );
  }, []);

  if (load.kind === "loading") {
    return <LoadingState label="Loading rooms" />;
  }
  if (load.kind === "error") {
    return (
      <Banner
        title="Could not load rooms"
        tone="warning"
        action={
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => setReloadKey((value) => value + 1)}
          />
        }
      />
    );
  }

  const { review, rooms } = load;
  const editable = review.canConfirm && (review.state === "confirmed" || review.state === "none" || review.state === "awaiting_confirmation");
  const issue = roomListIssue(rooms);
  const splitTarget = splitting ? rooms.find((room) => room.id === splitting.id) : undefined;
  const splitLimits = splitTarget ? splitBounds(splitTarget) : null;

  const confirm = async () => {
    if (!editable || saving || issue) return;
    if (!isCurrentCompany()) {
      setMessage("The active company changed. Open this walkthrough again.");
      return;
    }
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setMessage(null);
    try {
      await client.rooms.confirm.mutate(
        { walkthroughId, rooms: toConfirmInput(rooms) },
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) onConfirmed();
    } catch (error) {
      if (!controller.signal.aborted) setMessage(confirmFailure(error));
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  };

  return (
    <View className="gap-3">
      <SectionHeader
        title={
          rooms.length === 1 ? "1 room" : `${rooms.length} rooms`
        }
        detail={
          editable
            ? "Rename, merge, split or remove rooms if they do not match the house. Saving redrafts suggested scope."
            : "These rooms were accepted from the walkthrough."
        }
      />
      {review.mock ? (
        <Banner
          title="Sample rooms"
          tone="warning"
          detail="AI is not configured, so these rooms are samples and were not read from your video."
        />
      ) : null}
      {rooms.length === 0 ? (
        <Banner
          title="No rooms left"
          tone="warning"
          detail="Add a room below if the visit needs one."
        />
      ) : null}
      {rooms.map((room, index) => (
        <Card key={room.id}>
          <View className="flex-row gap-3">
            {room.thumbnailUrl ? (
              <Image
                source={{ uri: room.thumbnailUrl }}
                accessibilityLabel={`Frame from ${room.name || "this room"}`}
                className="h-20 w-20 rounded-md bg-surface-2"
              />
            ) : null}
            <View className="flex-1 gap-2">
              <View className="flex-row flex-wrap gap-2">
                <Chip
                  label={room.announcedByVoice ? "Announced" : "Seen in video"}
                  tone={room.announcedByVoice ? "success" : "warning"}
                />
                {room.needsReview ? <Chip label="Check this one" tone="warning" /> : null}
                {room.confidence < 60 ? <Chip label={`${room.confidence}% sure`} /> : null}
              </View>
              <Text className="font-sans text-sm text-muted">{roomTimes(room)}</Text>
            </View>
          </View>
          {room.announcement ? (
            <Text className="font-sans text-sm text-muted">“{room.announcement}”</Text>
          ) : null}
          {editable ? (
            <>
              <TextField
                label="Room name"
                value={room.name}
                maxLength={80}
                onChangeText={(text) => edit((list) => renameRoom(list, room.id, text))}
                autoCapitalize="words"
              />
              <View className="flex-row flex-wrap gap-2">
                {index > 0 ? (
                  <Button
                    label="Merge with room above"
                    variant="secondary"
                    onPress={() => edit((list) => mergeIntoPrevious(list, room.id))}
                  />
                ) : null}
                {splitBounds(room) ? (
                  <Button
                    label="Split…"
                    variant="secondary"
                    onPress={() => {
                      const atMs = defaultSplitMs(room);
                      if (atMs !== null) setSplitting({ id: room.id, atMs });
                    }}
                  />
                ) : null}
                <Button
                  label="Remove"
                  variant="ghost"
                  onPress={() => edit((list) => removeRoom(list, room.id))}
                />
              </View>
            </>
          ) : (
            <Text className="font-sans text-base text-foreground">{room.name}</Text>
          )}
        </Card>
      ))}
      {editable ? (
        <Card>
          <TextField
            label="Add a room"
            helper="For a room that was not found. It has no video, so describe it with notes or photos."
            value={newRoom}
            maxLength={80}
            onChangeText={setNewRoom}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => {
              edit((list) => addRoom(list, createId(), newRoom));
              setNewRoom("");
            }}
          />
          <Button
            label="Add room"
            variant="secondary"
            disabled={!newRoom.trim()}
            onPress={() => {
              edit((list) => addRoom(list, createId(), newRoom));
              setNewRoom("");
            }}
          />
        </Card>
      ) : null}
      {issue ? <Banner title={issue} tone="warning" /> : null}
      {message ? <Banner title={message} tone="danger" /> : null}
      {editable ? (
        <Button
          label="Save rooms"
          busy={saving}
          disabled={Boolean(issue)}
          onPress={confirm}
        />
      ) : null}
      {splitting && splitTarget && splitLimits ? (
        <Sheet
          title={`Split ${splitTarget.name || "room"}`}
          detail="Choose when the next room starts. Video before this time stays in this room."
          onClose={() => setSplitting(null)}
          footer={
            <>
              <Button
                label="Split here"
                onPress={() => {
                  edit((list) =>
                    splitRoom(
                      list,
                      splitting.id,
                      splitting.atMs,
                      createId(),
                      `${splitTarget.name.trim() || "Room"} (second part)`,
                    ),
                  );
                  setSplitting(null);
                }}
              />
              <Button label="Cancel" variant="ghost" onPress={() => setSplitting(null)} />
            </>
          }
        >
          <Text className="font-sans text-2xl text-foreground">{formatClock(splitting.atMs)}</Text>
          <View className="flex-row gap-2">
            <Button
              label="Back 5 s"
              variant="secondary"
              disabled={splitting.atMs - stepMs < splitLimits.minMs}
              onPress={() =>
                setSplitting({
                  id: splitting.id,
                  atMs: Math.max(splitLimits.minMs, splitting.atMs - stepMs),
                })
              }
            />
            <Button
              label="Forward 5 s"
              variant="secondary"
              disabled={splitting.atMs + stepMs > splitLimits.maxMs}
              onPress={() =>
                setSplitting({
                  id: splitting.id,
                  atMs: Math.min(splitLimits.maxMs, splitting.atMs + stepMs),
                })
              }
            />
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}
