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
  Sheet,
  TextField,
  useFieldTheme,
} from "@scopesnap/ui-native";
import type { Member, ProjectDetail } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useLocalSearchParams } from "expo-router";
import {
  Check,
  CornerDownRight,
  Layers,
  MapPin,
  Plus,
  UserRoundMinus,
  UserRoundPlus,
} from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import {
  backToProjects,
  projectProblem,
  ProjectProblemBanner,
  ProjectRoute,
  type ProjectScope,
  useProjectData,
} from "@/components/project-screen";

type Problem = ReturnType<typeof projectProblem>;
type WriteAction = "area" | "assign" | "remove" | "details";
type Area = ProjectDetail["property"]["areas"][number];
type AreaRow = { area: Area; parentPath?: string };

const roleLabels: Record<Member["role"], string> = {
  OWNER: "Owner",
  ADMINISTRATOR: "Administrator",
  ESTIMATOR: "Estimator",
  FIELD_TECHNICIAN: "Field technician",
  VIEWER: "Viewer",
};

const writeLabels: Record<WriteAction, string> = {
  area: "Couldn’t add the area",
  assign: "Couldn’t assign this person",
  remove: "Couldn’t remove the assignment",
  details: "Couldn’t save project details",
};

function describeAreas(areas: Area[] = []): AreaRow[] {
  const ids = new Set(areas.map((area) => area.id));
  const children = new Map<string | null, Area[]>();
  for (const area of areas) {
    const parent =
      area.parentAreaId && ids.has(area.parentAreaId) ? area.parentAreaId : null;
    const group = children.get(parent);
    if (group) group.push(area);
    else children.set(parent, [area]);
  }
  const rows: AreaRow[] = [];
  const seen = new Set<string>();
  function visit(root: Area) {
    const stack: AreaRow[] = [{ area: root }];
    while (stack.length > 0) {
      const row = stack.pop();
      if (!row || seen.has(row.area.id)) continue;
      seen.add(row.area.id);
      rows.push(row);
      const nested = children.get(row.area.id) ?? [];
      const parentPath = row.parentPath
        ? `${row.parentPath} / ${row.area.name}`
        : row.area.name;
      for (let index = nested.length - 1; index >= 0; index--) {
        const area = nested[index];
        if (area) stack.push({ area, parentPath });
      }
    }
  }
  for (const root of children.get(null) ?? []) visit(root);
  for (const area of areas) if (!seen.has(area.id)) visit(area);
  return rows;
}

export default function ProjectDetailScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  if (typeof projectId !== "string" || !projectId) {
    return (
      <Screen title="Project details" onBack={backToProjects} scroll safeBottom>
        <EmptyState
          title="Project link is incomplete"
          detail="Go back to Projects and open the project from the list."
        />
      </Screen>
    );
  }
  return (
    <ProjectRoute
      title="Project details"
      eyebrow="Project record"
      onBack={backToProjects}
    >
      {(scope) => (
        <ProjectDetailBody key={projectId} projectId={projectId} scope={scope} />
      )}
    </ProjectRoute>
  );
}

function ProjectDetailBody({
  projectId,
  scope,
}: {
  projectId: string;
  scope: ProjectScope;
}) {
  const { client, connection, isCurrent } = scope;
  const theme = useFieldTheme();
  const [sheet, setSheet] = useState<"area" | "assign" | "details" | null>(null);
  const [failure, setFailure] = useState<{
    action: WriteAction;
    problem: Problem;
  } | null>(null);
  const [pending, setPending] = useState<{ action: WriteAction; id?: string } | null>(
    null,
  );
  const writing = useRef(false);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [project, members, workspace] = await Promise.all([
        client.projects.get.query({ id: projectId }, { signal }),
        client.workspace.members.query(undefined, { signal }),
        client.workspace.current.query(undefined, { signal }),
      ]);
      return { project, members, canEdit: workspace.canCreateProject };
    },
    [client, projectId],
  );
  const { data, loading, problem, reload } = useProjectData(
    scope,
    load,
    "Couldn’t load the project",
  );
  const project = data?.project;
  const property = project?.property;
  const areaRows = useMemo(() => describeAreas(property?.areas), [property?.areas]);
  const available = useMemo(() => {
    const assigned = new Set(
      data?.project.assignments.map((assignment) => assignment.membershipId),
    );
    return data?.members.filter((member) => !assigned.has(member.membershipId)) ?? [];
  }, [data]);
  const offline = connection === "offline";
  const canEdit = Boolean(data?.canEdit && project && !project.archivedAt);
  const ready = canEdit && !pending && connection === "available" && !loading && !problem;

  function showSheet(next: "area" | "assign" | "details") {
    setFailure(null);
    setSheet(next);
  }

  function closeSheet() {
    setSheet(null);
    setFailure(null);
  }

  async function run(action: WriteAction, write: () => Promise<unknown>, id?: string) {
    if (!ready || !isCurrent() || writing.current) return;
    writing.current = true;
    setPending({ action, id });
    setFailure(null);
    try {
      await write();
      if (!isCurrent()) return;
      closeSheet();
      reload();
    } catch (error) {
      if (!isCurrent()) return;
      const result =
        action === "area" &&
        error instanceof TRPCClientError &&
        error.data?.code === "BAD_REQUEST"
          ? {
              kind: "request" as const,
              title: writeLabels.area,
              detail: "Check the area name and selected parent.",
            }
          : projectProblem(error, writeLabels[action]);
      setFailure({ action, problem: result });
      if (result.kind === "access") reload();
    } finally {
      writing.current = false;
      if (isCurrent()) setPending(null);
    }
  }

  return (
    <Screen
      title="Project details"
      eyebrow="Project record"
      onBack={backToProjects}
      scroll
      safeBottom
      footer={
        canEdit ? (
          <Button
            label="Add area"
            disabled={!ready}
            icon={<Plus size={19} color={theme.onAction} />}
            onPress={() => showSheet("area")}
          />
        ) : undefined
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail={
            project
              ? "Showing details already loaded on this screen. Reconnect to refresh or make changes."
              : "Connect to the internet to open this project."
          }
        />
      ) : problem ? (
        <ProjectProblemBanner problem={problem} onRetry={loading ? undefined : reload} />
      ) : null}
      {!project && loading && !offline ? <LoadingState label="Loading project" /> : null}
      {project && property ? (
        <>
          <Card>
            <Chip
              label={project.archivedAt ? "Archived" : "Active"}
              tone={project.archivedAt ? "warning" : "success"}
            />
            <SectionHeader title={project.name} detail={project.customer.displayName} />
            <ListRow
              title={property.name}
              detail={[
                property.line1,
                property.line2,
                `${property.city}, ${property.region} ${property.postalCode}`,
                property.country,
              ]
                .filter(Boolean)
                .join("\n")}
              leading={<MapPin color={theme.label} size={21} />}
            />
            {project.archivedAt ? (
              <Text className="font-sans text-sm text-muted">
                This project is read-only.
              </Text>
            ) : null}
            {Platform.OS === "ios" && canEdit ? (
              <Button label="Edit project details" variant="secondary" disabled={!ready} onPress={() => showSheet("details")} />
            ) : null}
          </Card>
          {sheet === "details" && canEdit ? (
            <EditProjectDetails
              project={project}
              pending={pending?.action === "details"}
              failure={failure?.action === "details" ? failure.problem : null}
              close={closeSheet}
              save={(details) => void run("details", async () => {
                if (details.name !== project.name) {
                  await client.projects.update.mutate({ id: project.id, name: details.name });
                }
                if (!isCurrent()) return;
                if (details.customer !== project.customer.displayName) {
                  await client.customers.update.mutate({
                    id: project.customer.id, displayName: details.customer, notes: project.customer.notes ?? undefined,
                  });
                }
                if (!isCurrent()) return;
                if (details.property !== property.name || details.line1 !== property.line1 ||
                  details.city !== property.city || details.region !== property.region || details.postalCode !== property.postalCode) {
                  await client.properties.update.mutate({
                    id: property.id, name: details.property, line1: details.line1, line2: property.line2 ?? undefined,
                    city: details.city, region: details.region, postalCode: details.postalCode,
                    country: property.country, notes: property.notes ?? undefined,
                  });
                }
              })}
            />
          ) : null}
          <View className="gap-3">
            <SectionHeader title="Areas" detail="Work locations at this property." />
            {areaRows.length ? (
              areaRows.map(({ area, parentPath }) => (
                <ListRow
                  key={area.id}
                  title={area.name}
                  detail={parentPath ? `Inside ${parentPath}` : undefined}
                  leading={
                    parentPath ? (
                      <CornerDownRight color={theme.muted} size={18} />
                    ) : (
                      <Layers color={theme.label} size={19} />
                    )
                  }
                />
              ))
            ) : (
              <EmptyState
                title="No areas yet"
                detail={
                  canEdit ? "Add an area to name a space at this property." : undefined
                }
              />
            )}
          </View>
          <View className="gap-3">
            <SectionHeader
              title="People"
              detail="Assignments show who’s working on this project. They don’t control access."
            />
            {failure && !sheet ? (
              <ProjectProblemBanner problem={failure.problem} />
            ) : null}
            {project.assignments.length ? (
              project.assignments.map((assignment) => {
                const name = assignment.displayName ?? assignment.email;
                return (
                  <ListRow
                    key={assignment.id}
                    title={name}
                    detail={roleLabels[assignment.role]}
                    trailing={
                      canEdit ? (
                        <Button
                          label={`Remove ${name} from project`}
                          variant="icon"
                          iconOnly
                          disabled={!ready}
                          busy={
                            pending?.action === "remove" && pending.id === assignment.id
                          }
                          icon={<UserRoundMinus color={theme.ink} size={20} />}
                          onPress={() => {
                            void run(
                              "remove",
                              () =>
                                client.assignments.remove.mutate({
                                  assignmentId: assignment.id,
                                }),
                              assignment.id,
                            );
                          }}
                        />
                      ) : undefined
                    }
                  />
                );
              })
            ) : (
              <EmptyState title="Nobody assigned yet" />
            )}
            {canEdit && available.length ? (
              <Button
                label="Assign person"
                variant="secondary"
                disabled={!ready}
                icon={<UserRoundPlus color={theme.ink} size={19} />}
                onPress={() => showSheet("assign")}
              />
            ) : null}
          </View>
          {canEdit && sheet === "area" ? (
            <AddAreaSheet
              areas={areaRows}
              ready={ready}
              busy={pending?.action === "area"}
              offline={offline}
              problem={failure?.action === "area" ? failure.problem : null}
              onClose={closeSheet}
              onAdd={(name, parentAreaId) => {
                void run("area", () =>
                  client.areas.create.mutate({
                    propertyId: property.id,
                    name,
                    parentAreaId,
                  }),
                );
              }}
            />
          ) : null}
          {canEdit && sheet === "assign" ? (
            <AssignPersonSheet
              members={available}
              ready={ready}
              busy={pending?.action === "assign"}
              offline={offline}
              problem={failure?.action === "assign" ? failure.problem : null}
              onClose={closeSheet}
              onAssign={(membershipId) => {
                void run("assign", () =>
                  client.assignments.add.mutate({ projectId: project.id, membershipId }),
                );
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

type EditableProjectDetails = {
  name: string;
  customer: string;
  property: string;
  line1: string;
  city: string;
  region: string;
  postalCode: string;
};

function EditProjectDetails({ project, pending, failure, close, save }: {
  project: ProjectDetail;
  pending: boolean;
  failure: Problem | null;
  close: () => void;
  save: (details: EditableProjectDetails) => void;
}) {
  const [details, setDetails] = useState<EditableProjectDetails>({
    name: project.name,
    customer: project.customer.displayName,
    property: project.property.name,
    line1: project.property.line1,
    city: project.property.city,
    region: project.property.region,
    postalCode: project.property.postalCode,
  });
  const fields: [keyof EditableProjectDetails, string][] = [
    ["name", "Project name"], ["customer", "Customer name"], ["property", "Property name"],
    ["line1", "Street address"], ["city", "City"], ["region", "State or region"], ["postalCode", "Postal code"],
  ];
  return (
    <Sheet title="Edit project details" detail="Customer and property changes apply to all jobs using those records." onClose={close}>
      {failure ? <ProjectProblemBanner problem={failure} /> : null}
      {fields.map(([key, label]) => (
        <TextField key={key} label={label} value={details[key]} editable={!pending} maxLength={200}
          onChangeText={(text) => setDetails((current) => ({ ...current, [key]: text }))} />
      ))}
      <Button label="Save details" busy={pending} disabled={fields.some(([key]) => !details[key].trim())} onPress={() => save(details)} />
    </Sheet>
  );
}

function AddAreaSheet({
  areas,
  ready,
  busy,
  offline,
  problem,
  onClose,
  onAdd,
}: {
  areas: AreaRow[];
  ready: boolean;
  busy: boolean;
  offline: boolean;
  problem: Problem | null;
  onClose: () => void;
  onAdd: (name: string, parentAreaId: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [parentAreaId, setParentAreaId] = useState<string | null>(null);
  const parentMissing =
    parentAreaId !== null && !areas.some(({ area }) => area.id === parentAreaId);
  return (
    <Sheet
      title="Add area"
      detail="Add a space at this property or place it inside an existing area."
      onClose={onClose}
      footer={
        <Button
          label="Add area"
          busy={busy}
          disabled={!ready || !name.trim() || parentMissing}
          onPress={() => onAdd(name, parentAreaId)}
        />
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail="Reconnect to save this area."
        />
      ) : null}
      {problem ? <ProjectProblemBanner problem={problem} /> : null}
      <TextField
        label="Area name"
        placeholder="Kitchen"
        value={name}
        onChangeText={setName}
        editable={!busy}
      />
      <SectionHeader
        title="Location"
        detail={
          parentMissing
            ? "That parent area is unavailable. Choose a location below."
            : undefined
        }
      />
      <ChoiceRow
        title="Top-level area"
        detail="Not inside another area"
        selected={parentAreaId === null}
        disabled={busy}
        onPress={() => setParentAreaId(null)}
      />
      {areas.map(({ area, parentPath }) => (
        <ChoiceRow
          key={area.id}
          title={`Inside ${area.name}`}
          detail={parentPath}
          selected={parentAreaId === area.id}
          disabled={busy}
          onPress={() => setParentAreaId(area.id)}
        />
      ))}
    </Sheet>
  );
}

function AssignPersonSheet({
  members,
  ready,
  busy,
  offline,
  problem,
  onClose,
  onAssign,
}: {
  members: Member[];
  ready: boolean;
  busy: boolean;
  offline: boolean;
  problem: Problem | null;
  onClose: () => void;
  onAssign: (membershipId: string) => void;
}) {
  const [membershipId, setMembershipId] = useState<string | null>(null);
  const chosen = members.find((member) => member.membershipId === membershipId);
  return (
    <Sheet
      title="Assign person"
      detail="Choose a company member to add to the project."
      onClose={onClose}
      footer={
        <Button
          label="Assign person"
          busy={busy}
          disabled={!ready || !chosen}
          onPress={() => {
            if (chosen) onAssign(chosen.membershipId);
          }}
        />
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail="Reconnect to make assignments."
        />
      ) : null}
      {problem ? <ProjectProblemBanner problem={problem} /> : null}
      {members.length ? (
        members.map((member) => (
          <ChoiceRow
            key={member.membershipId}
            title={member.displayName ?? member.email}
            detail={roleLabels[member.role]}
            selected={member.membershipId === membershipId}
            disabled={busy}
            onPress={() => setMembershipId(member.membershipId)}
          />
        ))
      ) : (
        <EmptyState
          title="No one else to assign"
          detail="All available company members are already assigned."
        />
      )}
    </Sheet>
  );
}

function ChoiceRow({
  title,
  detail,
  selected,
  disabled,
  onPress,
}: {
  title: string;
  detail?: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useFieldTheme();
  return (
    <ListRow
      title={title}
      detail={detail}
      selected={selected}
      disabled={disabled}
      onPress={onPress}
      trailing={selected ? <Check color={theme.label} size={20} /> : undefined}
    />
  );
}
