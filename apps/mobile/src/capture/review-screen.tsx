import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  CaptureTimelineRow,
  Chip,
  EmptyState,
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
  walkthroughSyncStatus,
  type TimelineRow,
  type WalkthroughView,
} from "./repository";
import { PipelineStatus } from "./pipeline-status";
import { RoomConfirmation } from "./room-confirmation";
import { ScopeApprovalList } from "./scope-approval";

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
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const [local, setLocal] = useState<LocalReview>({ kind: "loading" });
  const [actionError, setActionError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [section, setSection] = useState<"evidence" | "scope">("evidence");
  const [activeMedia, setActiveMedia] = useState<string | null>(null);
  const [phase, setPhase] = useState<PipelinePhase | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const lastPhase = useRef<PipelinePhase | null>(null);

  const onPhase = useCallback((next: PipelinePhase) => {
    setPhase(next);
    // Reload the scope list once when drafting finishes. Polling alone does not refresh it.
    if (next === "ready_for_review" && lastPhase.current !== "ready_for_review") {
      setGeneration((value) => value + 1);
    }
    lastPhase.current = next;
  }, []);

  const roomsConfirmed = useCallback(() => {
    lastPhase.current = "drafting_scope";
    setPhase("drafting_scope");
    setPollKey((value) => value + 1);
  }, []);

  const reload = useCallback(() => {
    setLocal(readLocalReview(orgId, walkthroughId));
    setGeneration((value) => value + 1);
  }, [orgId, walkthroughId]);

  useEffect(() => {
    reload();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") reload();
    });
    return () => subscription.remove();
  }, [reload]);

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

  const { walkthrough, rows, syncStatus } = local;
  const recording = walkthrough.status === "recording";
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
    <Screen
      title={walkthrough.projectName}
      subtitle={[walkthrough.customerName, walkthrough.propertyName]
        .filter(Boolean)
        .join(" · ")}
      eyebrow="Walkthrough review"
      onBack={onBack}
      safeBottom
      scroll
      footer={
        <>
          {actionError ? <Banner title={actionError} tone="danger" /> : null}
          <Button
            label={recording ? "End walkthrough" : "Leave review"}
            onPress={finishOrLeave}
          />
          {recording && walkthrough.canRecord ? (
            <Button label="Back to camera" variant="ghost" onPress={returnToCamera} />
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
      {!recording && connection === "available" ? (
        <View className="gap-3">
          <PipelineStatus
            client={client}
            walkthroughId={walkthroughId}
            pollKey={pollKey}
            onPhase={onPhase}
          />
          {phase === "awaiting_rooms" ? (
            <RoomConfirmation
              client={client}
              walkthroughId={walkthroughId}
              isCurrentCompany={isCurrentCompany}
              onConfirmed={roomsConfirmed}
            />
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
          <Card>
            <SectionHeader
              title="Evidence timeline"
              detail="Saved capture stays on this phone. Each item shows its own sync status."
            />
          </Card>
          {!rows.length ? (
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
      <View
        className={section === "scope" ? "gap-3" : "hidden"}
        accessibilityElementsHidden={section !== "scope"}
        importantForAccessibility={section === "scope" ? "auto" : "no-hide-descendants"}
      >
        <SectionHeader
          title="Scope review"
          detail="Server suggestions are separate from the local capture."
        />
        {connection === "checking" ? (
          <LoadingState label="Checking connection for scope review" />
        ) : connection === "offline" ? (
          <Banner
            title="Offline"
            tone="offline"
            detail="Local capture is available in Evidence. Reconnect to load scope suggestions and check pricing."
          />
        ) : (
          <ScopeApprovalList
            key={generation}
            client={client}
            walkthroughId={walkthroughId}
            projectId={walkthrough.projectId}
            syncStatus={syncStatus}
            isCurrentCompany={isCurrentCompany}
            onRefresh={reload}
          />
        )}
      </View>
    </Screen>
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
