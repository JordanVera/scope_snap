import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  Chip,
  ConsentSheet,
  EmptyState,
  LoadingState,
  Screen,
  SectionHeader,
  Sheet,
  TextField,
} from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";
import { isPrecondition } from "@/lib/trpc";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";
import {
  emptyJobAddress,
  formatJobAddress,
  jobAddressIsReal,
  readCurrentJobFix,
  type JobAddress,
  type JobFix,
} from "./job-location";
import { pickEvidence, saveLibraryEvidence } from "./library-evidence";
import {
  acceptConsent,
  canStartQuick,
  fillWalkthroughAddress,
  getWalkthrough,
  hasConsent,
  loadCaptureHome,
  recoverInterruptedWalkthroughs,
  replaceProjectCache,
  saveJobFix,
  saveSession,
  startQuickWalkthrough,
  type CaptureHomeData,
} from "./repository";

type StartKind = "record" | "upload";

function addressStatusLabel(fix: JobFix | null, address: JobAddress | null): string {
  const formatted = formatJobAddress(address);
  if (formatted) return formatted;
  if (!fix) return "Finding address";
  if (fix.status === "denied") return "Location is off. Capture can still start.";
  return "Address unavailable. Capture can still start.";
}

function ActiveCaptureHome({ orgId }: { orgId: string }) {
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const offline = connection === "offline";
  const [home, setHome] = useState<CaptureHomeData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [consentTarget, setConsentTarget] = useState<StartKind | null>(null);
  const [revision, setRevision] = useState(0);
  const [fix, setFix] = useState<JobFix | null>(null);
  const [address, setAddress] = useState<JobAddress | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftAddress, setDraftAddress] = useState<JobAddress>(emptyJobAddress());
  const navigating = useRef(false);
  const locked = useRef(false);
  const currentFix = useRef<JobFix | null>(null);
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
      void readCurrentJobFix().then((next) => {
        if (cancelled || locked.current) return;
        currentFix.current = next;
        setFix(next);
        if (jobAddressIsReal(next.address)) {
          setAddress(next.address);
        }
      });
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
                : "Could not refresh jobs. Previously saved jobs are still available.",
            );
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [client, connection, isCurrentCompany, orgId, revision]),
  );

  async function begin(kind: StartKind, accepted = false) {
    if (navigating.current || !isCurrentCompany() || !home?.canRecord) return;
    try {
      if (kind === "record") {
        if (accepted) acceptConsent();
        if (!hasConsent()) {
          setConsentTarget(kind);
          return;
        }
      }
      navigating.current = true;
      setConsentTarget(null);
      const walkthroughId = startQuickWalkthrough(
        jobAddressIsReal(address) ? address : null,
        kind === "upload",
      );
      const walkthrough = getWalkthrough(walkthroughId);
      if (walkthrough && currentFix.current) {
        saveJobFix(walkthrough.projectId, currentFix.current);
      }
      if (!jobAddressIsReal(address)) {
        void fillWalkthroughAddress(walkthroughId);
      }
      if (kind === "upload") {
        const picked = await pickEvidence({ normalizePhotos: Platform.OS === "ios" });
        for (const file of picked.files) {
          await saveLibraryEvidence(walkthroughId, file);
        }
        if (picked.errors.length) {
          setNotice(`${picked.errors.length} skipped. ${[...new Set(picked.errors)].join(" ")}`);
        }
        router.push(`/review/${walkthroughId}`);
        return;
      }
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
      subtitle="Record a walkthrough or upload photos and video. The job address comes from where you are."
      scroll
    >
      {offline ? (
        <Banner
          title="Offline"
          tone="offline"
          detail="You can still record or upload. New evidence stays on this phone until it syncs."
        />
      ) : null}
      {!home && !notice ? <LoadingState label="Checking saved capture" /> : null}
      {notice ? (
        <Banner
          title={notice}
          tone="warning"
          action={
            !offline ? (
              <Button
                label="Refresh"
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
            "Open this tab while online to save your company on this phone."
          }
        />
      ) : null}
      {home && !home.closed && home.canRecord && quick ? (
        <Card selected={!home.openWalkthroughs.length}>
          <SectionHeader
            title="Start a job"
            detail="Walk the space or upload photos and video. ScopeSnap finds the rooms and drafts the estimate."
          />
          <Chip label={addressStatusLabel(fix, address)} tone="neutral" />
          <Button
            label="Correct address"
            variant="secondary"
            onPress={() => {
              setDraftAddress(address ?? emptyJobAddress());
              setEditing(true);
            }}
          />
          <Button
            label="Record walkthrough"
            variant="recording"
            onPress={() => void begin("record")}
          />
          <Button
            label="Upload video or photos"
            variant="secondary"
            onPress={() => void begin("upload")}
          />
        </Card>
      ) : null}
      {home && !home.closed && !home.canRecord ? (
        <Banner
          title="Recording unavailable for your role"
          detail="You can still open walkthroughs saved for this company on this phone."
        />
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
      {consentTarget ? (
        <ConsentSheet
          onClose={() => setConsentTarget(null)}
          onAccept={() => void begin(consentTarget, true)}
        />
      ) : null}
      {editing ? (
        <Sheet title="Correct address" onClose={() => setEditing(false)}>
          <TextField
            label="Street address"
            value={draftAddress.line1}
            onChangeText={(line1) => setDraftAddress((current) => ({ ...current, line1 }))}
          />
          <TextField
            label="City"
            value={draftAddress.city}
            onChangeText={(city) => setDraftAddress((current) => ({ ...current, city }))}
          />
          <TextField
            label="State or region"
            value={draftAddress.region}
            onChangeText={(region) => setDraftAddress((current) => ({ ...current, region }))}
          />
          <TextField
            label="Postal code"
            value={draftAddress.postalCode}
            onChangeText={(postalCode) =>
              setDraftAddress((current) => ({ ...current, postalCode }))
            }
          />
          <Button
            label="Use this address"
            onPress={() => {
              if (!jobAddressIsReal(draftAddress)) return;
              locked.current = true;
              setAddress(draftAddress);
              setFix({
                address: draftAddress,
                latitude: currentFix.current?.latitude ?? null,
                longitude: currentFix.current?.longitude ?? null,
                status: "ready",
              });
              setEditing(false);
            }}
          />
        </Sheet>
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
