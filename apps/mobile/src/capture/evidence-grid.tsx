import {
  Banner,
  Button,
  chromeBottomInset,
  chromeTopInset,
  EmptyState,
  GlassSurface,
  IconButton,
  TopBar,
  useFieldTheme,
} from "@scopesnap/ui-native";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { StatusBar } from "expo-status-bar";
import {
  createVideoPlayer,
  useVideoPlayer,
  VideoView,
  type VideoThumbnail,
} from "expo-video";
import {
  Check,
  ImageIcon,
  Images,
  Trash2,
  Video,
  X,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  evidenceDuration,
  selectedEvidence,
  type EvidenceGridItem,
  type EvidenceItem,
} from "./evidence-grid-model";
import { captureFile } from "./files";

function localUri(walkthroughId: string, path: string | null): string | null {
  const [folder, visit, name, extra] = path?.split("/") ?? [];
  if (
    !path ||
    folder !== "walkthroughs" ||
    visit !== walkthroughId ||
    !name ||
    !/^[a-z0-9-]+\.[a-z0-9]+$/i.test(name) ||
    extra !== undefined
  )
    return null;

  try {
    const file = captureFile(path);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

function VideoThumbnailImage({ uri }: { uri: string }) {
  const [thumbnail, setThumbnail] = useState<VideoThumbnail | null>(null);

  useEffect(() => {
    const player = createVideoPlayer(null);
    let active = true;
    void (async () => {
      try {
        await player.replaceAsync(uri);
        if (!active) return;
        const [frame] = await player.generateThumbnailsAsync(0, {
          maxWidth: 384,
          maxHeight: 384,
        });
        if (active && frame) setThumbnail(frame);
      } catch {
        // The tile retains its video glyph if the clip cannot make a thumbnail.
      } finally {
        player.release();
      }
    })();
    return () => {
      active = false;
    };
  }, [uri]);

  return thumbnail ? (
    <Image source={thumbnail} style={StyleSheet.absoluteFill} contentFit="cover" />
  ) : null;
}

function EvidenceTile({
  item,
  uri,
  selecting,
  selected,
  onPress,
}: {
  item: EvidenceGridItem;
  uri: string | null;
  selecting: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useFieldTheme();
  const duration = item.kind === "video" ? evidenceDuration(item.detail) : null;
  const mediaName = item.kind === "video" ? "Video" : "Photo";
  const label = [mediaName, duration, new Date(item.createdAt).toLocaleString()]
    .filter(Boolean)
    .join(", ");
  const Icon = item.kind === "video" ? Video : ImageIcon;

  return (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={label}
      accessibilityHint={selecting ? undefined : "Open preview"}
      accessibilityState={selecting ? { checked: selected } : undefined}
      className="aspect-square w-full items-center justify-center overflow-hidden bg-surface-2"
      onPress={onPress}
    >
      <Icon color={theme.muted} size={26} />
      {uri && item.kind === "photo" ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="none"
        />
      ) : uri ? (
        <VideoThumbnailImage key={uri} uri={uri} />
      ) : null}
      {item.kind === "video" ? (
        <View className="absolute right-1 bottom-1 flex-row items-center gap-1 rounded-sm bg-black/80 px-1.5 py-0.5">
          <Video size={12} color="#fff" />
          {duration ? (
            <Text
              className="font-sans text-xs text-white"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {duration}
            </Text>
          ) : null}
        </View>
      ) : null}
      {selecting ? (
        <View
          className={
            selected
              ? "absolute top-2 right-2 size-7 items-center justify-center rounded-full border-2 border-white bg-primary"
              : "absolute top-2 right-2 size-7 rounded-full border-2 border-white bg-black/50"
          }
        >
          {selected ? <Check color={theme.onAction} size={17} strokeWidth={3} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function EvidenceVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.allowsExternalPlayback = false;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  if (status === "error") return <PreviewUnavailable />;

  return (
    <VideoView player={player} nativeControls contentFit="contain" style={{ flex: 1 }} />
  );
}

function PreviewUnavailable() {
  return (
    <View className="flex-1 justify-center px-6">
      <Banner
        title="Preview unavailable"
        detail="This file could not be opened on this phone."
        tone="warning"
      />
    </View>
  );
}

function EvidencePhoto({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <PreviewUnavailable />
  ) : (
    <Image
      accessibilityLabel="Evidence photo"
      source={{ uri }}
      contentFit="contain"
      cachePolicy="none"
      style={{ flex: 1 }}
      onError={() => setFailed(true)}
    />
  );
}

function EvidencePreview({
  item,
  uri,
  onClose,
}: {
  item: EvidenceGridItem;
  uri: string | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Modal animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar style="light" />
      <View
        accessibilityViewIsModal
        className="flex-1 bg-black"
        style={{
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        <View className="px-4 py-2">
          <GlassSurface
            radius={999}
            glassStyle="clear"
            style={{
              minHeight: 52,
              paddingHorizontal: 16,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text accessibilityRole="header" className="font-display text-xl text-white">
              {item.kind === "photo" ? "Photo" : "Video"}
            </Text>
            <IconButton
              label="Close preview"
              variant="camera"
              icon={<X color="#fff" size={22} />}
              onPress={onClose}
            />
          </GlassSurface>
        </View>
        {!uri ? (
          <PreviewUnavailable />
        ) : item.kind === "photo" ? (
          <EvidencePhoto key={uri} uri={uri} />
        ) : (
          <EvidenceVideo key={uri} uri={uri} />
        )}
      </View>
    </Modal>
  );
}

export function EvidenceGrid({
  walkthroughId,
  items,
  draft,
  canAdd,
  canRemove,
  canSubmit,
  picking,
  saving,
  removing,
  refreshing,
  notice,
  lead,
  onAdd,
  onRecord,
  onRemove,
  onSubmit,
  onBack,
  onRefresh,
}: {
  walkthroughId: string;
  items: EvidenceGridItem[];
  draft: boolean;
  canAdd: boolean;
  canRemove: boolean;
  canSubmit: boolean;
  picking: boolean;
  saving: boolean;
  removing: boolean;
  refreshing: boolean;
  notice?: ReactNode;
  lead?: ReactNode;
  onAdd: () => void;
  onRecord: () => void;
  onRemove: (items: EvidenceItem[]) => Promise<boolean>;
  onSubmit: () => void;
  onBack: () => void;
  onRefresh?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const theme = useFieldTheme();
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<ReadonlySet<string>>(() => new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = items.find(({ id }) => id === previewId);
  const selected = selectedEvidence(items, selection);
  const busy = picking || saving || removing;
  const selectMode = selecting && canRemove;
  const horizontal = { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 };
  const topPad = chromeTopInset(insets.top);
  const bottomPad = chromeBottomInset(insets.bottom);

  function clearSelection() {
    setSelecting(false);
    setSelection(new Set());
  }

  function toggle(id: string) {
    setSelection((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmRemoval() {
    if (!selected.length || busy) return;
    const count = selected.length === 1 ? "1 item" : `${selected.length} items`;
    Alert.alert(
      draft ? `Remove ${count}?` : `Permanently remove ${count}?`,
      draft
        ? "This removes the draft copies in ScopeSnap. Your Apple Photos library is unchanged."
        : "This removes ScopeSnap’s copies and marks the generated results out of date. Your Apple Photos library is unchanged.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: draft ? "Remove" : "Permanently remove",
          style: "destructive",
          onPress: () => {
            void onRemove(selected).then((removed) => {
              if (removed) clearSelection();
            });
          },
        },
      ],
    );
  }

  return (
    <View className="flex-1 bg-background">
      <TopBar
        title="Evidence"
        onBack={onBack}
        trailing={null}
        action={
          canRemove && (items.length > 0 || selectMode) ? (
            <Button
              label={selectMode ? "Done" : "Select"}
              variant="secondary"
              disabled={busy}
              onPress={selectMode ? clearSelection : () => setSelecting(true)}
            />
          ) : undefined
        }
      />
      <FlatList
        data={items}
        numColumns={3}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        refreshing={refreshing}
        onRefresh={onRefresh}
        keyExtractor={({ id }) => id}
        contentContainerStyle={{ ...horizontal, paddingTop: topPad, paddingBottom: 16 }}
        ListHeaderComponent={
          <View className="gap-3 pb-3">
            {lead}
            <Text className="font-sans text-sm text-muted" accessibilityLiveRegion="polite">
              {selectMode
                ? `${selected.length} selected`
                : `${items.length} ${items.length === 1 ? "item" : "items"}`}
            </Text>
            {selectMode ? (
              <Button
                label={
                  selected.length
                    ? `Remove selected (${selected.length})`
                    : "Remove selected"
                }
                variant="danger"
                icon={<Trash2 color="#fff" size={18} />}
                busy={removing}
                disabled={!selected.length || busy}
                onPress={confirmRemoval}
              />
            ) : canAdd ? (
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label="Add from Library"
                  variant="secondary"
                  icon={<Images color={theme.ink} size={18} />}
                  busy={picking}
                  disabled={saving || removing}
                  onPress={onAdd}
                />
                <Button
                  label="Record Video"
                  variant="secondary"
                  icon={<Video color={theme.ink} size={18} />}
                  disabled={busy}
                  onPress={onRecord}
                />
              </View>
            ) : null}
            {notice}
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            title="No photos or videos yet"
            detail={
              canAdd
                ? "Add from your library or record a video to get started."
                : undefined
            }
          />
        }
        renderItem={({ item }) => (
          <View style={styles.cell}>
            <EvidenceTile
              item={item}
              uri={localUri(walkthroughId, item.relativePath)}
              selecting={selectMode}
              selected={selection.has(item.id)}
              onPress={() => {
                if (busy) return;
                if (selectMode) toggle(item.id);
                else setPreviewId(item.id);
              }}
            />
          </View>
        )}
      />
      <View style={{ ...horizontal, paddingBottom: bottomPad }}>
        <GlassSurface radius={22} style={{ padding: 12 }}>
          <Button
            label="Submit"
            busy={saving}
            disabled={!canSubmit || busy || selectMode}
            onPress={onSubmit}
          />
        </GlassSurface>
      </View>
      {preview ? (
        <EvidencePreview
          item={preview}
          uri={localUri(walkthroughId, preview.relativePath)}
          onClose={() => setPreviewId(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { flexBasis: "33.3333%", padding: 1 },
});
