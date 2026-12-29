import { useAuth } from "@clerk/expo";
import { Banner, Button, EmptyState, LoadingState, Screen } from "@scopesnap/ui-native";
import { TRPCClientError } from "@trpc/client";
import { router, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { createMobileClient } from "@/lib/trpc";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

export type ProjectScope = {
  client: ReturnType<typeof createMobileClient>;
  isCurrent: () => boolean;
  connection: ReturnType<typeof useFieldConnection>;
};

type ProjectRouteProps = {
  title: string;
  eyebrow: string;
  onBack?: () => void;
  children: (scope: ProjectScope) => ReactNode;
};

export function backToProjects() {
  if (router.canGoBack()) router.back();
  else router.replace("/estimates");
}

export function ProjectRoute({ children, ...frame }: ProjectRouteProps) {
  if (!publishableKey) {
    return (
      <ProjectFrame {...frame}>
        <Banner
          tone="warning"
          title="Sign-in unavailable"
          detail="This install is not set up for company sign-in. Contact the person who set up this build."
        />
      </ProjectFrame>
    );
  }
  return <CompanyProjectRoute {...frame}>{children}</CompanyProjectRoute>;
}

function ProjectFrame({
  title,
  eyebrow,
  onBack,
  children,
}: Omit<ProjectRouteProps, "children"> & { children: ReactNode }) {
  return (
    <Screen title={title} eyebrow={eyebrow} onBack={onBack} safeBottom={!!onBack} scroll>
      {children}
    </Screen>
  );
}

function CompanyProjectRoute({ children, ...frame }: ProjectRouteProps) {
  const { isLoaded, isSignedIn, orgId, sessionId } = useAuth();

  if (!isLoaded) {
    return (
      <ProjectFrame {...frame}>
        <LoadingState label="Checking company access" />
      </ProjectFrame>
    );
  }
  if (!isSignedIn || !sessionId) {
    return (
      <ProjectFrame {...frame}>
        <EmptyState
          title="Sign in to continue"
          detail="Projects belong to your company."
          action={<Button label="Sign in" onPress={() => router.replace("/sign-in")} />}
        />
      </ProjectFrame>
    );
  }
  if (!orgId) {
    return (
      <ProjectFrame {...frame}>
        <EmptyState
          title="Choose a company"
          detail="Choose or create a company before working with projects."
          action={
            <Button label="Open Settings" onPress={() => router.navigate("/settings")} />
          }
        />
      </ProjectFrame>
    );
  }

  return (
    <CompanyProjectSession key={`${sessionId}:${orgId}`}>
      {children}
    </CompanyProjectSession>
  );
}

function CompanyProjectSession({ children }: Pick<ProjectRouteProps, "children">) {
  const { client, isCurrentCompany } = useCompanySession();
  const connection = useFieldConnection();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const isCurrent = useCallback(
    () => mounted.current && isCurrentCompany(),
    [isCurrentCompany],
  );
  return children({ client, connection, isCurrent });
}

type ProjectProblem = { kind: "access" | "request"; title: string; detail: string };

export function projectProblem(error: unknown, fallback: string): ProjectProblem {
  const code = error instanceof TRPCClientError ? error.data?.code : undefined;
  if (code === "PRECONDITION_FAILED") {
    return {
      kind: "access",
      title: "Company access is still syncing",
      detail: "Wait a moment, then try again.",
    };
  }
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
    return {
      kind: "access",
      title: "Company access unavailable",
      detail: "Check that you’re signed in to the right company, then try again.",
    };
  }
  if (code === "NOT_FOUND") {
    return {
      kind: "access",
      title: "Record unavailable",
      detail: "It may no longer be available in this company.",
    };
  }
  return {
    kind: "request",
    title: fallback,
    detail: "Check your connection and try again.",
  };
}

export function ProjectProblemBanner({
  problem,
  onRetry,
}: {
  problem: ProjectProblem;
  onRetry?: () => void;
}) {
  return (
    <Banner
      title={problem.title}
      detail={problem.detail}
      tone={problem.kind === "access" ? "warning" : "danger"}
      action={
        onRetry ? (
          <Button variant="secondary" label="Try again" onPress={onRetry} />
        ) : undefined
      }
    />
  );
}

export function useProjectData<T>(
  { connection, isCurrent }: ProjectScope,
  query: (signal: AbortSignal) => Promise<T>,
  failureTitle: string,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    data: T | null;
    problem: ProjectProblem | null;
    loading: boolean;
  }>({
    data: null,
    problem: null,
    loading: true,
  });
  const reload = useCallback(() => {
    setState((previous) => ({ ...previous, loading: true }));
    setAttempt((value) => value + 1);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (connection !== "available" || !isCurrent()) return;
      const operation = new AbortController();
      setState((previous) => ({ ...previous, loading: true }));
      void query(operation.signal).then(
        (data) => {
          if (!operation.signal.aborted && isCurrent())
            setState({ data, problem: null, loading: false });
        },
        (error: unknown) => {
          if (operation.signal.aborted || !isCurrent()) return;
          const problem = projectProblem(error, failureTitle);
          setState((previous) => ({
            data: problem.kind === "access" ? null : previous.data,
            problem,
            loading: false,
          }));
        },
      );
      return () => operation.abort();
    }, [attempt, connection, failureTitle, isCurrent, query]),
  );

  return { ...state, reload };
}
