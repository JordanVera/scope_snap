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
  TextField,
} from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { isPrecondition } from "@/lib/trpc";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";
import {
  acceptConsent,
  canStartQuick,
  hasConsent,
  loadCaptureHome,
  recoverInterruptedWalkthroughs,
  replaceProjectCache,
  saveSession,
  startQuickWalkthrough,
  startWalkthrough,
  type CaptureHomeData,
} from "./repository";

type StartTarget = { kind: "quick" } | { kind: "project"; projectId: string };

function ActiveCaptureHome({ orgId }: { orgId: string }) {
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const offline = connection === "offline";
  const [home, setHome] = useState<CaptureHomeData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [consentTarget, setConsentTarget] = useState<StartTarget | null>(null);
  const [label, setLabel] = useState("");
  const [revision, setRevision] = useState(0);
  const navigating = useRef(false);
  const quick = home && !home.closed ? canStartQuick(orgId) : false;

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
      let cancelled = false;
      setNotice(null);
      try {
        recoverInterruptedWalkthroughs();
        setHome(loadCaptureHome(orgId));
      } catch {
        setNotice("Could not open the saved capture workspace on this phone.");
      }
      if (connection !== "available") return;
      void (async () => {
        try {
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
          if (cancelled || !isCurrentCompany()) {
            return;
          }
          saveSession({
            organizationId: workspace.organizationId,
            clerkOrganizationId: orgId,
            role: workspace.role,
          });
          replaceProjectCache(
            workspace.organizationId,
            listed.map((project) => ({
              projectId: project.id,
              organizationId: workspace.organizationId,
              name: project.name,
              customerName: project.customerName,
              propertyName: project.propertyName,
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
          setHome(loadCaptureHome(orgId));
          setNotice(
            details.some((detail) => detail === null)
              ? "Some room lists could not be refreshed."
              : null,
          );
        } catch (error: unknown) {
          if (!cancelled && isCurrentCompany()) {
            setNotice(
              isPrecondition(error)
                ? "Your company membership isn’t ready on the server yet. Try again shortly."
                : "Could not refresh projects. Previously saved projects are still available.",
            );
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [client, connection, isCurrentCompany, orgId, revision]),
  );

  function begin(target: StartTarget, accepted = false) {
    if (navigating.current || !isCurrentCompany() || !home?.canRecord) return;
    try {
      if (accepted) acceptConsent();
      if (!hasConsent()) {
        setConsentTarget(target);
        return;
      }
      navigating.current = true;
      setConsentTarget(null);
      const walkthroughId =
        target.kind === "quick"
          ? startQuickWalkthrough(label)
          : startWalkthrough(target.projectId);
      router.push(`/walkthrough/${walkthroughId}`);
    } catch (error: unknown) {
      navigating.current = false;
      setConsentTarget(null);
      setNotice(
        error instanceof Error ? error.message : "The walkthrough did not start.",
      );
    }
  }

  return (
    <Screen
      title="Capture"
      eyebrow="Field capture"
      subtitle="Record evidence on site. Sync when a connection is available."
      scroll
    >
      {offline ? (
        <Banner
          title="Offline"
          tone="offline"
          detail="You can record on saved projects. New evidence stays on this phone until it syncs."
        />
      ) : null}
      {!home && !notice ? <LoadingState label="Checking saved projects" /> : null}
      {notice ? (
        <Banner
          title={notice}
          tone="warning"
          action={
            !offline ? (
              <Button
                label="Refresh projects"
                variant="secondary"
                onPress={() => setRevision((value) => value + 1)}
              />
            ) : undefined
          }
        />
      ) : null}
      {home?.closed ? (
        <EmptyState
          title="Capture not ready on this phone"
          detail={
            home.closedReason ??
            "Open this tab while online to save your company’s projects."
          }
        />
      ) : null}
      {home && !home.closed && home.canRecord && quick ? (
        <Card selected={!home.openWalkthroughs.length}>
          <SectionHeader
            title="Record one walkthrough"
            detail="Walk the space and capture photos and video. ScopeSnap finds the rooms from the images and drafts the scope for you."
          />
          <TextField
            label="Address or customer (optional)"
            value={label}
            onChangeText={setLabel}
            placeholder="12 Oak Street"
            autoCapitalize="words"
          />
          <Button
            label="Start walkthrough"
            variant="recording"
            onPress={() => begin({ kind: "quick" })}
          />
        </Card>
      ) : null}
      {home?.openWalkthroughs.length ? <SectionHeader title="Open walkthroughs" /> : null}
      {home?.openWalkthroughs.map((walkthrough, index) => {
        const resume = walkthrough.status === "recording" && home.canRecord && !walkthrough.evidenceDraft;
        return (
          <Card key={walkthrough.id} selected={index === 0}>
            <Chip
              label={
                walkthrough.interrupted
                  ? "Interrupted"
                  : resume || walkthrough.evidenceDraft
                    ? "In progress"
                    : "Ready to review"
              }
              tone={walkthrough.interrupted ? "warning" : "neutral"}
            />
            <SectionHeader
              title={walkthrough.projectName}
              detail={
                walkthrough.interrupted
                  ? "The OS stopped recording. Evidence saved before the interruption is still here."
                  : undefined
              }
            />
            <Button
              label={walkthrough.evidenceDraft ? "Open Evidence" : resume ? "Resume walkthrough" : "Open review"}
              variant={index === 0 ? "primary" : "secondary"}
              onPress={() =>
                router.push(
                  resume ? `/walkthrough/${walkthrough.id}` : `/review/${walkthrough.id}`,
                )
              }
            />
          </Card>
        );
      })}
      {home && !home.closed ? (
        <>
          <SectionHeader
            title={quick ? "Or record for an existing project" : "Projects"}
            detail="Available to use on this phone"
          />
          {!home.canRecord ? (
            <Banner
              title="Recording unavailable for your role"
              detail="You can still open walkthroughs saved for this company on this phone."
            />
          ) : null}
          {home.projects.length ? (
            home.projects.map((project) => (
              <ListRow
                key={project.projectId}
                title={project.name}
                detail={[project.customerName, project.propertyName]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  home.canRecord ? (
                    <Button
                      label="Record"
                      variant={home.openWalkthroughs.length ? "secondary" : "recording"}
                      onPress={() => begin({ kind: "project", projectId: project.projectId })}
                    />
                  ) : undefined
                }
              />
            ))
          ) : (
            <EmptyState
              title="No projects saved here yet"
              detail={
                offline
                  ? "Reconnect to load projects for this company."
                  : "Check Projects for the active company, then come back to record."
              }
              action={
                offline ? undefined : (
                  <Button
                    label="Open Projects"
                    variant="secondary"
                    onPress={() => router.push("/projects")}
                  />
                )
              }
            />
          )}
        </>
      ) : null}
      {consentTarget ? (
        <ConsentSheet
          onClose={() => setConsentTarget(null)}
          onAccept={() => begin(consentTarget, true)}
        />
      ) : null}
    </Screen>
  );
}

export function CaptureHome() {
  const { isLoaded, isSignedIn, orgId } = useAuth();
  if (isSignedIn && orgId) return <ActiveCaptureHome key={orgId} orgId={orgId} />;
  return (
    <Screen title="Capture" eyebrow="Field capture" scroll>
      {!isLoaded ? (
        <LoadingState label="Checking company access" />
      ) : (
        <EmptyState
          title="Select a company"
          detail="Sign in and choose a company before recording a walkthrough."
          action={
            <Button label="Open Settings" onPress={() => router.push("/settings")} />
          }
        />
      )}
    </Screen>
  );
}
