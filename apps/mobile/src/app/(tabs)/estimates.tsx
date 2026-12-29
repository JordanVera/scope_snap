import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  ListRow,
  LoadingState,
  Screen,
  SectionHeader,
} from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { jobDisplayName } from "@/capture/job-location";
import { useLocalWorkspace } from "@/capture/use-local-workspace";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";

export default function EstimatesScreen() {
  const { orgId } = useAuth();
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const { current, refresh } = useLocalWorkspace(orgId);
  const target = current.kind === "ready" ? current.latestReview : null;
  const projects = current.kind === "ready" ? current.projects : [];
  const [error, setError] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setError(false);
      setOpening(null);
      if (!orgId || connection !== "available") return;
      let cancelled = false;
      void (async () => {
        try {
          const repo = await import("@/capture/repository");
          const [workspace, listed] = await Promise.all([
            client.workspace.current.query(),
            client.projects.list.query(),
          ]);
          const details = await Promise.all(
            listed.map(async (project) => {
              try {
                return await client.projects.get.query({ id: project.id });
              } catch {
                return null;
              }
            }),
          );
          if (cancelled || !isCurrentCompany()) return;
          repo.saveSession({
            organizationId: workspace.organizationId,
            clerkOrganizationId: orgId,
            role: workspace.role,
          });
          repo.replaceProjectCache(
            workspace.organizationId,
            listed.map((project) => ({
              projectId: project.id,
              organizationId: workspace.organizationId,
              name: project.name,
              customerName: project.customerName,
              propertyName: project.propertyAddress || project.propertyName,
              propertyAddress: project.propertyAddress,
              role: workspace.role,
            })),
            details.flatMap((detail) =>
              detail
                ? detail.property.areas.map((area) => ({
                    areaId: area.id,
                    projectId: detail.id,
                    organizationId: workspace.organizationId,
                    name: area.name,
                    parentAreaId: area.parentAreaId,
                  }))
                : [],
            ),
          );
          refresh();
        } catch {
          if (!cancelled) setError(true);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [client, connection, isCurrentCompany, orgId, refresh]),
  );

  async function openJob(projectId: string) {
    if (current.kind !== "ready") return;
    setError(false);
    setOpening(projectId);
    try {
      const repo = await import("@/capture/repository");
      if (!orgId || !isCurrentCompany() || !repo.readActiveOrganizationId(orgId)) {
        return;
      }
      if (connection === "available") {
        try {
          const { hydrateProjectEvidence } = await import("@/capture/hydrate-gallery");
          await hydrateProjectEvidence(client, projectId, isCurrentCompany);
        } catch {
          // Local capture still opens if the gallery cannot be copied yet.
        }
      }
      const id = repo.walkthroughForProject(projectId);
      if (!id) {
        setError(true);
        return;
      }
      const walkthrough = repo.getWalkthrough(id);
      const resume =
        walkthrough?.status === "recording" &&
        current.canRecord &&
        !walkthrough.evidenceDraft;
      router.push(resume ? `/walkthrough/${id}` : `/review/${id}`);
    } catch {
      setError(true);
    } finally {
      setOpening(null);
    }
  }

  return (
    <Screen
      title="Estimates"
      eyebrow="Jobs"
      subtitle="Past jobs are listed by address."
      scroll
    >
      {target ? (
        <Card selected>
          <Chip label="Latest review on this phone" tone="neutral" />
          <SectionHeader
            title={jobDisplayName(target.propertyName, target.projectName)}
            detail="Review evidence and the draft estimate."
          />
          <Button
            label="Open estimate"
            onPress={() => router.push(`/review/${target.id}`)}
          />
        </Card>
      ) : orgId && current.kind === "loading" ? (
        <LoadingState label="Checking saved jobs" />
      ) : null}
      {error ? (
        <Banner
          title="Could not open this job. Try again from Capture."
          tone="danger"
        />
      ) : null}
      {opening ? <LoadingState label="Loading job evidence" /> : null}
      {projects.length ? (
        <Card>
          <SectionHeader title="Jobs" detail="Open a saved job by address." />
          {projects.map((project) => (
            <ListRow
              key={project.projectId}
              title={jobDisplayName(project.propertyName, project.name)}
              onPress={() => void openJob(project.projectId)}
              disabled={Boolean(opening)}
            />
          ))}
        </Card>
      ) : null}
      {!target && (!orgId || current.kind !== "loading") && !projects.length ? (
        <EmptyState
          title={orgId ? "Start with a walkthrough" : "Choose a company"}
          detail={
            orgId
              ? "Open Capture to record or upload photos and video."
              : "Select your company before opening a walkthrough review."
          }
          action={
            <Button
              label={orgId ? "Open Capture" : "Open Settings"}
              onPress={() => router.push(orgId ? "/capture" : "/settings")}
            />
          }
        />
      ) : null}
    </Screen>
  );
}
