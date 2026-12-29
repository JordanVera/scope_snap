import { useAuth, useOrganization } from "@clerk/expo";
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
import { router } from "expo-router";
import { Text, View } from "react-native";
import { BrandMark } from "@/components/brand-mark";
import { observeSync, useSyncFeedback } from "@/capture/sync-feedback";
import { useLocalWorkspace } from "@/capture/use-local-workspace";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";

function CompanyHome({ orgId, sessionId }: { orgId: string; sessionId: string }) {
  const { organization } = useOrganization();
  const { client, getToken, isCurrentCompany } = useCompanySession();
  const key = `${sessionId}:${orgId}`;
  const { busy, message } = useSyncFeedback(key);
  const { current } = useLocalWorkspace(orgId, busy);
  const offline = useFieldConnection() === "offline";
  function sync() {
    void observeSync(key, async () => {
      const { runSync } = await import("@/capture/sync-engine");
      return runSync({
        client,
        getToken,
        manual: true,
        clerkOrganizationId: orgId,
        isCurrentCompany,
      });
    });
  }

  const open = current.kind === "ready" ? current.open[0] : undefined;
  const resume =
    open?.status === "recording" && !open.evidenceDraft && current.kind === "ready" && current.canRecord;
  return (
    <Screen title="Home" eyebrow="Field workspace" scroll>
      <BrandMark size={36} decorative />
      <ListRow
        title={organization?.id === orgId ? organization.name : "Active company"}
        detail="Manage or switch company"
        leading={<Chip label="Company" />}
        onPress={() => router.push("/settings")}
      />
      {current.kind === "loading" ? (
        <LoadingState label="Checking this phone for walkthroughs" />
      ) : null}
      <Card selected>
        <Chip
          label={
            open
              ? open.interrupted
                ? "Interrupted"
                : "Walkthrough on this phone"
              : "Walkthrough"
          }
          tone={open?.interrupted ? "warning" : "neutral"}
        />
        <SectionHeader
          title={open?.projectName ?? "Capture the job"}
          detail={
            open
              ? "Pick up where you left off. Evidence already saved stays on this phone."
              : "Record a walkthrough or upload photos and video. The job address comes from where you are."
          }
        />
        <Button
          label={
            open ? (open.evidenceDraft ? "Open Evidence" : resume ? "Resume walkthrough" : "Open review") : "Start walkthrough"
          }
          onPress={() => {
            if (!open) router.push("/capture");
            else router.push(resume ? `/walkthrough/${open.id}` : `/review/${open.id}`);
          }}
        />
      </Card>
      <Card>
        <SectionHeader
          title="Sync on this phone"
          detail="Saved files stay on this phone until the server confirms them."
        />
        {offline ? <Chip label="Offline" tone="offline" /> : null}
        {current.kind === "ready" ? (
          <View className="flex-row flex-wrap gap-2">
            <Chip label={`${current.waiting} waiting`} />
            <Chip
              label={`${current.attention} need attention`}
              tone={current.attention ? "warning" : "neutral"}
            />
          </View>
        ) : current.kind !== "loading" ? (
          <Text className="font-sans text-sm text-muted">
            {current.kind === "unavailable"
              ? "Capture and sync need a development build."
              : current.kind === "uncached"
                ? "Open Capture online to load this company on this phone."
                : "Could not read the sync queue on this phone."}
          </Text>
        ) : null}
        {message ? <Banner title="Last sync result" detail={message} /> : null}
        {current.kind !== "unavailable" ? (
          <Button
            label={busy ? "Syncing…" : "Sync now"}
            variant="secondary"
            disabled={offline}
            busy={busy}
            onPress={sync}
          />
        ) : null}
      </Card>
    </Screen>
  );
}

export default function HomeScreen() {
  const { isLoaded, orgId, sessionId } = useAuth();
  if (orgId && sessionId)
    return (
      <CompanyHome key={`${sessionId}:${orgId}`} orgId={orgId} sessionId={sessionId} />
    );
  return (
    <Screen title="Home" eyebrow="Field workspace" scroll>
      <BrandMark size={36} decorative />
      {!isLoaded ? (
        <LoadingState label="Checking your company" />
      ) : (
        <EmptyState
          title="Choose your company"
          detail="Select or create a company before starting a walkthrough."
          action={
            <Button label="Open Settings" onPress={() => router.push("/settings")} />
          }
        />
      )}
    </Screen>
  );
}
