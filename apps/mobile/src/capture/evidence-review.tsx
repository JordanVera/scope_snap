import {
  Banner,
  Button,
  ConsentSheet,
  EmptyState,
  LoadingState,
  Screen,
  SectionHeader,
} from "@scopesnap/ui-native";
import type { PipelinePhase } from "@scopesnap/validators";
import { router, useFocusEffect, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";
import { EvidenceGrid } from "./evidence-grid";
import { evidenceGridActions, evidenceGridItems } from "./evidence-grid-model";
import { hasPendingEvidenceRemovals } from "./evidence-removal";
import { PipelineLoaderModal, PipelineStatus } from "./pipeline-status";
import {
  acceptConsent,
  getCompanyWalkthrough,
  hasConsent,
  listTimeline,
  recoverInterruptedWalkthroughs,
  visitUploadsRemaining,
  walkthroughSyncStatus,
} from "./repository";
import { ScopeApprovalList } from "./scope-approval";
import {
  processingNotConfiguredMessage,
  storageNotConfiguredMessage,
} from "./sync-engine";
import { useEvidence } from "./use-evidence";
import { usePipelineProgress } from "./use-pipeline-progress";

function readEvidence(orgId: string, walkthroughId: string) {
  const walkthrough = getCompanyWalkthrough(orgId, walkthroughId);
  if (!walkthrough) return null;
  const rows = listTimeline(walkthroughId);
  return {
    walkthrough,
    items: evidenceGridItems(rows),
    configurationError:
      rows.find(
        ({ syncError }) =>
          syncError === storageNotConfiguredMessage ||
          syncError === processingNotConfiguredMessage,
      )?.syncError ?? null,
    remaining: visitUploadsRemaining(walkthroughId),
    pendingRemoval: hasPendingEvidenceRemovals(walkthroughId),
    syncStatus: walkthroughSyncStatus(walkthroughId),
  };
}

export function IPhoneEvidenceReview({
  orgId,
  walkthroughId,
  onBack,
}: {
  orgId: string;
  walkthroughId: string;
  onBack: () => void;
}) {
  const session = useCompanySession();
  const { client, isCurrentCompany } = session;
  const online = useFieldConnection() === "available";
  const [snapshot, setSnapshot] = useState<ReturnType<typeof readEvidence>>();
  const [readFailed, setReadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [pollKey, setPollKey] = useState(0);
  const [foreground, setForeground] = useState(0);
  const [refreshingGallery, setRefreshingGallery] = useState(false);
  const [openResults, setOpenResults] = useState(false);
  const [submitted, setSubmitted] = useState<"initial" | "revision" | null>(null);
  const openingRecorder = useRef(false);
  const refresh = useCallback(() => {
    try {
      recoverInterruptedWalkthroughs();
      setSnapshot(readEvidence(orgId, walkthroughId));
      setReadFailed(false);
    } catch {
      setReadFailed(true);
    }
  }, [orgId, walkthroughId]);
  const onSubmitted = useCallback(
    (kind: "initial" | "revision") => {
      setSubmitted(kind);
      setOpenResults(true);
      setPollKey((value) => value + 1);
      refresh();
    },
    [refresh],
  );
  const onPhase = useCallback((phase: PipelinePhase) => {
    if (phase === "ready_for_review") setForeground((value) => value + 1);
  }, []);

  const walkthrough = snapshot?.walkthrough;
  const items = snapshot?.items ?? [];
  const pendingRemoval = snapshot?.pendingRemoval ?? false;
  const actions = walkthrough
    ? evidenceGridActions(walkthrough, items.length, pendingRemoval)
    : null;
  const remaining = snapshot?.remaining ?? 0;
  const configurationError = snapshot?.configurationError ?? null;
  const needsSync = Boolean(
    walkthrough &&
    actions &&
    (pendingRemoval ||
      actions.waitingForRevision ||
      (!actions.draft && (!walkthrough.uploadsMarked || remaining > 0))),
  );
  const evidence = useEvidence({
    orgId,
    walkthroughId,
    session,
    online,
    needsSync,
    refresh,
    onSubmitted,
    persistent: true,
  });

  usePreventRemove(
    evidence.saving || evidence.picking || evidence.removing,
    () => undefined,
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        refresh();
        setForeground((value) => value + 1);
        setPollKey((value) => value + 1);
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  useFocusEffect(useCallback(() => {
    openingRecorder.current = false;
    refresh();
    setForeground((value) => value + 1);
    setPollKey((value) => value + 1);
  }, [refresh]));

  const projectId = walkthrough?.projectId;
  const draft = actions?.draft ?? false;
  useEffect(() => {
    if (!projectId || draft || !online || evidence.syncing || !isCurrentCompany()) return;
    let active = true;
    void import("./hydrate-gallery")
      .then(({ hydrateProjectEvidence }) => {
        if (active && isCurrentCompany()) {
          return hydrateProjectEvidence(
            client,
            projectId,
            () => active && isCurrentCompany(),
          );
        }
      })
      .catch(() => {
        // The last saved grid is still usable even if an online refresh fails.
      })
      .finally(() => {
        if (active && isCurrentCompany()) {
          refresh();
          setRefreshingGallery(false);
        }
      });
    return () => {
      active = false;
    };
  }, [
    client,
    draft,
    evidence.syncing,
    foreground,
    isCurrentCompany,
    online,
    projectId,
    refresh,
  ]);

  const pipeline = usePipelineProgress({
    client,
    walkthroughId,
    // Gallery refresh can reveal a revision submitted or processed on another phone.
    pollKey:
      pollKey +
      (walkthrough?.evidenceRevision ?? 0) +
      (walkthrough?.processedEvidenceRevision ?? 0),
    enabled: Boolean(
      walkthrough && !draft && !pendingRemoval && !actions?.waitingForRevision,
    ),
    onPhase,
    remaining,
    saving: evidence.saving,
    online,
    syncing: evidence.syncing,
    submitted: submitted !== null,
    configurationError,
  });

  function record(accepted = false) {
    if (
      openingRecorder.current ||
      evidence.picking ||
      evidence.saving ||
      evidence.removing
    ) {
      return;
    }
    setNotice(null);
    try {
      const current = getCompanyWalkthrough(orgId, walkthroughId);
      if (!current || !isCurrentCompany() || !evidenceGridActions(current, 0).canAdd) {
        setConsent(false);
        refresh();
        return;
      }
      if (accepted) acceptConsent();
      if (!hasConsent()) {
        setConsent(true);
        return;
      }
      openingRecorder.current = true;
      setConsent(false);
      router.push({
        pathname: "/walkthrough/[walkthroughId]",
        params: { walkthroughId, evidence: "1" },
      });
    } catch {
      openingRecorder.current = false;
      setNotice("Could not open the video camera.");
    }
  }

  if (readFailed || !snapshot || !walkthrough || !actions) {
    return (
      <Screen title="Evidence" onBack={onBack} safeBottom scroll>
        {readFailed ? (
          <Banner
            title="Could not open saved evidence"
            tone="danger"
            action={<Button label="Try again" variant="secondary" onPress={refresh} />}
          />
        ) : snapshot === undefined ? (
          <LoadingState label="Opening Evidence" />
        ) : (
          <EmptyState
            title="Walkthrough unavailable"
            detail="This walkthrough isn’t saved for the active company."
          />
        )}
      </Screen>
    );
  }

  const serverReview = pipeline.review;
  const serverCurrent = Boolean(
    !pendingRemoval && serverReview &&
    serverReview.evidenceRevision >= walkthrough.evidenceRevision &&
    serverReview.evidenceRevision === serverReview.processedEvidenceRevision,
  );
  const serverRunActive = Boolean(
    !pendingRemoval && serverReview?.run &&
    serverReview.run.evidenceRevision === serverReview.evidenceRevision &&
    serverReview.run.evidenceRevision >= walkthrough.evidenceRevision,
  );
  const refreshingRevision =
    !draft &&
    (actions.revised ||
      Boolean(
        serverReview &&
        serverReview.evidenceRevision > serverReview.processedEvidenceRevision,
      ));
  const waitingForChanges = pendingRemoval || actions.waitingForRevision;
  const readingSubmittedRevision =
    submitted === "revision" &&
    online &&
    !waitingForChanges &&
    (pipeline.read.kind === "loading" || pipeline.read.kind === "waiting");
  const processing =
    !draft &&
    !waitingForChanges &&
    items.length > 0 &&
    (!refreshingRevision || serverRunActive || readingSubmittedRevision);
  const ready = processing && serverCurrent && pipeline.phase === "ready_for_review";
  const showLoader = processing && pipeline.phase !== "failed";
  const canSubmit =
    actions.canSubmit && !(serverRunActive || serverCurrent || readingSubmittedRevision);

  if (ready && openResults) {
    return (
      <Screen title="Scope review" onBack={() => setOpenResults(false)} safeBottom scroll>
        <SectionHeader
          title="Ready for review"
          detail="Suggestions need approval before they enter the confirmed estimate total."
        />
        <ScopeApprovalList
          key={pollKey}
          client={client}
          walkthroughId={walkthroughId}
          projectId={walkthrough.projectId}
          syncStatus={snapshot.syncStatus}
          isCurrentCompany={isCurrentCompany}
          onRefresh={() => setPollKey((value) => value + 1)}
        />
        <Button
          label="Project details"
          variant="secondary"
          onPress={() => router.push({
            pathname: "/projects/[projectId]",
            params: { projectId: walkthrough.projectId },
          })}
        />
      </Screen>
    );
  }

  return (
    <>
      {showLoader ? <PipelineLoaderModal progress={pipeline} /> : null}
      <EvidenceGrid
        walkthroughId={walkthroughId}
        items={items}
        draft={draft}
        canAdd={actions.canAdd}
        canRemove={actions.canRemove}
        canSubmit={canSubmit}
        picking={evidence.picking}
        saving={evidence.saving}
        removing={evidence.removing}
        refreshing={refreshingGallery && online}
        notice={
          <>
            {evidence.error || notice ? (
              <Banner title={evidence.error ?? notice ?? ""} tone="warning" />
            ) : null}
            {!online ? (
              <Banner
                title="Offline"
                tone="offline"
                detail="Changes stay on this phone until they can sync."
              />
            ) : null}
            {waitingForChanges ? (
              <Banner
                title={actions.waitingForRevision ? "Submit queued" : "Removal pending"}
                detail={
                  online
                    ? "Changes will be applied when sync finishes."
                    : "Reconnect to apply these changes."
                }
                action={
                  online && !evidence.syncing && !evidence.saving ? (
                    <Button
                      label="Sync now"
                      variant="secondary"
                      onPress={() => void evidence.sync(true)}
                    />
                  ) : undefined
                }
              />
            ) : refreshingRevision && !serverRunActive ? (
              <Banner
                title="Generated results are out of date"
                detail={
                  items.length
                    ? "Submit to generate from the remaining evidence."
                    : "No photos or videos remain."
                }
                tone="warning"
              />
            ) : null}
            {processing && !ready ? (
              <PipelineStatus
                progress={pipeline}
                remaining={remaining}
                configurationError={configurationError}
              />
            ) : null}
            {needsSync &&
            online &&
            !evidence.syncing &&
            !configurationError &&
            evidence.message &&
            !ready ? (
              <Banner title={evidence.message} tone="warning" />
            ) : null}
            {ready ? (
              <Button
                label="Review scope and estimate"
                variant="secondary"
                onPress={() => setOpenResults(true)}
              />
            ) : null}
          </>
        }
        onAdd={() => void evidence.add()}
        onRecord={() => record()}
        onRemove={evidence.removeItems}
        onSubmit={() => void evidence.submit()}
        onBack={onBack}
        onRefresh={
          online && !draft
            ? () => {
                setRefreshingGallery(true);
                setForeground((value) => value + 1);
              setPollKey((value) => value + 1);
                setPollKey((value) => value + 1);
              }
            : undefined
        }
      />
      {consent ? (
        <ConsentSheet onClose={() => setConsent(false)} onAccept={() => record(true)} />
      ) : null}
    </>
  );
}
