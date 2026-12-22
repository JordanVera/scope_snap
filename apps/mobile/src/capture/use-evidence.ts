import { useAuth } from "@clerk/expo";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useCompanySession } from "@/lib/use-company-client";
import {
  hasPendingEvidenceRemovals,
  queueSubmittedEvidenceRemoval,
  removeDraftEvidence,
  requestEvidenceRevision,
  type EvidenceItem,
} from "./evidence-removal";
import { evidenceGridActions, evidenceGridItems } from "./evidence-grid-model";
import { discardEvidenceCacheCopy } from "./files";
import {
  pickEvidence,
  saveLibraryEvidence,
  type LibraryEvidence,
} from "./library-evidence";
import {
  finishWalkthrough,
  getCompanyWalkthrough,
  listTimeline,
  visitUploadsRemaining,
} from "./repository";
import { markVisitUploadsComplete, reserveVisit, runSync } from "./sync-engine";
import { observeSync, useSyncFeedback } from "./sync-feedback";

export function useEvidence({
  orgId,
  walkthroughId,
  session,
  online,
  needsSync,
  refresh,
  onSubmitted,
  persistent = false,
}: {
  orgId: string;
  walkthroughId: string;
  session: ReturnType<typeof useCompanySession>;
  online: boolean;
  needsSync: boolean;
  refresh: () => void;
  onSubmitted: (kind: "initial" | "revision") => void;
  persistent?: boolean;
}) {
  const { sessionId } = useAuth();
  const key = `${sessionId}:${orgId}`;
  const { client, getToken, isCurrentCompany } = session;
  const { busy: syncing, message } = useSyncFeedback(key);
  const wasSyncing = useRef(syncing);
  const [files, setFiles] = useState<LibraryEvidence[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const pickerPending = useRef(false);
  const removingBatch = useRef(false);
  const release = useRef<(() => void) | null>(null);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const clearReservation = useCallback(() => {
    release.current?.();
    release.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!submitting.current) clearReservation();
    };
  }, [clearReservation]);

  const sync = useCallback(
    async (manual: boolean) => {
      if (!isCurrentCompany()) return;
      await observeSync(key, () =>
        runSync({
          client,
          getToken,
          isCurrentCompany,
          manual,
          clerkOrganizationId: orgId,
        }),
      );
    },
    [client, getToken, isCurrentCompany, key, orgId],
  );

  // A foreground sync can still be running at submit. Keep the existing outbox
  // moving on reconnect and after deferred retries, until completion is marked.
  const staged = picking || files.length > 0 || saving || removing;
  useEffect(() => {
    if (!online || !needsSync || staged) return;
    void sync(false);
    const timer = setInterval(() => void sync(false), 15_000);
    return () => clearInterval(timer);
  }, [needsSync, online, staged, sync]);

  useEffect(() => {
    if (wasSyncing.current && !syncing) refresh();
    wasSyncing.current = syncing;
    if (!syncing || !needsSync) return;
    let last: number | undefined;
    const timer = setInterval(() => {
      try {
        const left = visitUploadsRemaining(walkthroughId);
        if (left !== last) refresh();
        last = left;
      } catch {
        refresh();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [needsSync, refresh, syncing, walkthroughId]);

  function canAdd() {
    const visit = getCompanyWalkthrough(orgId, walkthroughId);
    return isCurrentCompany() && visit?.canRecord && !visit.uploadsMarked &&
      (!persistent || evidenceGridActions(visit, 0).canAdd);
  }

  async function add() {
    if (pickerPending.current || submitting.current || removingBatch.current) return;
    pickerPending.current = true;
    setError(null);
    setPicking(true);
    let skipped: string[] = [];
    let picked: LibraryEvidence[] = [];
    try {
      release.current ??= reserveVisit(walkthroughId);
      if (!release.current || !canAdd()) {
        setError(
          "This walkthrough is already generating scope. Start another from Estimates.",
        );
        refresh();
        clearReservation();
        return;
      }
      const result = await pickEvidence({ normalizePhotos: persistent });
      picked = result.files;
      if (!mounted.current || !isCurrentCompany()) {
        clearReservation();
        return;
      }
      skipped = [...result.errors];
      if (persistent) {
        for (const file of result.files) {
          if (!canAdd()) break;
          try {
            await saveLibraryEvidence(walkthroughId, file);
          } catch {
            skipped.push("A file could not be saved on this phone.");
          }
        }
        refresh();
      } else {
        setFiles([...files, ...result.files]);
        if (!files.length && !result.files.length) clearReservation();
      }
      if (skipped.length) {
        setError(
          `${skipped.length} skipped. ${[...new Set(skipped)].join(" ")}`,
        );
      }
    } catch {
      if (!files.length) clearReservation();
      setError("Could not open the library. Check photo access and available storage.");
    } finally {
      if (persistent) {
        for (const file of picked) discardEvidenceCacheCopy(file.uri);
        clearReservation();
      }
      pickerPending.current = false;
      setPicking(false);
    }
  }

  async function submit() {
    if (submitting.current || pickerPending.current || removingBatch.current) return;
    submitting.current = true;
    setSaving(true);
    setError(null);
    let committed = 0;
    try {
      for (const file of files) {
        if (!canAdd()) throw new Error("Walkthrough unavailable");
        await saveLibraryEvidence(walkthroughId, file);
        committed++;
      }
      const visit = getCompanyWalkthrough(orgId, walkthroughId);
      if (!visit || !isCurrentCompany())
        throw new Error("Walkthrough unavailable");

      if (persistent) {
        const actions = evidenceGridActions(
          visit,
          evidenceGridItems(listTimeline(walkthroughId)).length,
          hasPendingEvidenceRemovals(walkthroughId),
        );
        if (!actions.canSubmit) return;
        if (actions.draft) {
          finishWalkthrough(walkthroughId);
        } else {
          requestEvidenceRevision(walkthroughId);
          onSubmitted("revision");
          if (online) await sync(true);
          return;
        }
      } else {
        if (!visit.canRecord) throw new Error("Walkthrough unavailable");
        if (visit.status === "recording") finishWalkthrough(walkthroughId);
      }
      clearReservation();
      onSubmitted("initial");
      if (persistent && !online) return;
      await sync(true);
      if (
        isCurrentCompany() &&
        visitUploadsRemaining(walkthroughId) === 0 &&
        getCompanyWalkthrough(orgId, walkthroughId)?.status === "review"
      ) {
        await markVisitUploadsComplete(client, walkthroughId);
      }
    } catch {
      setError(
        committed < files.length
          ? "Could not save all files. Saved items are in the timeline. Retry or remove the remaining selections."
          : "Could not generate scope. Saved files stay on this phone.",
      );
    } finally {
      submitting.current = false;
      if (!mounted.current || committed === files.length) clearReservation();
      setFiles(files.slice(committed));
      setSaving(false);
      refresh();
    }
  }

  function remove(index: number) {
    const rest = files.filter((_, i) => i !== index);
    setFiles(rest);
    if (!rest.length) clearReservation();
  }

  async function removeItems(items: EvidenceItem[]) {
    if (!items.length || pickerPending.current || submitting.current || removingBatch.current) {
      return false;
    }
    removingBatch.current = true;
    setRemoving(true);
    setError(null);
    try {
      const visit = getCompanyWalkthrough(orgId, walkthroughId);
      if (!isCurrentCompany() || !visit) throw new Error("Walkthrough unavailable");
      const { draft, canRemove } = evidenceGridActions(visit, items.length);
      if (!canRemove) throw new Error("Evidence cannot be removed");
      const removeEvidence = draft ? removeDraftEvidence : queueSubmittedEvidenceRemoval;
      removeEvidence(walkthroughId, items);
      if (online && hasPendingEvidenceRemovals(walkthroughId)) void sync(true);
      return true;
    } catch {
      setError("Could not remove the selected evidence.");
      return false;
    } finally {
      refresh();
      removingBatch.current = false;
      setRemoving(false);
    }
  }

  return {
    files, error, picking, saving, removing, syncing, message,
    add, remove, removeItems, submit, sync,
  };
}
