import { useAuth } from "@clerk/expo";
import { Button, Screen } from "@scopesnap/ui-native";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { errorMessage, isPrecondition } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

type ProjectRow = {
  id: string;
  name: string;
  customerName: string;
  propertyName: string;
};

function ProjectsBody() {
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const client = useCompanyClient();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [message, setMessage] = useState("Loading projects…");

  useEffect(() => {
    if (!isLoaded) {
      return;
    }
    if (!isSignedIn) {
      setMessage("Sign in to see this company’s projects.");
      setProjects([]);
      return;
    }
    if (!orgId) {
      setMessage("Choose or create a company in Workspace.");
      setProjects([]);
      setCanCreate(false);
      return;
    }

    let cancelled = false;
    Promise.all([client.projects.list.query(), client.workspace.current.query()])
      .then(([rows, workspace]) => {
        if (cancelled) {
          return;
        }
        setProjects(rows);
        setCanCreate(workspace.canCreateProject);
        setMessage(rows.length === 0 ? "No projects yet." : "");
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setProjects([]);
        setCanCreate(false);
        setMessage(
          isPrecondition(error)
            ? "Signed in. Membership has not been mirrored yet."
            : errorMessage(error),
        );
      });

    return () => {
      cancelled = true;
    };
  }, [client, isLoaded, isSignedIn, orgId]);

  return (
    <Screen title="Projects" subtitle="Customers, properties, and the jobs they belong to." scroll>
      {message ? <Text className="font-sans text-base text-muted">{message}</Text> : null}
      {projects.map((project) => (
        <Pressable
          key={project.id}
          accessibilityRole="button"
          onPress={() => router.push(`/projects/${project.id}`)}
          className="min-h-12 justify-center rounded-md border border-border bg-surface px-4 py-3"
        >
          <Text className="font-sans text-base text-foreground">{project.name}</Text>
          <Text className="mt-1 font-sans text-sm text-muted">
            {project.customerName} · {project.propertyName}
          </Text>
        </Pressable>
      ))}
      {!isSignedIn && isLoaded ? (
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      ) : null}
      {canCreate ? (
        <Button label="New project" onPress={() => router.push("/projects/new")} />
      ) : null}
    </Screen>
  );
}

export default function ProjectsScreen() {
  if (!publishableKey) {
    return (
      <Screen title="Projects" subtitle="Customers, properties, and the jobs they belong to.">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before opening projects.
        </Text>
      </Screen>
    );
  }

  return <ProjectsBody />;
}
