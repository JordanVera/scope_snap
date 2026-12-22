import {
  Banner,
  Button,
  Card,
  EmptyState,
  ListRow,
  LoadingState,
  Screen,
  SectionHeader,
  Sheet,
  TextField,
  useFieldTheme,
} from "@scopesnap/ui-native";
import type { Property } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { router } from "expo-router";
import { Check, ChevronDown } from "lucide-react-native";
import { useAuth } from "@clerk/expo";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Platform, Text, View } from "react-native";
import { isExpoGo } from "@/capture/runtime";
import {
  backToProjects,
  projectProblem,
  ProjectProblemBanner,
  ProjectRoute,
  type ProjectScope,
  useProjectData,
} from "@/components/project-screen";

type CustomerOption = { id: string; displayName: string };
type PropertyOption = Pick<Property, "id" | "name" | "line1" | "city" | "region">;
type WriteStep = "customer" | "contact" | "property" | "area" | "project";
type Problem = ReturnType<typeof projectProblem>;

const validationDetails: Record<WriteStep, string> = {
  customer: "Enter a customer name of up to 200 characters.",
  contact: "Check the contact name and use a valid email address if you enter one.",
  property:
    "Check the property name and address. Each field is required and can be up to 200 characters.",
  area: "Use a name of up to 200 characters for each area you add.",
  project: "Enter a project name of up to 200 characters.",
};

function propertyAddress(property: PropertyOption) {
  return [property.line1, property.city, property.region].filter(Boolean).join(", ");
}

export default function NewProjectScreen() {
  if (Platform.OS === "ios") {
    return (
      <ProjectRoute title="Evidence" eyebrow="New project" onBack={backToProjects}>
        {(scope) => <NewEvidenceProject scope={scope} />}
      </ProjectRoute>
    );
  }
  return (
    <ProjectRoute title="New project" eyebrow="Project setup" onBack={backToProjects}>
      {(scope) => <NewProjectForm scope={scope} />}
    </ProjectRoute>
  );
}

function NewEvidenceProject({ scope }: { scope: ProjectScope }) {
  const { orgId } = useAuth();
  const { client, connection, isCurrent } = scope;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!orgId || isExpoGo()) return;
    const organization = orgId;
    let active = true;
    async function open() {
      try {
        const repo = await import("@/capture/repository");
        if (!active || !isCurrent()) return;
        if (!repo.readActiveOrganizationId(organization)) {
          if (connection === "checking") return;
          if (connection === "offline") throw new Error("Company is not cached.");
          const workspace = await client.workspace.current.query();
          if (!active || !isCurrent()) return;
          repo.saveSession({
            organizationId: workspace.organizationId,
            clerkOrganizationId: organization,
            role: workspace.role,
          });
        }
        const id = repo.startQuickWalkthrough(null, true);
        router.replace(`/review/${id}`);
      } catch {
        if (active && isCurrent()) setFailed(true);
      }
    }
    void open();
    return () => { active = false; };
  }, [attempt, client, connection, isCurrent, orgId]);

  return (
    <Screen title="Evidence" onBack={backToProjects} safeBottom>
      {isExpoGo() ? (
        <EmptyState title="Development build required" detail="Open this project in a ScopeSnap development build." />
      ) : failed ? (
        <Banner
          title="Could not open a new project"
          detail="Check company access or reconnect to save this company on your phone."
          tone="warning"
          action={<Button label="Try again" onPress={() => { setFailed(false); setAttempt((n) => n + 1); }} />}
        />
      ) : (
        <LoadingState label="Opening Evidence" />
      )}
    </Screen>
  );
}

function NewProjectForm({ scope }: { scope: ProjectScope }) {
  const { client, connection, isCurrent } = scope;
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [customerPicker, setCustomerPicker] = useState(false);
  const [property, setProperty] = useState<PropertyOption | null>(null);
  const [propertyName, setPropertyName] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [region, setRegion] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [rootArea, setRootArea] = useState("");
  const [childArea, setChildArea] = useState("");
  const [projectName, setProjectName] = useState("");
  const [areaError, setAreaError] = useState<string>();
  const [failure, setFailure] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const writing = useRef(false);
  const loadCustomers = useCallback(
    (signal: AbortSignal) => client.customers.list.query(undefined, { signal }),
    [client],
  );
  const customers = useProjectData(scope, loadCustomers, "Couldn’t load customers");
  const offline = connection === "offline";
  const canSubmit = connection === "available" && customers.problem?.kind !== "access";

  async function submit() {
    if (!isCurrent() || !canSubmit || writing.current) return;
    if (childArea.trim() && !rootArea.trim()) {
      setAreaError("Add the parent area before the area inside it.");
      return;
    }
    Keyboard.dismiss();
    writing.current = true;
    setPending(true);
    setAreaError(undefined);
    setFailure(null);
    let step: WriteStep = "customer";
    let savedDetails = false;
    const activeClient = () => {
      if (!isCurrent()) throw new Error("Company changed");
      return client;
    };

    try {
      let nextCustomerId: string;
      if (customer) {
        nextCustomerId = customer.id;
      } else {
        const created = await activeClient().customers.create.mutate({
          displayName: customerName,
        });
        savedDetails = true;
        nextCustomerId = created.id;
        if (contactName.trim()) {
          step = "contact";
          await activeClient().customers.contacts.create.mutate({
            customerId: created.id,
            name: contactName,
            email: contactEmail,
          });
        }
      }

      let nextPropertyId: string;
      if (property && customer) {
        nextPropertyId = property.id;
      } else {
        step = "property";
        const created = await activeClient().properties.create.mutate({
          customerId: nextCustomerId,
          name: propertyName,
          line1,
          city,
          region,
          postalCode,
        });
        savedDetails = true;
        nextPropertyId = created.id;
      }

      if (rootArea.trim()) {
        step = "area";
        const root = await activeClient().areas.create.mutate({
          propertyId: nextPropertyId,
          name: rootArea,
        });
        savedDetails = true;
        if (childArea.trim()) {
          await activeClient().areas.create.mutate({
            propertyId: nextPropertyId,
            parentAreaId: root.id,
            name: childArea,
          });
        }
      }

      step = "project";
      const project = await activeClient().projects.create.mutate({
        customerId: nextCustomerId,
        propertyId: nextPropertyId,
        name: projectName,
      });
      if (isCurrent()) router.replace(`/projects/${project.id}`);
    } catch (error) {
      if (!isCurrent()) return;
      const problem =
        error instanceof TRPCClientError && error.data?.code === "BAD_REQUEST"
          ? {
              kind: "request" as const,
              title: "Check project setup",
              detail: validationDetails[step],
            }
          : projectProblem(error, "Couldn’t finish creating the project");
      setFailure({
        ...problem,
        detail: savedDetails
          ? `${problem.detail} Some details were saved. Check existing records before retrying.`
          : problem.detail,
      });
      if (savedDetails && !customer) customers.reload();
    } finally {
      writing.current = false;
      if (isCurrent()) setPending(false);
    }
  }

  function chooseCustomer(next: CustomerOption | null) {
    if (!isCurrent()) return;
    if (next?.id !== customer?.id) setProperty(null);
    setCustomer(next);
    setCustomerPicker(false);
  }

  return (
    <Screen
      title="New project"
      eyebrow="Project setup"
      onBack={backToProjects}
      scroll
      safeBottom
      footer={
        <>
          {failure ? <ProjectProblemBanner problem={failure} /> : null}
          {areaError ? (
            <Text
              className="font-sans text-sm text-danger"
              accessibilityLiveRegion="polite"
            >
              Check the areas before creating the project.
            </Text>
          ) : null}
          <Button
            label="Create project"
            busy={pending}
            disabled={!canSubmit}
            onPress={() => {
              void submit();
            }}
          />
        </>
      }
    >
      {offline ? (
        <Banner
          title="You’re offline"
          tone="offline"
          detail="Keep this form open and reconnect to create the project. Nothing from this form is queued to sync."
        />
      ) : null}
      {customers.problem?.kind === "access" && !offline ? (
        <ProjectProblemBanner
          problem={customers.problem}
          onRetry={customers.loading ? undefined : customers.reload}
        />
      ) : null}
      <Card>
        <SectionHeader title="Customer" detail="Choose a customer or add a new one." />
        <SelectionRow
          title={customer?.displayName ?? "New customer"}
          detail={customer ? "Existing customer" : undefined}
          disabled={pending}
          onPress={() => setCustomerPicker(true)}
        />
        {!customer ? (
          <>
            <TextField
              label="Customer name"
              value={customerName}
              onChangeText={setCustomerName}
              editable={!pending}
            />
            <TextField
              label="Contact name (optional)"
              value={contactName}
              onChangeText={setContactName}
              editable={!pending}
            />
            <TextField
              label="Contact email (optional)"
              value={contactEmail}
              onChangeText={setContactEmail}
              editable={!pending}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              helper="Only saved when you enter a contact name."
            />
          </>
        ) : null}
      </Card>
      <Card>
        <SectionHeader
          title="Property"
          detail={
            customer
              ? "Choose where the work will take place."
              : "Add the job address for this customer."
          }
        />
        {customer ? (
          <PropertyPicker
            key={customer.id}
            scope={scope}
            customerId={customer.id}
            property={property}
            onChange={setProperty}
            disabled={pending}
          />
        ) : null}
        {!property ? (
          <>
            <TextField
              label="Property name"
              value={propertyName}
              onChangeText={setPropertyName}
              editable={!pending}
            />
            <TextField
              label="Street address"
              value={line1}
              onChangeText={setLine1}
              editable={!pending}
            />
            <TextField
              label="City"
              value={city}
              onChangeText={setCity}
              editable={!pending}
            />
            <TextField
              label="State or region"
              value={region}
              onChangeText={setRegion}
              editable={!pending}
            />
            <TextField
              label="Postal code"
              value={postalCode}
              onChangeText={setPostalCode}
              editable={!pending}
            />
          </>
        ) : null}
      </Card>
      <Card>
        <SectionHeader
          title="Areas"
          detail="Optional. Start with one area and add a smaller area inside it."
        />
        <TextField
          label="Parent area"
          value={rootArea}
          editable={!pending}
          placeholder="Main floor"
          onChangeText={(text) => {
            setRootArea(text);
            setAreaError(undefined);
          }}
          error={areaError}
        />
        <TextField
          label="Area inside it"
          value={childArea}
          editable={!pending}
          placeholder="Kitchen"
          onChangeText={(text) => {
            setChildArea(text);
            setAreaError(undefined);
          }}
        />
      </Card>
      <View className="gap-3 px-1 pb-1">
        <SectionHeader
          title="Project name"
          detail="Use a name your team can find in the project list."
        />
        <TextField
          label="Name"
          accessibilityLabel="Project name"
          value={projectName}
          onChangeText={setProjectName}
          editable={!pending}
        />
      </View>
      {customerPicker ? (
        <Sheet title="Choose a customer" onClose={() => setCustomerPicker(false)}>
          <ChoiceRow
            title="New customer"
            selected={!customer}
            onPress={() => chooseCustomer(null)}
          />
          <PickerStatus
            scope={scope}
            loading={customers.loading}
            hasData={customers.data !== null}
            problem={customers.problem}
            reload={customers.reload}
            subject="customers"
          />
          {customers.data?.map((row) => (
            <ChoiceRow
              key={row.id}
              title={row.displayName}
              selected={customer?.id === row.id}
              onPress={() => chooseCustomer(row)}
            />
          ))}
          {customers.data?.length === 0 &&
          !customers.problem &&
          !offline &&
          !customers.loading ? (
            <EmptyState
              title="No existing customers"
              detail="Choose New customer to enter their details."
            />
          ) : null}
        </Sheet>
      ) : null}
    </Screen>
  );
}

function PropertyPicker({
  scope,
  customerId,
  property,
  onChange,
  disabled,
}: {
  scope: ProjectScope;
  customerId: string;
  property: PropertyOption | null;
  onChange: (property: PropertyOption | null) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { client, isCurrent, connection } = scope;
  const load = useCallback(
    (signal: AbortSignal) => client.properties.list.query({ customerId }, { signal }),
    [client, customerId],
  );
  const { data, loading, problem, reload } = useProjectData(
    scope,
    load,
    "Couldn’t load properties",
  );

  function choose(next: PropertyOption | null) {
    if (!isCurrent()) return;
    onChange(next);
    setOpen(false);
  }

  return (
    <>
      <SelectionRow
        title={property?.name ?? "New property"}
        detail={property ? propertyAddress(property) : undefined}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet title="Choose a property" onClose={() => setOpen(false)}>
          <ChoiceRow
            title="New property"
            selected={!property}
            onPress={() => choose(null)}
          />
          <PickerStatus
            scope={scope}
            hasData={data !== null}
            loading={loading}
            problem={problem}
            reload={reload}
            subject="properties"
          />
          {data?.map((row) => (
            <ChoiceRow
              key={row.id}
              title={row.name}
              detail={propertyAddress(row)}
              selected={property?.id === row.id}
              onPress={() => choose(row)}
            />
          ))}
          {data?.length === 0 && !problem && connection === "available" && !loading ? (
            <EmptyState
              title="No existing properties"
              detail="Choose New property to add an address."
            />
          ) : null}
        </Sheet>
      ) : null}
    </>
  );
}

function SelectionRow({
  title,
  detail,
  onPress,
  disabled,
}: {
  title: string;
  detail?: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const theme = useFieldTheme();
  return (
    <ListRow
      title={title}
      detail={detail}
      selected
      onPress={onPress}
      disabled={disabled}
      trailing={<ChevronDown color={theme.ink} size={19} />}
    />
  );
}

function ChoiceRow({
  title,
  detail,
  selected,
  onPress,
}: {
  title: string;
  detail?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useFieldTheme();
  return (
    <ListRow
      title={title}
      detail={detail}
      selected={selected}
      onPress={onPress}
      trailing={selected ? <Check color={theme.label} size={20} /> : undefined}
    />
  );
}

function PickerStatus({
  scope,
  subject,
  hasData,
  loading,
  problem,
  reload,
}: {
  scope: ProjectScope;
  subject: string;
  hasData: boolean;
  loading: boolean;
  problem: Problem | null;
  reload: () => void;
}) {
  if (scope.connection === "offline") {
    return (
      <Banner
        title="You’re offline"
        tone="offline"
        detail={`Reconnect to load existing ${subject}.`}
      />
    );
  }
  if (problem)
    return (
      <ProjectProblemBanner problem={problem} onRetry={loading ? undefined : reload} />
    );
  if (!hasData && loading) return <LoadingState label={`Loading ${subject}`} />;
  return null;
}
