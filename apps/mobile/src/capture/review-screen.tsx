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
} from "@scopesnap/ui-native";
import { router, useIsFocused, usePreventRemove } from "expo-router";
import type { PipelinePhase } from "@scopesnap/validators";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, Text, View } from "react-native";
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
import { PipelineLoaderHost, PipelineStatus } from "./pipeline-status";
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
const IPhoneEvidenceReview = lazy(() =>
  import("./evidence-review").then(({ IPhoneEvidenceReview }) => ({
    default: IPhoneEvidenceReview,
  })),
);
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
  const [activeMedia, setActiveMedia] = useState<string | null>(null);
  const [phase, setPhase] = useState<PipelinePhase | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const lastPhase = useRef<PipelinePhase | null>(null);

  const onPhase = useCallback((next: PipelinePhase) => {
    setPhase(next);
    if (next === "ready_for_review" && lastPhase.current !== "ready_for_review") {
      setGeneration((value) => value + 1);
    }
    lastPhase.current = next;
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
  usePreventRemove(pipeline.current !== null, () => undefined);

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
  const hasEvidence = rows.length > 0 || selected;
  const waitingToStart = !walkthrough.uploadsMarked || phase === "not_started";
  const canGenerate =
    walkthrough.canRecord && !submitted && hasEvidence && waitingToStart;
  const showProgress = evidence.saving || !recording;
  const showScopeFirst = phase === "ready_for_review" || phase === "failed";
  const showFooter =
    Boolean(actionError) ||
    evidence.saving ||
    canGenerate ||
    (recording && walkthrough.canRecord);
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
  const leaveReview = () => {
    if (evidence.saving) return;
    try {
      const latest = readLocalReview(orgId, walkthroughId);
      if (latest.kind === "ready" && latest.walkthrough.status !== "recording") {
        leaveWalkthrough(walkthroughId);
      }
    } catch {
      setActionError("Could not leave the review.");
      return;
    }
    onBack();
  };
  const endWalkthrough = () => {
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
      finishWalkthrough(walkthroughId);
      reload();
    } catch {
      setActionError("The walkthrough could not be ended.");
    }
  };

  return (
    <PipelineLoaderHost progress={pipeline} show={pipeline.current !== null}>
      <Screen
        key={evidence.saving ? "saving" : "review"}
        title={walkthrough.projectName}
        subtitle={walkthrough.propertyName}
        eyebrow="Walkthrough review"
        onBack={evidence.saving || pipeline.current !== null ? undefined : leaveReview}
        safeBottom
        scroll
        footer={
          showFooter ? (
            <>
              {actionError ? <Banner title={actionError} tone="danger" /> : null}
              {canGenerate || evidence.saving ? (
                <Button
                  label={evidence.saving ? "Saving evidence" : "Generate scope"}
                  busy={evidence.saving}
                  disabled={evidence.picking}
                  onPress={evidence.submit}
                />
              ) : recording && !selected ? (
                <Button
                  label="End walkthrough"
                  variant="secondary"
                  disabled={evidence.picking}
                  onPress={endWalkthrough}
                />
              ) : null}
              {recording && walkthrough.canRecord && !evidence.saving ? (
                <Button label="Open camera" variant="ghost" onPress={returnToCamera} />
              ) : null}
            </>
          ) : undefined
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
        {showScopeFirst && !evidence.saving ? (
          <View className="gap-3">
            <SectionHeader
              title={phase === "ready_for_review" ? "Draft estimate" : "Estimate"}
              detail="The itemized estimate is generated from the video. Edit or remove lines as needed."
            />
            {connection === "checking" ? (
              <LoadingState label="Checking connection for scope review" />
            ) : connection === "offline" ? (
              <Banner
                title="Offline"
                tone="offline"
                detail="Evidence stays on this phone. Reconnect to load scope suggestions and check pricing."
              />
            ) : !remaining ? (
              <ScopeApprovalList
                key={generation}
                client={client}
                walkthroughId={walkthroughId}
                projectId={walkthrough.projectId}
                syncStatus={syncStatus}
                isCurrentCompany={isCurrentCompany}
                onRefresh={reload}
              />
            ) : (
              <Banner
                title="Scope will appear here when the run finishes"
                detail="Saved evidence stays on this page while the server works."
              />
            )}
          </View>
        ) : null}
        <SectionHeader
          title={rows.length ? `Evidence (${rows.length})` : "Evidence"}
          detail="Add or review photos and videos, then generate scope."
        />
        {evidence.error ? <Banner title={evidence.error} tone="warning" /> : null}
        {canAdd && !evidence.saving ? (
          <Card>
            <SectionHeader
              title={
                selected
                  ? `${evidence.files.length} selected`
                  : "Add walkthrough evidence"
              }
              detail="Photos and videos from your camera roll. Photos up to 30 MiB and videos up to 1 GiB each. Generate scope saves them on this phone and syncs."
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
              variant={canGenerate ? "secondary" : "primary"}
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
        {!showScopeFirst && !evidence.saving ? (
          <View className="gap-3">
            <SectionHeader
              title="Scope"
              detail="Suggestions need approval before they enter the confirmed estimate total."
            />
            {connection === "checking" ? (
              <LoadingState label="Checking connection for scope review" />
            ) : connection === "offline" ? (
              <Banner
                title="Offline"
                tone="offline"
                detail="Evidence stays on this phone. Reconnect to load scope suggestions and check pricing."
              />
            ) : recording ? (
              <Banner title="Generate scope or end the walkthrough to start scope review." />
            ) : (
              <Banner
                title={
                  canGenerate
                    ? "Scope has not started"
                    : "Scope will appear here when the run finishes"
                }
                detail={
                  canGenerate
                    ? "Review the evidence, then generate scope."
                    : "Saved evidence stays on this page while the server works."
                }
              />
            )}
          </View>
        ) : null}
      </Screen>
    </PipelineLoaderHost>
  );
}

export function ReviewScreen({ walkthroughId, onBack }: ReviewProps) {
  const focused = useIsFocused();
  const { isLoaded, isSignedIn, orgId, orgRole, sessionId, userId } = useAuth();
  const ios = Platform.OS === "ios";
  const title = ios ? "Evidence" : "Review";

  if (!focused || !isLoaded) {
    return (
      <Screen title={title} onBack={onBack} safeBottom>
        <LoadingState label="Opening saved walkthrough" />
      </Screen>
    );
  }
  if (!isSignedIn || !sessionId || !userId || !orgId) {
    return (
      <Screen title={title} onBack={onBack} safeBottom scroll>
        <EmptyState
          title="Select a company to review"
          detail="Sign in and select the company that owns this walkthrough."
        />
      </Screen>
    );
  }
  const key = JSON.stringify([orgId, orgRole, userId, sessionId, walkthroughId]);
  if (ios) {
    return (
      <Suspense fallback={
        <Screen title={title} onBack={onBack} safeBottom>
          <LoadingState label="Opening Evidence" />
        </Screen>
      }>
        <IPhoneEvidenceReview
          key={key}
          orgId={orgId}
          walkthroughId={walkthroughId}
          onBack={onBack}
        />
      </Suspense>
    );
  }
  return (
    <ActiveReview
      key={key}
      orgId={orgId}
      walkthroughId={walkthroughId}
      onBack={onBack}
    />
  );
}
