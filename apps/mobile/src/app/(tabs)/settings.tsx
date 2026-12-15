import { useAuth, useOrganizationList } from "@clerk/expo";
import type { WorkspaceCurrent } from "@scopesnap/validators";
import { Button, Screen, TextField } from "@scopesnap/ui-native";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { SignOutButton } from "@/auth/sign-out-button";
import { errorMessage, isPrecondition } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function SettingsBody() {
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const {
    isLoaded: orgsLoaded,
    setActive,
    createOrganization,
    userMemberships,
  } = useOrganizationList({
    userMemberships: { infinite: true },
  });
  const client = useCompanyClient();
  const [companyName, setCompanyName] = useState("");
  const [workspace, setWorkspace] = useState<WorkspaceCurrent | null>(null);
  const [legalName, setLegalName] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [proposalNote, setProposalNote] = useState("");
  const [message, setMessage] = useState<string | null>("Loading workspace…");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }
    if (!isSignedIn) {
      setWorkspace(null);
      setMessage("Sign in to choose a company.");
      return;
    }
    if (!orgId) {
      setWorkspace(null);
      setMessage("Create a company or choose one below.");
      return;
    }

    let cancelled = false;
    client.workspace.current
      .query()
      .then((current) => {
        if (cancelled) {
          return;
        }
        setWorkspace(current);
        setLegalName(current.branding?.legalName ?? "");
        setCurrencyCode(current.currencyCode);
        setPhone(current.branding?.phone ?? "");
        setEmail(current.branding?.email ?? "");
        setWebsite(current.branding?.website ?? "");
        setProposalNote(current.branding?.proposalNote ?? "");
        setMessage("");
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setWorkspace(null);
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

  async function choose(organizationId: string) {
    if (!setActive) {
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      await setActive({ organization: organizationId });
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The company could not be selected.",
      );
    } finally {
      setPending(false);
    }
  }

  async function createCompany() {
    if (!createOrganization || !setActive) {
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const created = await createOrganization({ name: companyName.trim() });
      await setActive({ organization: created.id });
      setCompanyName("");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The company could not be created.",
      );
    } finally {
      setPending(false);
    }
  }

  async function saveProfile() {
    setPending(true);
    setMessage(null);
    try {
      const current = await client.workspace.updateSettings.mutate({
        currencyCode: currencyCode.trim().toUpperCase(),
        legalName,
        phone,
        email,
        website,
        proposalNote,
      });
      setWorkspace(current);
      setMessage("Saved.");
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const memberships = userMemberships?.data ?? [];

  return (
    <Screen
      title="Settings"
      subtitle="Company profile, the active organization, and this phone."
      scroll
    >
      {message ? <Text className="font-sans text-base text-muted">{message}</Text> : null}
      {isSignedIn && orgsLoaded
        ? memberships.map((membership) => {
            const active = membership.organization.id === orgId;
            return (
              <Pressable
                key={membership.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                disabled={pending}
                onPress={() => {
                  void choose(membership.organization.id);
                }}
                className={
                  active
                    ? "min-h-12 justify-center rounded-md border border-primary bg-surface px-4"
                    : "min-h-12 justify-center rounded-md border border-border bg-surface px-4"
                }
              >
                <Text className="font-sans text-base text-foreground">
                  {membership.organization.name}
                </Text>
              </Pressable>
            );
          })
        : null}
      {isSignedIn ? (
        <>
          <TextField
            label="New company"
            value={companyName}
            onChangeText={setCompanyName}
          />
          <Button
            label="Create company"
            disabled={pending || companyName.trim().length === 0}
            onPress={() => {
              void createCompany();
            }}
          />
        </>
      ) : null}
      {workspace ? (
        <>
          <Text className="font-sans text-base text-foreground">{workspace.name}</Text>
          <Text className="font-sans text-sm text-muted">Role {workspace.role}</Text>
          {workspace.canManageOrganization ? (
            <>
              <TextField
                label="Legal name"
                value={legalName}
                onChangeText={setLegalName}
              />
              <TextField
                label="Currency"
                value={currencyCode}
                onChangeText={setCurrencyCode}
              />
              <TextField label="Phone" value={phone} onChangeText={setPhone} />
              <TextField label="Email" value={email} onChangeText={setEmail} />
              <TextField label="Website" value={website} onChangeText={setWebsite} />
              <TextField
                label="Proposal note"
                value={proposalNote}
                onChangeText={setProposalNote}
              />
              <Text className="font-sans text-sm text-muted">
                Logo upload is Phase 4. The price book is not in this build.
              </Text>
              <Button
                label="Save profile"
                disabled={pending}
                onPress={() => {
                  void saveProfile();
                }}
              />
            </>
          ) : (
            <Text className="font-sans text-base text-muted">
              Your role can view the company profile. Changing it needs an owner or
              administrator.
            </Text>
          )}
        </>
      ) : null}
      {isSignedIn ? <SignOutButton /> : null}
    </Screen>
  );
}

export default function SettingsScreen() {
  if (!publishableKey) {
    return (
      <Screen title="Settings" subtitle="Company profile, the active organization, and this phone.">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before switching
          companies.
        </Text>
      </Screen>
    );
  }

  return <SettingsBody />;
}
