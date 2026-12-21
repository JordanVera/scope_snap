import { useAuth } from "@clerk/expo";
import { roomSuggestions } from "@scopesnap/domain";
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
  useFieldTheme,
} from "@scopesnap/ui-native";
import { router, useLocalSearchParams } from "expo-router";
import { Camera, FileText, MapPin } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { isExpoGo } from "@/capture/runtime";
import { useJobLocal } from "@/capture/use-job-local";
import { RoomChip } from "@/components/room-chip";
import {
  backToProjects,
  ProjectProblemBanner,
  ProjectRoute,
  type ProjectScope,
  useProjectData,
} from "@/components/project-screen";
import type { RoomStatus } from "@/capture/repository";

function roomStatusLabel(room: RoomStatus): string {
  if (room.recordings === 0 && room.extras === 0) return "Empty";
  const parts: string[] = [];
  if (room.recordings > 0) {
    parts.push(`${room.recordings} recording${room.recordings === 1 ? "" : "s"}`);
  }
  if (room.extras > 0) {
    parts.push(
      `${room.extras} photo, note, or measurement${room.extras === 1 ? "" : "s"}`,
    );
  }
  return parts.join(" · ");
}

export default function JobScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  if (typeof projectId !== "string" || !projectId) {
    return (
      <Screen title="Job" onBack={backToProjects} scroll safeBottom>
        <EmptyState
          title="Job link is incomplete"
          detail="Go back to Jobs and open the job from the list."
        />
      </Screen>
    );
  }
  return (
    <ProjectRoute title="Job" eyebrow="Job" onBack={backToProjects}>
      {(scope) => <JobBody key={projectId} projectId={projectId} scope={scope} />}
    </ProjectRoute>
  );
}

function JobBody({ projectId, scope }: { projectId: string; scope: ProjectScope }) {
  const { client, connection, isCurrent } = scope;
  const { orgId } = useAuth();
  const theme = useFieldTheme();
  const { state: local, reload: reloadLocal } = useJobLocal(orgId ?? "", projectId);
  const [custom, setCustom] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [consentRoom, setConsentRoom] = useState<string | null | undefined>(undefined);
  const navigating = useRef(false);

  const load = useCallback(
    async (signal: AbortSignal) => {
      const [project, workspace] = await Promise.all([
        client.projects.get.query({ id: projectId }, { signal }),
        client.workspace.current.query(undefined, { signal }),
      ]);
      return { project, workspace };
    },
    [client, projectId],
  );
  const { data, loading, problem, reload } = useProjectData(
    scope,
    load,
    "Couldn’t load the job",
  );
  const project = data?.project;
  const offline = connection === "offline";

  // Save the job and its rooms on this phone so it opens, records, and adds rooms offline.
  useEffect(() => {
    if (!data || !orgId || isExpoGo()) return;
    let active = true;
    void import("@/capture/repository").then((repo) => {
      if (!active || !isCurrent()) return;
      try {
        repo.saveSession({
          organizationId: data.workspace.organizationId,
          clerkOrganizationId: orgId,
          role: data.workspace.role,
        });
        repo.upsertProjectCache(
          {
            projectId: data.project.id,
            organizationId: data.workspace.organizationId,
            name: data.project.name,
            customerName: data.project.customer.displayName,
            propertyName: data.project.property.name,
            role: data.workspace.role,
          },
          data.project.property.areas.map((area) => ({
            areaId: area.id,
            projectId: data.project.id,
            organizationId: data.workspace.organizationId,
            name: area.name,
            parentAreaId: area.parentAreaId,
          })),
        );
        reloadLocal();
      } catch {
        setNotice("Could not save this job on the phone.");
      }
    });
    return () => {
      active = false;
    };
  }, [data, isCurrent, orgId, reloadLocal]);

  const rooms = local.kind === "ready" ? local.rooms : [];
  const used = useMemo(
    () => new Set(rooms.map((room) => room.name.toLowerCase())),
    [rooms],
  );
  const canRecord = local.kind === "ready" && local.canRecord && !project?.archivedAt;

  async function addRoom(name: string): Promise<boolean> {
    setNotice(null);
    try {
      const repo = await import("@/capture/repository");
      repo.addLocalArea(projectId, name);
      reloadLocal();
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The room was not added.");
      return false;
    }
  }

  async function record(areaId: string, accepted = false) {
    if (navigating.current || !isCurrent() || !canRecord) return;
    try {
      const repo = await import("@/capture/repository");
      if (accepted) repo.acceptConsent();
      if (!repo.hasConsent()) {
        setConsentRoom(areaId);
        return;
      }
      navigating.current = true;
      setConsentRoom(undefined);
      const walkthroughId = repo.startOrResumeWalkthrough(projectId, areaId);
      router.push(`/walkthrough/${walkthroughId}`);
      setTimeout(() => {
        navigating.current = false;
      }, 800);
    } catch (error) {
      navigating.current = false;
      setConsentRoom(undefined);
      setNotice(error instanceof Error ? error.message : "Recording did not start.");
    }
  }

  const empty = rooms.length === 0;
  const firstEmpty = rooms.find((room) => room.recordings === 0 && room.extras === 0);
  return (
    <Screen
      title={project?.name ?? "Job"}
      subtitle={
        project
          ? [project.customer.displayName, project.property.name]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      eyebrow="Job"
      onBack={backToProjects}
      scroll
      safeBottom
      footer={
        <Button
          label="Review estimate"
          variant={firstEmpty && canRecord ? "secondary" : "primary"}
          onPress={() => router.push(`/projects/${projectId}/review`)}
          icon={
            <FileText
              size={19}
              color={firstEmpty && canRecord ? theme.ink : theme.onAction}
            />
          }
        />
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail="Rooms and recordings saved on this phone still work. New rooms and recordings sync when you reconnect."
        />
      ) : problem ? (
        <ProjectProblemBanner problem={problem} onRetry={loading ? undefined : reload} />
      ) : null}
      {notice ? <Banner title={notice} tone="warning" /> : null}
      {!project && loading && !offline && local.kind !== "ready" ? (
        <LoadingState label="Loading job" />
      ) : null}
      {local.kind === "unavailable" ? (
        <Banner
          title="Recording needs a development build"
          detail="Expo Go cannot record or keep rooms on the phone. Rooms below come from the server."
          tone="warning"
        />
      ) : null}
      {local.kind === "uncached" && offline ? (
        <EmptyState
          title="Open this job online once"
          detail="This phone has not saved the job yet. Reconnect, open it, then you can record offline."
        />
      ) : null}
      {local.kind === "error" ? (
        <Banner title="Could not read rooms saved on this phone" tone="danger" />
      ) : null}

      {local.kind === "ready" && !canRecord && !project?.archivedAt ? (
        <Banner
          title="Recording unavailable for your role"
          detail="You can still review what was captured."
        />
      ) : null}
      {project?.archivedAt ? (
        <Banner title="Archived job" detail="This job is read-only." />
      ) : null}

      {canRecord ? (
        <Card>
          <SectionHeader
            title="Add a room"
            detail={empty ? "Start with the rooms you will walk." : "Tap to add."}
          />
          <View className="flex-row flex-wrap gap-2">
            {roomSuggestions
              .filter((name) => !used.has(name.toLowerCase()))
              .map((name) => (
                <RoomChip key={name} label={name} onPress={() => void addRoom(name)} />
              ))}
          </View>
          <TextField
            label="Custom room"
            value={custom}
            onChangeText={setCustom}
            placeholder="Mudroom"
            returnKeyType="done"
            onSubmitEditing={() => {
              if (custom.trim()) void addRoom(custom).then((ok) => ok && setCustom(""));
            }}
          />
          <Button
            label="Add room"
            variant="secondary"
            disabled={!custom.trim()}
            onPress={() => {
              void addRoom(custom).then((ok) => ok && setCustom(""));
            }}
          />
        </Card>
      ) : null}

      <View className="gap-3">
        <SectionHeader
          title="Rooms"
          detail="Record each room. Evidence is saved to the room."
        />
        {local.kind === "ready" ? (
          empty ? (
            <EmptyState
              title="No rooms yet"
              detail={canRecord ? "Add a room above, then record it." : undefined}
            />
          ) : (
            rooms.map((room) => {
              const hasCapture = room.recordings > 0 || room.extras > 0;
              return (
                <Card key={room.areaId} selected={firstEmpty?.areaId === room.areaId}>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <MapPin color={theme.label} size={18} />
                    <SectionHeader
                      title={room.name}
                      detail={room.parentName ? `Inside ${room.parentName}` : undefined}
                    />
                  </View>
                  <Chip
                    label={roomStatusLabel(room)}
                    tone={hasCapture ? "success" : "neutral"}
                  />
                  {canRecord ? (
                    <Button
                      label={hasCapture ? "Record again" : "Record this room"}
                      variant={
                        firstEmpty?.areaId === room.areaId ? "primary" : "secondary"
                      }
                      icon={
                        <Camera
                          size={19}
                          color={
                            firstEmpty?.areaId === room.areaId
                              ? theme.onAction
                              : theme.ink
                          }
                        />
                      }
                      onPress={() => void record(room.areaId)}
                    />
                  ) : null}
                </Card>
              );
            })
          )
        ) : project ? (
          project.property.areas.length ? (
            project.property.areas.map((area) => (
              <ListRow
                key={area.id}
                title={area.name}
                leading={<MapPin color={theme.label} size={18} />}
              />
            ))
          ) : (
            <EmptyState title="No rooms yet" />
          )
        ) : null}
      </View>

      <ListRow
        title="Job details"
        detail="Address, people, and nested areas"
        onPress={() => router.push(`/projects/${projectId}/details`)}
      />
      {consentRoom !== undefined ? (
        <ConsentSheet
          onClose={() => setConsentRoom(undefined)}
          onAccept={() => {
            if (consentRoom) void record(consentRoom, true);
          }}
        />
      ) : null}
    </Screen>
  );
}
