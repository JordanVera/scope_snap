import { useAuth } from "@clerk/expo";
import { Button, Screen } from "@scopesnap/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { isPrecondition } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";
import {
  acceptConsent,
  hasConsent,
  loadCaptureHome,
  recoverInterruptedWalkthroughs,
  replaceProjectCache,
  saveSession,
  startWalkthrough,
  type CaptureHomeData,
} from "./repository";

const closedCopy =
  "Capture stays closed until this phone has saved your role for the active company. Open this tab while signed in and online.";

export function CaptureHome() {
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const client = useCompanyClient();
  const [home, setHome] = useState<CaptureHomeData | null>(null);
  const [notice, setNotice] = useState("");
  const [consentProjectId, setConsentProjectId] = useState<string | null>(null);

  const reload = useCallback((clerkOrganizationId: string | null) => {
    setHome(loadCaptureHome(clerkOrganizationId));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!isLoaded) {
        return;
      }
      if (!isSignedIn) {
        setHome(null);
        setNotice("Sign in to record a walkthrough.");
        return;
      }
      if (!orgId) {
        setHome({
          closed: true,
          closedReason: "Choose or create a company in Workspace.",
          canRecord: false,
          projects: [],
          openWalkthroughs: [],
        });
        setNotice("");
        return;
      }

      let cancelled = false;
      recoverInterruptedWalkthroughs();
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
          if (cancelled) {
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
          setNotice("");
        } catch (error: unknown) {
          if (!cancelled && isPrecondition(error)) {
            setNotice("Signed in. Membership has not been mirrored yet.");
          }
        }
        if (!cancelled) {
          reload(orgId);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [client, isLoaded, isSignedIn, orgId, reload]),
  );

  function begin(projectId: string) {
    if (!hasConsent()) {
      setConsentProjectId(projectId);
      return;
    }
    try {
      const walkthroughId = startWalkthrough(projectId);
      router.push(`/walkthrough/${walkthroughId}`);
    } catch (error: unknown) {
      setNotice(error instanceof Error ? error.message : "The walkthrough did not start.");
    }
  }

  if (consentProjectId) {
    return (
      <Screen title="Before you record" scroll>
        <Text className="font-sans text-base text-foreground">
          This recording can show a home and the people in it. It stays on this phone. This build
          does not upload it.
        </Text>
        <Button
          label="I understand"
          onPress={() => {
            acceptConsent();
            const projectId = consentProjectId;
            setConsentProjectId(null);
            begin(projectId);
          }}
        />
        <Button label="Not now" onPress={() => setConsentProjectId(null)} />
      </Screen>
    );
  }

  return (
    <Screen
      title="Capture"
      subtitle="Record a walkthrough on this phone. Nothing in this build uploads."
      scroll
    >
      {notice ? <Text className="font-sans text-base text-muted">{notice}</Text> : null}
      {!isSignedIn && isLoaded ? (
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      ) : null}
      {home?.closed ? (
        <Text className="font-sans text-base text-muted">{home.closedReason ?? closedCopy}</Text>
      ) : null}
      {home?.openWalkthroughs.map((walkthrough) => (
        <View key={walkthrough.id} className="gap-3 rounded-md border border-border bg-surface p-4">
          <Text className="font-sans text-base text-foreground">{walkthrough.projectName}</Text>
          {walkthrough.interrupted ? (
            <Text className="font-sans text-sm text-muted">
              The OS stopped the recording. Segments saved before the interruption are still here.
            </Text>
          ) : null}
          <Button
            label={walkthrough.status === "recording" ? "Resume walkthrough" : "Open review"}
            onPress={() =>
              router.push(
                walkthrough.status === "recording"
                  ? `/walkthrough/${walkthrough.id}`
                  : `/review/${walkthrough.id}`,
              )
            }
          />
        </View>
      ))}
      {home && !home.closed
        ? home.projects.map((project) => (
            <View key={project.projectId} className="gap-3 rounded-md border border-border bg-surface p-4">
              <Text className="font-sans text-base text-foreground">{project.name}</Text>
              <Text className="font-sans text-sm text-muted">
                {project.customerName} · {project.propertyName}
              </Text>
              {home.canRecord ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => begin(project.projectId)}
                  className="min-h-12 items-center justify-center rounded-md bg-primary px-4"
                >
                  <Text className="font-sans text-base text-primary-foreground">Record</Text>
                </Pressable>
              ) : (
                <Text className="font-sans text-sm text-muted">Your role cannot record.</Text>
              )}
            </View>
          ))
        : null}
      {home && !home.closed && home.projects.length === 0 ? (
        <Text className="font-sans text-base text-muted">
          No projects are saved on this phone yet.
        </Text>
      ) : null}
    </Screen>
  );
}
