import type { Member, ProjectDetail } from "@scopesnap/validators";
import { Button, Screen, TextField } from "@scopesnap/ui-native";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { errorMessage } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function ProjectDetailScreen() {
  if (!publishableKey) {
    return (
      <Screen title="Project">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before opening a project.
        </Text>
      </Screen>
    );
  }

  return <ProjectDetail />;
}

function ProjectDetail() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const client = useCompanyClient();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [areaName, setAreaName] = useState("");
  const [parentAreaId, setParentAreaId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>("Loading project…");
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) {
      setMessage("This project link is missing an id.");
      return;
    }
    try {
      const [detail, people, workspace] = await Promise.all([
        client.projects.get.query({ id: projectId }),
        client.workspace.members.query(),
        client.workspace.current.query(),
      ]);
      setProject(detail);
      setMembers(people);
      setCanEdit(workspace.canCreateProject);
      setMessage("");
    } catch (error) {
      setProject(null);
      setMessage(errorMessage(error));
    }
  }, [client, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setMessage(null);
    try {
      await action();
      await load();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const assigned = new Set(project?.assignments.map((assignment) => assignment.membershipId) ?? []);
  const available = members.filter((member) => !assigned.has(member.membershipId));

  return (
    <Screen title={project?.name ?? "Project"} subtitle={project ? `${project.customer.displayName} · ${project.property.name}` : undefined} scroll>
      <Pressable accessibilityRole="button" onPress={() => router.back()} className="min-h-12 justify-center">
        <Text className="font-sans text-base text-primary">Back</Text>
      </Pressable>
      {message ? <Text className="font-sans text-base text-muted">{message}</Text> : null}
      {project ? (
        <>
          <Text className="font-sans text-sm text-muted">
            {project.property.line1}, {project.property.city}, {project.property.region}{" "}
            {project.property.postalCode}
          </Text>
          <Text className="font-display text-xl text-foreground">Areas</Text>
          {project.property.areas.length === 0 ? (
            <Text className="font-sans text-base text-muted">No areas yet.</Text>
          ) : (
            project.property.areas.map((area) => {
              const parent = project.property.areas.find((item) => item.id === area.parentAreaId);
              return (
                <Text key={area.id} className="font-sans text-base text-foreground">
                  {parent ? `${parent.name} / ${area.name}` : area.name}
                </Text>
              );
            })
          )}
          {canEdit && !project.archivedAt ? (
            <>
              <TextField label="New area" value={areaName} onChangeText={setAreaName} />
              <Pressable
                accessibilityRole="button"
                onPress={() => setParentAreaId(null)}
                className="min-h-12 justify-center rounded-md border border-border bg-surface px-4"
              >
                <Text className="font-sans text-base text-foreground">No parent</Text>
              </Pressable>
              {project.property.areas.map((area) => (
                <Pressable
                  key={area.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: parentAreaId === area.id }}
                  onPress={() => setParentAreaId(area.id)}
                  className={
                    parentAreaId === area.id
                      ? "min-h-12 justify-center rounded-md border border-primary bg-surface px-4"
                      : "min-h-12 justify-center rounded-md border border-border bg-surface px-4"
                  }
                >
                  <Text className="font-sans text-base text-foreground">Inside {area.name}</Text>
                </Pressable>
              ))}
              <Button
                label="Add area"
                disabled={pending || areaName.trim().length === 0}
                onPress={() => {
                  void run(async () => {
                    await client.areas.create.mutate({
                      propertyId: project.property.id,
                      name: areaName,
                      parentAreaId,
                    });
                    setAreaName("");
                  });
                }}
              />
            </>
          ) : null}
          <Text className="font-display text-xl text-foreground">People</Text>
          {project.assignments.length === 0 ? (
            <Text className="font-sans text-base text-muted">
              Nobody is assigned yet. Anyone in the company can still open this project.
            </Text>
          ) : (
            project.assignments.map((assignment) => (
              <Pressable
                key={assignment.id}
                accessibilityRole="button"
                disabled={!canEdit || pending || Boolean(project.archivedAt)}
                onPress={() => {
                  void run(() => client.assignments.remove.mutate({ assignmentId: assignment.id }));
                }}
                className="min-h-12 justify-center rounded-md border border-border bg-surface px-4"
              >
                <Text className="font-sans text-base text-foreground">
                  {assignment.displayName ?? assignment.email}
                </Text>
                <Text className="font-sans text-sm text-muted">
                  {canEdit && !project.archivedAt ? "Remove" : assignment.role}
                </Text>
              </Pressable>
            ))
          )}
          {canEdit && !project.archivedAt
            ? available.map((member) => (
                <Button
                  key={member.membershipId}
                  label={`Assign ${member.displayName ?? member.email}`}
                  disabled={pending}
                  onPress={() => {
                    void run(() =>
                      client.assignments.add.mutate({
                        projectId: project.id,
                        membershipId: member.membershipId,
                      }),
                    );
                  }}
                />
              ))
            : null}
          {project.archivedAt ? (
            <Text className="font-sans text-base text-muted">This project is archived.</Text>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
