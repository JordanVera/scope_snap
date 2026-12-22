import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import type { CaptureProject, OpenWalkthrough } from "./repository";
import { isExpoGo } from "./runtime";

type Snapshot =
  | { kind: "loading" | "uncached" | "unavailable" | "error" }
  | {
      kind: "ready";
      open: readonly OpenWalkthrough[];
      projects: readonly CaptureProject[];
      latestReview: OpenWalkthrough | null;
      waiting: number;
      attention: number;
      canRecord: boolean;
      canStartQuick: boolean;
    };

export function useLocalWorkspace(orgId: string | null | undefined, refreshing = false) {
  const [snapshot, setSnapshot] = useState<{ orgId: string; value: Snapshot } | null>(
    null,
  );
  const [revision, setRevision] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!orgId || isExpoGo()) return;
      let active = true;
      void import("./repository").then(
        (repo) => {
          if (!active) return;
          try {
            repo.recoverInterruptedWalkthroughs();
            const home = repo.loadCaptureHome(orgId);
            const organizationId = repo.readActiveOrganizationId(orgId);
            if (home.closed || !organizationId) {
              setSnapshot({ orgId, value: { kind: "uncached" } });
              return;
            }
            setSnapshot({
              orgId,
              value: {
                kind: "ready",
                open: home.openWalkthroughs,
                projects: home.projects,
                latestReview: repo.latestLocalReview(orgId),
                canRecord: home.canRecord,
                canStartQuick: repo.canStartQuick(orgId),
                ...repo.countOutbox(organizationId),
              },
            });
          } catch {
            setSnapshot({ orgId, value: { kind: "error" } });
          }
        },
        () => {
          if (active) setSnapshot({ orgId, value: { kind: "error" } });
        },
      );
      return () => {
        active = false;
      };
    }, [orgId, refreshing, revision]),
  );

  const current: Snapshot = isExpoGo()
    ? { kind: "unavailable" }
    : snapshot && snapshot.orgId === orgId
      ? snapshot.value
      : { kind: "loading" };
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  return { current, refresh };
}
