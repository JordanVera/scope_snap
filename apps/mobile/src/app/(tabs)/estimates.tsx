import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  Chip,
  ConsentSheet,
  EmptyState,
  ListRow,
  LoadingState,
  Screen,
  SectionHeader,
} from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";
import { useLocalWorkspace } from "@/capture/use-local-workspace";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";

export default function EstimatesScreen() {
  const { orgId } = useAuth();
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const { current } = useLocalWorkspace(orgId);
  const target = current.kind === "ready" ? current.latestReview : null;
  const projects = current.kind === "ready" && current.canRecord ? current.projects : [];
  const [consent, setConsent] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const starting = useRef(false);
  useFocusEffect(
    useCallback(() => {
      starting.current = false;
      setConsent(null);
      setError(false);
      setOpening(null);
    }, [orgId]),
  );

  async function begin(projectId: string, accepted = false) {
    if (starting.current || current.kind !== "ready" || !current.canRecord) return;
    starting.current = true;
    setError(false);
    setConsent(null);
    setOpening(projectId);
    try {
      const repo = await import("@/capture/repository");
      if (!orgId || !isCurrentCompany() || !repo.readActiveOrganizationId(orgId)) {
        starting.current = false;
        return;
      }
      if (Platform.OS === "ios") {
        const id = repo.startWalkthrough(projectId, true);
        router.push(`/review/${id}`);
        return;
      }
      if (accepted) repo.acceptConsent();
      if (!repo.hasConsent()) {
        starting.current = false;
        setConsent(projectId);
        return;
      }
      if (connection === "available") {
        try {
          const { hydrateProjectEvidence } = await import("@/capture/hydrate-gallery");
          await hydrateProjectEvidence(client, projectId);
        } catch {
          // Local capture still opens if the gallery cannot be copied yet.
        }
      }
      const id = repo.walkthroughForProject(projectId) ?? repo.startWalkthrough(projectId);
      router.push(`/review/${id}`);
    } catch {
      starting.current = false;
      setError(true);
    } finally {
      setOpening(null);
    }
  }
  return (
    <Screen
      title="Estimates"
      eyebrow="Project pricing"
      subtitle="Start with photos and videos, or open a saved walkthrough."
      scroll
    >
      {target ? (
        <Card selected>
          <Chip label="Latest review on this phone" tone="neutral" />
          <SectionHeader
            title={target.projectName}
            detail="Review evidence and suggested scope."
          />
          <Button
            label="Open evidence"
            onPress={() => router.push(`/review/${target.id}`)}
          />
        </Card>
      ) : orgId && current.kind === "loading" ? (
        <LoadingState label="Checking saved projects" />
      ) : null}
      {error ? (
        <Banner
          title="Could not open this project. Try again from Capture."
          tone="danger"
        />
      ) : null}
      {opening ? <LoadingState label="Loading project evidence" /> : null}
      {projects.length ? (
        <Card>
          <SectionHeader
            title="Choose a saved project"
            detail={Platform.OS === "ios" ? "Start or resume an evidence draft." : "Open Evidence without starting the camera."}
          />
          {projects.map((project) => (
            <ListRow
              key={project.projectId}
              title={project.name}
              detail={[project.customerName, project.propertyName]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => void begin(project.projectId)}
              disabled={Boolean(opening)}
            />
          ))}
        </Card>
      ) : null}
      {!target && projects.length ? (
        <Button
          label="Open Capture"
          variant="secondary"
          onPress={() => router.push("/capture")}
        />
      ) : !target && (!orgId || current.kind !== "loading") ? (
        <EmptyState
          title={orgId ? "Start with a walkthrough" : "Choose a company"}
          detail={
            orgId
              ? "Open Capture to find a walkthrough or save a project on this phone."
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
      {consent ? (
        <ConsentSheet
          onClose={() => setConsent(null)}
          onAccept={() => void begin(consent, true)}
        />
      ) : null}
    </Screen>
  );
}
