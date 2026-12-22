import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  CaptureTimelineRow,
  Chip,
  EmptyState,
  ListRow,
  LoadingState,
  Screen,
  SectionHeader,
  Segmented,
} from "@scopesnap/ui-native";
import { router, useIsFocused } from "expo-router";
import type { PipelinePhase } from "@scopesnap/validators";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Text, View } from "react-native";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";
import { LocalMedia } from "./playback";
import {
  finishWalkthrough,
  getCompanyWalkthrough,
  leaveWalkthrough,
  listTimeline,
  readActiveOrganizationId,
  recoverInterruptedWalkthroughs,
  visitUploadsRemaining,
  walkthroughHasMedia,
  walkthroughSyncStatus,
  type TimelineRow,
  type WalkthroughView,
} from "./repository";
import {
  processingNotConfiguredMessage,
  storageNotConfiguredMessage,
} from "./sync-engine";
import { PipelineLoaderModal, PipelineStatus } from "./pipeline-status";
import { RoomConfirmation } from "./room-confirmation";
import { ScopeApprovalList } from "./scope-approval";
import { useEvidence } from "./use-evidence";
import { usePipelineProgress } from "./use-pipeline-progress";

const labels: Record<TimelineRow["kind"], string> = {
  video: "Video",
  photo: "Photo",
  bookmark: "Bookmark",
  voice: "Voice note",
  note: "Note",
  measurement: "Measurement",
  room: "Room",
};

type ReviewProps = { walkthroughId: string; onBack: () => void };
type LocalReview =
  | { kind: "loading" | "uncached" | "missing" | "error" }
  | {
      kind: "ready";
      walkthrough: WalkthroughView;
      rows: TimelineRow[];
      syncStatus: string | null;
      remaining: number;
    };

function readLocalReview(orgId: string, walkthroughId: string): LocalReview {
  try {
    if (!readActiveOrganizationId(orgId)) return { kind: "uncached" };
    recoverInterruptedWalkthroughs();
    const walkthrough = getCompanyWalkthrough(orgId, walkthroughId);
    return walkthrough
      ? {
          kind: "ready",
          walkthrough,
          rows: listTimeline(walkthroughId),
          syncStatus: walkthroughSyncStatus(walkthroughId),
          remaining: visitUploadsRemaining(walkthroughId),
        }
      : { kind: "missing" };
  } catch {
    return { kind: "error" };
  }
}

function captureTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      });
}

function rowSyncStatus(status: TimelineRow["syncStatus"]): string | undefined {
  switch (status) {
    case "local_only":
    case "pending":
    case "synchronizing":
    case "uploaded":
    case "processing":
    case "synchronized":
    case "requires_attention":
    case "failed":
      return status;
    default:
      return undefined;
  }
}

function ReviewTimelineRow({
  row,
  walkthroughId,
  open,
  onToggle,
}: {
  row: TimelineRow;
  walkthroughId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const status = rowSyncStatus(row.syncStatus);
  return (
    <CaptureTimelineRow
      title={labels[row.kind]}
      time={captureTime(row.createdAt)}
      status={status}
      detail={row.detail}
    >
      {!status ? <Chip label="Sync status unavailable" /> : null}
      {row.syncError ? (
        <Text className="font-sans text-sm text-muted">
          {status === "pending"
            ? "The last sync attempt did not finish."
            : status === "uploaded"
              ? "Upload was accepted, but media processing is not confirmed."
              : "Sync did not complete for this item."}
        </Text>
      ) : null}
      {row.kind === "video" || row.kind === "voice" || row.kind === "photo" ? (
        <LocalMedia
          kind={row.kind}
          relativePath={row.relativePath}
          walkthroughId={walkthroughId}
          open={open}
          onToggle={onToggle}
        />
      ) : null}
    </CaptureTimelineRow>
  );
}

function ActiveReview({ walkthroughId, onBack, orgId }: ReviewProps & { orgId: string }) {
  const session = useCompanySession();
  const { client, isCurrentCompany } = session;
  const connection = useFieldConnection();
  const [local, setLocal] = useState<LocalReview>({ kind: "loading" });
  const [actionError, setActionError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [section, setSection] = useState<"evidence" | "scope">("evidence");
  const [activeMedia, setActiveMedia] = useState<string | null>(null);
  const [phase, setPhase] = useState<PipelinePhase | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const lastPhase = useRef<PipelinePhase | null>(null);
  const followRun = useRef(false);

  const onPhase = useCallback((next: PipelinePhase) => {
    setPhase(next);
    if (next !== "ready_for_review") followRun.current = true;
    // An already completed review opened from Estimates still starts on Evidence.
    if (next === "ready_for_review" && lastPhase.current !== "ready_for_review") {
      if (followRun.current) setSection("scope");
      followRun.current = false;
      setGeneration((value) => value + 1);
    }
    lastPhase.current = next;
  }, []);

  const roomsRevised = useCallback(() => {
    lastPhase.current = "drafting_scope";
    setPhase("drafting_scope");
    followRun.current = true;
    setPollKey((value) => value + 1);
  }, []);

  const refreshLocal = useCallback(() => {
    setLocal(readLocalReview(orgId, walkthroughId));
  }, [orgId, walkthroughId]);
  const reload = useCallback(() => {
    refreshLocal();
    setGeneration((value) => value + 1);
  }, [refreshLocal]);

  const needsSync =
    local.kind === "ready" &&
    local.walkthrough.status === "review" &&
    (!local.walkthrough.uploadsMarked || local.remaining > 0);
  const evidence = useEvidence({
    orgId,
    walkthroughId,
    session,
    needsSync,
    online: connection === "available",
    refresh: refreshLocal,
    onSubmitted: () => {
      setSubmitted(true);
      followRun.current = true;
      lastPhase.current = null;
      setPhase(null);
      setActiveMedia(null);
      setPollKey((value) => value + 1);
    },
  });

  useEffect(() => {
    refreshLocal();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") reload();
    });
    return () => subscription.remove();
  }, [refreshLocal, reload]);

  const projectId = local.kind === "ready" ? local.walkthrough.projectId : null;
  useEffect(() => {
    if (!projectId || connection !== "available" || !isCurrentCompany()) return;
    let live = true;
    void import("./hydrate-gallery")
      .then(({ hydrateProjectEvidence }) => hydrateProjectEvidence(client, projectId))
      .then((nextId) => {
        if (!live) return;
        if (
          nextId &&
          nextId !== walkthroughId &&
          !walkthroughHasMedia(walkthroughId) &&
          walkthroughHasMedia(nextId)
        ) {
          router.replace(`/review/${nextId}`);
          return;
        }
        refreshLocal();
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, connection, isCurrentCompany, projectId, refreshLocal, walkthroughId]);

  const readyReview = local.kind === "ready" ? local : null;
  const configurationError =
    readyReview?.rows.find(
      ({ syncError }) =>
        syncError === storageNotConfiguredMessage ||
        syncError === processingNotConfiguredMessage,
    )?.syncError ?? null;
  const pipeline = usePipelineProgress({
    client,
    walkthroughId,
    pollKey,
    enabled: readyReview
      ? evidence.saving || readyReview.walkthrough.status !== "recording"
      : false,
    onPhase,
    remaining: readyReview?.remaining ?? 0,
    saving: evidence.saving,
    online: connection === "available",
    syncing: evidence.syncing,
    submitted,
    configurationError,
  });

  if (local.kind !== "ready") {
    return (
      <Screen title="Review" eyebrow="Walkthrough" onBack={onBack} safeBottom scroll>
        {local.kind === "loading" ? (
          <LoadingState label="Opening saved walkthrough" />
        ) : local.kind === "uncached" ? (
          <EmptyState
            title="Active company not saved on this phone"
            detail="Open Capture while online to save access for this company, then try again."
            action={
              <Button
                label="Open Capture"
                variant="secondary"
                onPress={() => router.dismissTo("/(tabs)/capture")}
              />
            }
          />
        ) : local.kind === "error" ? (
          <Banner
            title="Could not read the saved walkthrough"
            tone="danger"
            action={<Button label="Try again" variant="secondary" onPress={reload} />}
          />
        ) : (
          <EmptyState
            title="Walkthrough unavailable"
            detail="This walkthrough isn’t saved on this phone for the active company."
          />
        )}
      </Screen>
    );
  }

  const { walkthrough, rows, syncStatus, remaining } = local;
  const recording = walkthrough.status === "recording";
  const selected = evidence.files.length > 0;
  const canAdd = walkthrough.canRecord && !walkthrough.uploadsMarked && !submitted;
  const unsynced = rows.some(
    (row) =>
      (row.kind === "video" || row.kind === "photo") &&
      (row.syncStatus === "pending" ||
        row.syncStatus === "local_only" ||
        row.syncStatus === "synchronizing"),
  );
  const submit =
    section === "evidence" &&
    canAdd &&
    (selected || (unsynced && (recording || !evidence.syncing)));
  const showProgress = evidence.saving || !recording;
  const returnToCamera = () => {
    const latest = readLocalReview(orgId, walkthroughId);
    if (
      latest.kind === "ready" &&
      latest.walkthrough.status === "recording" &&
      latest.walkthrough.canRecord &&
      isCurrentCompany()
    ) {
      router.dismissTo({
        pathname: "/walkthrough/[walkthroughId]",
        params: { walkthroughId },
      });
    } else {
      reload();
    }
  };
  const finishOrLeave = () => {
    setActionError(null);
    const latest = readLocalReview(orgId, walkthroughId);
    if (
      !isCurrentCompany() ||
      latest.kind !== "ready" ||
      latest.walkthrough.status !== walkthrough.status
    ) {
      reload();
      return;
    }
    try {
      if (recording) {
        finishWalkthrough(walkthroughId);
        reload();
      } else {
        leaveWalkthrough(walkthroughId);
        router.dismissTo("/(tabs)/capture");
      }
    } catch {
      setActionError(
        recording ? "The walkthrough could not be ended." : "Could not leave the review.",
      );
    }
  };

  return (
    <>
      <PipelineLoaderModal progress={pipeline} />
      <Screen
        key={evidence.saving ? "saving" : "review"}
        title={walkthrough.projectName}
        subtitle={[walkthrough.customerName, walkthrough.propertyName]
          .filter(Boolean)
          .join(" · ")}
        eyebrow="Walkthrough review"
        onBack={evidence.saving ? undefined : onBack}
        safeBottom
        scroll
        footer={
          <>
            {actionError ? <Banner title={actionError} tone="danger" /> : null}
            {submit || evidence.saving ? (
              <Button
                label={evidence.saving ? "Saving evidence" : "Submit evidence"}
                busy={evidence.saving}
                disabled={evidence.picking}
                onPress={evidence.submit}
              />
            ) : !selected ? (
              <Button
                label={recording ? "End walkthrough" : "Leave review"}
                variant="secondary"
                disabled={evidence.picking}
                onPress={finishOrLeave}
              />
            ) : (
              <Button
                label="Return to selected files"
                onPress={() => setSection("evidence")}
              />
            )}
            {recording && walkthrough.canRecord && !selected && !evidence.saving ? (
              <Button label="Open camera" variant="ghost" onPress={returnToCamera} />
            ) : null}
          </>
        }
      >
        <View className="flex-row flex-wrap gap-2">
          <Chip label={recording ? "Walkthrough open" : "Walkthrough ended"} />
          {connection === "offline" ? <Chip label="Offline" tone="offline" /> : null}
        </View>
        {walkthrough.interrupted ? (
          <Banner
            title="Recording interrupted"
            tone="warning"
            detail="The OS stopped the recording. Evidence saved before the interruption is still listed here."
          />
        ) : null}
        {showProgress ? (
          <View className="gap-3">
            <PipelineStatus
              progress={pipeline}
              showingScope={section === "scope"}
              remaining={remaining}
              configurationError={configurationError}
            />
            {needsSync &&
            !evidence.syncing &&
            !configurationError &&
            evidence.message &&
            !selected &&
            connection === "available" ? (
              <Banner title={evidence.message} tone="warning" />
            ) : null}
          </View>
        ) : null}
        <Segmented
          value={section}
          onChange={(next) => {
            setActiveMedia(null);
            setSection(next);
          }}
          options={[
            { value: "evidence", label: `Evidence (${rows.length})` },
            { value: "scope", label: "Scope" },
          ]}
        />
        {section === "evidence" ? (
          <>
            {evidence.error ? <Banner title={evidence.error} tone="warning" /> : null}
            {canAdd && !evidence.saving ? (
              <Card>
                <SectionHeader
                  title={
                    selected
                      ? `${evidence.files.length} selected`
                      : "Add walkthrough evidence"
                  }
                  detail="Photos and videos from your camera roll. Photos up to 30 MiB and videos up to 1 GiB each. Submit to save on this phone and sync."
                />
                {evidence.files.map((file, index) => (
                  <ListRow
                    key={file.uri}
                    title={
                      file.kind === "photo" ? `Photo ${index + 1}` : `Video ${index + 1}`
                    }
                    detail={`${(file.size / 1024 ** 2).toFixed(1)} MiB`}
                    trailing={
                      <Button
                        label="Remove"
                        variant="ghost"
                        disabled={evidence.picking}
                        onPress={() => evidence.remove(index)}
                      />
                    }
                  />
                ))}
                <Button
                  label={selected ? "Add more files" : "Add photos and videos"}
                  variant={submit ? "secondary" : "primary"}
                  busy={evidence.picking}
                  onPress={evidence.add}
                />
              </Card>
            ) : null}
            {rows.length ? <SectionHeader title="Saved on this phone" /> : null}
            {!rows.length && !canAdd && !evidence.saving ? (
              <EmptyState
                title="No evidence saved yet"
                detail="Photos, recordings, notes, and measurements appear here after they are saved."
              />
            ) : (
              rows.map((row) => (
                <ReviewTimelineRow
                  key={row.id}
                  walkthroughId={walkthroughId}
                  row={row}
                  open={activeMedia === row.id}
                  onToggle={() =>
                    setActiveMedia((current) => (current === row.id ? null : row.id))
                  }
                />
              ))
            )}
          </>
        ) : null}
        {section === "scope" && !evidence.saving ? (
          <View className="gap-3">
            <SectionHeader
              title={phase === "ready_for_review" ? "Ready for review" : "Scope review"}
              detail="Suggestions need approval before they enter the draft estimate."
            />
            {connection === "checking" ? (
              <LoadingState label="Checking connection for scope review" />
            ) : connection === "offline" ? (
              <Banner
                title="Offline"
                tone="offline"
                detail="Local capture is available in Evidence. Reconnect to load scope suggestions and check pricing."
              />
            ) : !recording &&
              !remaining &&
              (phase === "ready_for_review" || phase === "failed") ? (
              <>
                {phase === "ready_for_review" && connection === "available" ? (
                  <RoomConfirmation
                    client={client}
                    walkthroughId={walkthroughId}
                    isCurrentCompany={isCurrentCompany}
                    onConfirmed={roomsRevised}
                  />
                ) : null}
                <ScopeApprovalList
                  key={generation}
                  client={client}
                  walkthroughId={walkthroughId}
                  projectId={walkthrough.projectId}
                  syncStatus={syncStatus}
                  isCurrentCompany={isCurrentCompany}
                  onRefresh={reload}
                />
              </>
            ) : recording ? (
              <Banner title="Finish the walkthrough to start scope review." />
            ) : null}
          </View>
        ) : null}
      </Screen>
    </>
  );
}

export function ReviewScreen({ walkthroughId, onBack }: ReviewProps) {
  const focused = useIsFocused();
  const { isLoaded, isSignedIn, orgId, orgRole, sessionId, userId } = useAuth();

  if (!focused || !isLoaded) {
    return (
      <Screen title="Review" onBack={onBack} safeBottom>
        <LoadingState label="Opening saved walkthrough" />
      </Screen>
    );
  }
  if (!isSignedIn || !sessionId || !userId || !orgId) {
    return (
      <Screen title="Review" onBack={onBack} safeBottom scroll>
        <EmptyState
          title="Select a company to review"
          detail="Sign in and select the company that owns this walkthrough."
        />
      </Screen>
    );
  }
  return (
    <ActiveReview
      key={JSON.stringify([orgId, orgRole, userId, sessionId, walkthroughId])}
      orgId={orgId}
      walkthroughId={walkthroughId}
      onBack={onBack}
    />
  );
}
