import {
  isClerkAPIResponseError,
  useAuth,
  useClerk,
  useOrganization,
  useOrganizationList,
  useUser,
} from "@clerk/expo";
import {
  Banner,
  Button,
  Chip,
  CompanySwitcherRow,
  EmptyState,
  ListRow,
  LoadingState,
  Screen,
  SectionHeader,
  Segmented,
  Sheet,
  TextArea,
  TextField,
} from "@scopesnap/ui-native";
import { workspaceUpdateSchema, type WorkspaceCurrent } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { SignOutButton } from "@/auth/sign-out-button";
import { useCompanySession } from "@/lib/use-company-client";
import { useFieldConnection } from "@/lib/use-field-connection";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
type Connection = ReturnType<typeof useFieldConnection>;
type Company = { id: string; name: string };
type Problem = { title: string; detail: string; tone?: "warning" | "danger" };
const roleLabels: Record<WorkspaceCurrent["role"], string> = {
  OWNER: "Owner",
  ADMINISTRATOR: "Administrator",
  ESTIMATOR: "Estimator",
  FIELD_TECHNICIAN: "Field technician",
  VIEWER: "Viewer",
};

function leaveSettings() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

function SettingsFrame({ children }: { children: ReactNode }) {
  return (
    <Screen
      title="Settings"
      subtitle="Your account, company, and this phone."
      onBack={leaveSettings}
      safeBottom
      scroll
    >
      {children}
    </Screen>
  );
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <SectionHeader title={title} />
      {children}
    </View>
  );
}

function ThisPhone() {
  return (
    <SettingsSection title="This phone">
      <ListRow title="Appearance" detail="Follows your phone’s light or dark setting." />
      <ListRow
        title="Capture storage"
        detail="Walkthroughs save on this phone first. They can sync to your company when connected."
      />
    </SettingsSection>
  );
}

function SettingsBody() {
  const { isLoaded, isSignedIn, orgId, sessionId } = useAuth();
  if (!isLoaded) {
    return (
      <SettingsFrame>
        <LoadingState label="Checking your account" />
        <ThisPhone />
      </SettingsFrame>
    );
  }
  if (!isSignedIn || !sessionId) {
    return (
      <SettingsFrame>
        <SettingsSection title="Account">
          <EmptyState
            title="You’re signed out"
            detail="Sign in to choose or create a company."
            action={<Button label="Sign in" onPress={() => router.replace("/sign-in")} />}
          />
        </SettingsSection>
        <ThisPhone />
      </SettingsFrame>
    );
  }
  return <SignedInSettings key={sessionId} sessionId={sessionId} orgId={orgId ?? null} />;
}

function SignedInSettings({
  sessionId,
  orgId,
}: {
  sessionId: string;
  orgId: string | null;
}) {
  const clerk = useClerk();
  const { user } = useUser();
  const { organization } = useOrganization();
  const { isLoaded, setActive, createOrganization, userMemberships } =
    useOrganizationList({
      userMemberships: { infinite: true },
    });
  const connection = useFieldConnection();
  const [sheet, setSheet] = useState<"switch" | "create" | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [created, setCreated] = useState<Company | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState<"switch" | "create" | null>(null);
  const inFlight = useRef(false);
  const memberships = userMemberships.data ?? [];
  const companies = memberships.map(({ organization: { id, name } }) => ({ id, name }));
  if (
    organization &&
    organization.id === orgId &&
    !companies.some(({ id }) => id === orgId)
  ) {
    companies.unshift({ id: organization.id, name: organization.name });
  }
  const activeCompany = companies.find(({ id }) => id === orgId);
  const companyActionBlocked =
    connection !== "available" || !isLoaded || pending !== null;

  function closeSheet() {
    if (inFlight.current) return;
    setSheet(null);
    setCompanyName("");
    setCreated(null);
    setProblem(null);
  }

  async function changeCompany(company?: Company) {
    const name = companyName.trim();
    if (
      inFlight.current ||
      companyActionBlocked ||
      !setActive ||
      clerk.session?.id !== sessionId
    )
      return;
    if (!company && !created && (!createOrganization || !name)) return;
    const action = company ? "switch" : "create";
    inFlight.current = true;
    setPending(action);
    setProblem(null);
    let target = company ?? created;
    try {
      if (!target && createOrganization) {
        const newCompany = await createOrganization({ name });
        if (clerk.session?.id !== sessionId) return;
        target = { id: newCompany.id, name: newCompany.name };
        setCreated(target);
        void userMemberships.revalidate();
      }
      if (!target || clerk.session?.id !== sessionId) return;
      await setActive({ organization: target.id });
      if (clerk.session?.id !== sessionId) return;
      inFlight.current = false;
      closeSheet();
    } catch (error: unknown) {
      if (clerk.session?.id !== sessionId) return;
      setProblem(
        target && action === "create"
          ? {
              title: "Company created but not selected",
              detail: "Try selecting it again. You don’t need to create it twice.",
            }
          : {
              title:
                action === "create"
                  ? "Could not create company"
                  : "Could not switch company",
              detail:
                (isClerkAPIResponseError(error) ? error.errors[0]?.message : undefined) ??
                "Check your connection and try again.",
            },
      );
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <SettingsFrame>
      <SettingsSection title="Account">
        <ListRow
          title={user?.fullName || "Signed in"}
          detail={user?.primaryEmailAddress?.emailAddress}
        />
      </SettingsSection>
      {connection === "offline" ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail="Connect to switch or create companies and make profile changes."
        />
      ) : null}
      <SettingsSection title="Company">
        {activeCompany ? <CompanySwitcherRow name={activeCompany.name} active /> : null}
        <ListRow
          title={orgId ? "Switch company" : "Choose company"}
          detail={
            orgId
              ? activeCompany
                ? undefined
                : "A company is active."
              : "No active company"
          }
          onPress={() => setSheet("switch")}
        />
      </SettingsSection>
      <SettingsSection title="Create company">
        <ListRow
          title="New company"
          detail="Set up a separate workspace."
          onPress={() => setSheet("create")}
        />
      </SettingsSection>
      <SettingsSection title="Profile">
        {orgId ? (
          <CompanyProfile key={orgId} connection={connection} />
        ) : (
          <ListRow
            title="Company profile"
            detail="Choose or create a company to view its profile."
          />
        )}
      </SettingsSection>
      <ThisPhone />
      <SettingsSection title="Sign out">
        <SignOutButton />
      </SettingsSection>
      {sheet === "switch" ? (
        <Sheet
          title={orgId ? "Switch company" : "Choose company"}
          detail="Select the workspace you want to open."
          onClose={closeSheet}
        >
          {pending === "switch" ? <Banner title="Switching company…" /> : null}
          {problem ? <Banner {...problem} tone={problem.tone ?? "danger"} /> : null}
          {connection === "offline" ? (
            <Banner
              title="Connection required"
              tone="offline"
              detail="Reconnect to select a company."
            />
          ) : null}
          {companies.map((company) => (
            <CompanySwitcherRow
              key={company.id}
              name={company.name}
              active={orgId === company.id}
              disabled={companyActionBlocked}
              onPress={() => {
                void changeCompany(company);
              }}
            />
          ))}
          {connection !== "offline" &&
          (!isLoaded || connection === "checking" || userMemberships.isLoading) ? (
            <LoadingState label="Loading companies" />
          ) : connection !== "offline" && userMemberships.isError ? (
            <Banner
              title="Could not load companies"
              tone="danger"
              detail="Check your connection and try again."
              action={
                <Button
                  label="Try again"
                  variant="secondary"
                  onPress={() => {
                    void userMemberships.revalidate();
                  }}
                />
              }
            />
          ) : connection !== "offline" && companies.length === 0 ? (
            <EmptyState
              title="No companies yet"
              detail="Create a company or ask your team for an invitation."
            />
          ) : null}
          {userMemberships.hasNextPage && connection === "available" ? (
            <Button
              label="Show more companies"
              variant="secondary"
              busy={userMemberships.isFetching}
              disabled={pending !== null}
              onPress={() => {
                void userMemberships.fetchNext();
              }}
            />
          ) : null}
        </Sheet>
      ) : null}
      {sheet === "create" ? (
        <Sheet
          title="Create company"
          detail="Your new company becomes active once it’s selected."
          onClose={closeSheet}
          footer={
            <Button
              label={
                pending
                  ? created
                    ? "Selecting company…"
                    : "Creating company…"
                  : created
                    ? "Select company"
                    : "Create company"
              }
              busy={pending === "create"}
              disabled={companyActionBlocked || (!created && !companyName.trim())}
              onPress={() => {
                void changeCompany();
              }}
            />
          }
        >
          {problem ? <Banner {...problem} tone={problem.tone ?? "danger"} /> : null}
          {connection === "offline" ? (
            <Banner
              title="Connection required"
              tone="offline"
              detail="Reconnect to set up a company."
            />
          ) : null}
          {connection !== "offline" && (!isLoaded || connection === "checking") ? (
            <LoadingState label="Getting company setup ready" />
          ) : null}
          {created ? (
            <ListRow title={created.name} detail="Company created" />
          ) : (
            <TextField
              label="Company name"
              value={companyName}
              onChangeText={setCompanyName}
              editable={!pending}
              autoCapitalize="words"
            />
          )}
        </Sheet>
      ) : null}
    </SettingsFrame>
  );
}

function workspaceProblem(error: unknown, saving = false): Problem {
  const code = error instanceof TRPCClientError ? error.data?.code : undefined;
  if (code === "PRECONDITION_FAILED") {
    return {
      title: "Company access is still syncing",
      detail: "Wait a moment, then try again.",
      tone: "warning",
    };
  }
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND") {
    return {
      title: saving ? "Profile changes aren’t allowed" : "Company profile unavailable",
      detail: saving
        ? "Check that you still have permission to manage this company."
        : "Check your active company and access, then try again.",
      tone: "warning",
    };
  }
  return {
    title: saving ? "Could not save profile" : "Could not load profile",
    detail: "Check your connection and try again.",
  };
}

function CompanyProfile({ connection }: { connection: Connection }) {
  const { client, isCurrentCompany } = useCompanySession();
  const [workspace, setWorkspace] = useState<WorkspaceCurrent | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  // A read already in flight must not overwrite a newer confirmed save.
  const saveRevision = useRef(0);

  useEffect(() => {
    if (connection !== "available") return;
    const request = new AbortController();
    const revision = saveRevision.current;
    const canApply = () =>
      !request.signal.aborted && isCurrentCompany() && revision === saveRevision.current;
    void client.workspace.current.query(undefined, { signal: request.signal }).then(
      (current) => {
        if (canApply()) {
          setWorkspace(current);
          setProblem(null);
        }
      },
      (error: unknown) => {
        if (canApply()) {
          const nextProblem = workspaceProblem(error);
          if (nextProblem.tone === "warning") {
            setWorkspace(null);
            setOpen(false);
          }
          setSaved(false);
          setProblem(nextProblem);
        }
      },
    );
    return () => request.abort();
  }, [attempt, client, connection, isCurrentCompany]);

  function retry() {
    setProblem(null);
    setAttempt((value) => value + 1);
  }

  if (!workspace) {
    if (connection === "offline") {
      return (
        <ListRow
          title="Company profile"
          detail="Connect to load this company’s profile."
        />
      );
    }
    if (problem) {
      return (
        <Banner
          {...problem}
          tone={problem.tone ?? "danger"}
          action={<Button label="Try again" variant="secondary" onPress={retry} />}
        />
      );
    }
    return <LoadingState label="Loading company profile" />;
  }

  return (
    <>
      <ListRow
        title="Company profile"
        detail={`${roleLabels[workspace.role]} · ${workspace.canManageOrganization ? "View and edit" : "View only"}`}
        onPress={() => {
          setSaved(false);
          setOpen(true);
        }}
      />
      {saved ? <Banner title="Company profile saved" tone="success" /> : null}
      {problem && connection === "available" ? (
        <Banner
          title="Could not refresh profile"
          tone="warning"
          detail="The last loaded details are still available."
          action={<Button label="Try again" variant="secondary" onPress={retry} />}
        />
      ) : null}
      {open ? (
        <ProfileSheet
          workspace={workspace}
          client={client}
          isCurrent={isCurrentCompany}
          connection={connection}
          stale={!!problem}
          onClose={() => setOpen(false)}
          onSaved={(current) => {
            saveRevision.current += 1;
            setWorkspace(current);
            setProblem(null);
            setSaved(true);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function profileFields(workspace: WorkspaceCurrent) {
  return {
    legalName: workspace.branding?.legalName ?? "",
    currencyCode: workspace.currencyCode,
    measurementSystem: workspace.measurementSystem,
    serviceCity: workspace.serviceCity ?? "",
    serviceRegion: workspace.serviceRegion ?? "",
    servicePostalCode: workspace.servicePostalCode ?? "",
    phone: workspace.branding?.phone ?? "",
    email: workspace.branding?.email ?? "",
    website: workspace.branding?.website ?? "",
    proposalNote: workspace.branding?.proposalNote ?? "",
  };
}

type ProfileFields = ReturnType<typeof profileFields>;
type FieldErrors = Partial<Record<keyof ProfileFields, string[]>>;

function ProfileSheet({
  workspace,
  client,
  isCurrent,
  connection,
  stale,
  onClose,
  onSaved,
}: {
  workspace: WorkspaceCurrent;
  client: ReturnType<typeof useCompanySession>["client"];
  isCurrent: () => boolean;
  connection: Connection;
  stale: boolean;
  onClose: () => void;
  onSaved: (workspace: WorkspaceCurrent) => void;
}) {
  const [fields, setFields] = useState(() => profileFields(workspace));
  const [invalid, setInvalid] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const canEdit =
    workspace.canManageOrganization && connection === "available" && !pending;
  const inputs = [
    { key: "legalName", label: "Legal name", autoCapitalize: "words" },
    {
      key: "currencyCode",
      label: "Currency code",
      autoCapitalize: "characters",
      helper: "Three letters, for example USD.",
    },
    { key: "serviceCity", label: "Service city", autoCapitalize: "words" },
    { key: "serviceRegion", label: "Service state or region", autoCapitalize: "characters" },
    { key: "servicePostalCode", label: "Service postal code" },
    { key: "phone", label: "Phone", keyboardType: "phone-pad" },
    {
      key: "email",
      label: "Email",
      keyboardType: "email-address",
      autoCapitalize: "none",
      autoCorrect: false,
    },
    {
      key: "website",
      label: "Website",
      keyboardType: "url",
      autoCapitalize: "none",
      autoCorrect: false,
    },
    { key: "proposalNote", label: "Proposal note" },
  ] as const;

  async function save() {
    if (!canEdit || inFlight.current || !isCurrent()) return;
    setProblem(null);
    const validated = workspaceUpdateSchema.safeParse({
      ...fields,
      currencyCode: fields.currencyCode.trim().toUpperCase(),
    });
    if (!validated.success) {
      setInvalid(validated.error.flatten().fieldErrors);
      return;
    }
    inFlight.current = true;
    setPending(true);
    try {
      const current = await client.workspace.updateSettings.mutate(validated.data);
      if (!isCurrent()) return;
      if (current.organizationId !== workspace.organizationId) {
        setProblem({
          title: "Could not confirm profile changes",
          detail: "Close this sheet and check that the correct company is active.",
        });
        return;
      }
      onSaved(current);
    } catch (error: unknown) {
      if (isCurrent()) setProblem(workspaceProblem(error, true));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Sheet
      title="Company profile"
      detail={workspace.name}
      onClose={() => {
        if (!inFlight.current) onClose();
      }}
      footer={
        workspace.canManageOrganization ? (
          <Button
            label={pending ? "Saving profile…" : "Save profile"}
            busy={pending}
            disabled={!canEdit}
            onPress={() => {
              void save();
            }}
          />
        ) : undefined
      }
    >
      <Chip label={roleLabels[workspace.role]} />
      {connection === "offline" ? (
        <Banner
          title="Showing last loaded profile"
          tone="offline"
          detail="Reconnect to refresh company details or save changes."
        />
      ) : stale ? (
        <Banner
          title="Could not refresh profile"
          tone="warning"
          detail="These details may be out of date."
        />
      ) : null}
      {!workspace.canManageOrganization ? (
        <Banner
          title="View-only access"
          detail="An owner or administrator can change this company’s profile."
        />
      ) : null}
      {problem ? <Banner {...problem} tone={problem.tone ?? "danger"} /> : null}
      {inputs.map(({ key, ...input }) => {
        if (!workspace.canManageOrganization) {
          return (
            <ListRow key={key} title={input.label} detail={fields[key] || "Not set"} />
          );
        }
        const Field = key === "proposalNote" ? TextArea : TextField;
        return (
          <Field
            key={key}
            {...input}
            value={fields[key]}
            editable={canEdit}
            error={invalid[key]?.[0]}
            onChangeText={(value) => {
              setFields((previous) => ({ ...previous, [key]: value }));
              setInvalid((previous) => ({ ...previous, [key]: undefined }));
            }}
          />
        );
      })}
      {workspace.canManageOrganization ? (
        <View className="gap-2">
          <Text className="font-sans text-sm text-muted">Measurements</Text>
          <Segmented
            value={fields.measurementSystem}
            options={[
              { value: "IMPERIAL", label: "Feet" },
              { value: "METRIC", label: "Meters" },
            ]}
            onChange={(measurementSystem) => {
              if (!canEdit) return;
              setFields((previous) => ({ ...previous, measurementSystem }));
            }}
          />
          <Text className="font-sans text-sm text-muted">
            Room sizes use feet unless you choose meters.
          </Text>
        </View>
      ) : (
        <ListRow
          title="Measurements"
          detail={fields.measurementSystem === "METRIC" ? "Meters" : "Feet"}
        />
      )}
    </Sheet>
  );
}

export default function SettingsScreen() {
  if (!publishableKey) {
    return (
      <SettingsFrame>
        <SettingsSection title="Account">
          <Banner
            title="Sign-in unavailable"
            tone="warning"
            detail="This install isn’t configured for company sign-in."
          />
        </SettingsSection>
        <ThisPhone />
      </SettingsFrame>
    );
  }

  return <SettingsBody />;
}
