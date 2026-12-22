import { useAuth } from "@clerk/expo";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useCompanySession } from "@/lib/use-company-client";
import {
  pickEvidence,
  saveLibraryEvidence,
  type LibraryEvidence,
} from "./library-evidence";
import {
  finishWalkthrough,
  getCompanyWalkthrough,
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
}: {
  orgId: string;
  walkthroughId: string;
  session: ReturnType<typeof useCompanySession>;
  online: boolean;
  needsSync: boolean;
  refresh: () => void;
  onSubmitted: () => void;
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
  const staged = picking || files.length > 0 || saving;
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
    return isCurrentCompany() && visit?.canRecord && !visit.uploadsMarked;
  }

  async function add() {
    if (picking || submitting.current) return;
    setError(null);
    setPicking(true);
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
      const result = await pickEvidence();
      if (!mounted.current || !isCurrentCompany()) {
        clearReservation();
        return;
      }
      setFiles([...files, ...result.files]);
      if (!files.length && !result.files.length) clearReservation();
      if (result.errors.length) {
        setError(
          `${result.errors.length} skipped. ${[...new Set(result.errors)].join(" ")}`,
        );
      }
    } catch {
      if (!files.length) clearReservation();
      setError("Could not open the library. Check photo access and available storage.");
    } finally {
      setPicking(false);
    }
  }

  async function submit() {
    if (submitting.current || picking) return;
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
      if (!visit?.canRecord || !isCurrentCompany())
        throw new Error("Walkthrough unavailable");
      if (visit.status === "recording") finishWalkthrough(walkthroughId);
      clearReservation();
      onSubmitted();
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

  return { files, error, picking, saving, syncing, message, add, remove, submit };
}
