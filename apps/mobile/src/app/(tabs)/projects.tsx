import { useAuth } from "@clerk/expo";
import {
  Banner,
  Button,
  Card,
  EmptyState,
  LoadingState,
  Screen,
  SectionHeader,
  useFieldTheme,
} from "@scopesnap/ui-native";
import { router } from "expo-router";
import { ChevronRight, FolderClosed, Plus } from "lucide-react-native";
import { useCallback } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useLocalWorkspace } from "@/capture/use-local-workspace";
import {
  ProjectProblemBanner,
  ProjectRoute,
  type ProjectScope,
  useProjectData,
} from "@/components/project-screen";

export default function ProjectsScreen() {
  return (
    <ProjectRoute title="Projects" eyebrow="Workspace">
      {(scope) => <ProjectsBody scope={scope} />}
    </ProjectRoute>
  );
}

function ProjectsBody({ scope }: { scope: ProjectScope }) {
  const { client, connection, isCurrent } = scope;
  const { orgId } = useAuth();
  const { current } = useLocalWorkspace(Platform.OS === "ios" ? orgId : null);
  const theme = useFieldTheme();
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [projects, workspace] = await Promise.all([
        client.projects.list.query(undefined, { signal }),
        client.workspace.current.query(undefined, { signal }),
      ]);
      return { projects, canCreate: workspace.canCreateProject };
    },
    [client],
  );
  const { data, problem, loading, reload } = useProjectData(
    scope,
    load,
    "Couldn’t load projects",
  );
  const offline = connection === "offline";
  const offlineCreate = Platform.OS === "ios" && current.kind === "ready" && current.canStartQuick;

  return (
    <Screen
      title="Projects"
      eyebrow="Workspace"
      subtitle="Find jobs by customer and property."
      scroll
      action={
        (offline ? offlineCreate : data?.canCreate || offlineCreate) ? (
          <Button
            label="New"
            disabled={Platform.OS !== "ios" && (offline || !!problem || loading)}
            icon={<Plus size={18} color={theme.onAction} />}
            onPress={() => {
              if (isCurrent()) router.push("/projects/new");
            }}
          />
        ) : undefined
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail={
            data?.projects.length
              ? "Showing projects already loaded on this screen. Reconnect to refresh the list."
              : "Connect to the internet to load your company’s projects."
          }
        />
      ) : problem ? (
        <ProjectProblemBanner problem={problem} onRetry={loading ? undefined : reload} />
      ) : null}
      {!data && !offline && loading ? <LoadingState label="Loading projects" /> : null}
      {data && !data.canCreate && !offline && !problem ? (
        <Banner
          title="Read-only access"
          detail="You can view company projects, but your role can’t create them."
        />
      ) : null}
      {data?.projects.length ? (
        <View className="gap-3">
          <SectionHeader
            title="Active projects"
            detail="Archived projects are not shown here."
          />
          {data.projects.map((project) => (
            <Pressable
              key={project.id}
              accessibilityRole="button"
              accessibilityLabel={`${project.name}. Customer: ${project.customerName}. Property: ${project.propertyName}.`}
              onPress={() => {
                if (isCurrent()) router.push(`/projects/${project.id}`);
              }}
              className="min-h-12 active:opacity-80"
            >
              <Card>
                <View className="flex-row items-start gap-3">
                  <View className="h-10 w-10 items-center justify-center rounded-md bg-accent">
                    <FolderClosed size={20} color={theme.label} />
                  </View>
                  <View className="flex-1 gap-1">
                    <Text className="font-display text-lg text-foreground">
                      {project.name}
                    </Text>
                    <Text className="font-sans text-sm text-foreground">
                      {project.customerName}
                    </Text>
                    <Text className="font-sans text-sm text-muted">
                      {project.propertyName}
                    </Text>
                  </View>
                  <ChevronRight color={theme.muted} size={20} />
                </View>
              </Card>
            </Pressable>
          ))}
        </View>
      ) : data && !offline && !problem && !loading ? (
        <EmptyState
          title="No active projects"
          detail={
            data.canCreate
              ? Platform.OS === "ios"
                ? "Tap New to start with photos or videos."
                : "Tap New to set up a project for a customer and property."
              : "Active projects will appear here when someone with access creates one."
          }
        />
      ) : null}
    </Screen>
  );
}
