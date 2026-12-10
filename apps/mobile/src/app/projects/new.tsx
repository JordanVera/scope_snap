import { Button, Screen, TextField } from "@scopesnap/ui-native";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { errorMessage } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

type CustomerOption = { id: string; displayName: string };
type PropertyOption = { id: string; name: string };

export default function NewProjectScreen() {
  if (!publishableKey) {
    return (
      <Screen title="New project">
        <Text className="font-sans text-base text-muted">
          Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before creating a project.
        </Text>
      </Screen>
    );
  }

  return <NewProjectForm />;
}

function NewProjectForm() {
  const client = useCompanyClient();
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerId, setCustomerId] = useState("new");
  const [customerName, setCustomerName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [propertyId, setPropertyId] = useState("new");
  const [propertyName, setPropertyName] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [region, setRegion] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [rootArea, setRootArea] = useState("");
  const [childArea, setChildArea] = useState("");
  const [projectName, setProjectName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    client.customers.list
      .query()
      .then((rows) => {
        if (!cancelled) {
          setCustomers(rows);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessage(errorMessage(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    if (customerId === "new") {
      setProperties([]);
      setPropertyId("new");
      return;
    }
    let cancelled = false;
    client.properties.list
      .query({ customerId })
      .then((rows) => {
        if (!cancelled) {
          setProperties(rows.map((row) => ({ id: row.id, name: row.name })));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessage(errorMessage(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, customerId]);

  async function submit() {
    if (childArea.trim() && !rootArea.trim()) {
      setMessage("Add the parent area before the area inside it.");
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      let nextCustomerId = customerId;
      if (customerId === "new") {
        const created = await client.customers.create.mutate({ displayName: customerName });
        nextCustomerId = created.id;
        if (contactName.trim()) {
          await client.customers.contacts.create.mutate({
            customerId: created.id,
            name: contactName,
            email: contactEmail,
          });
        }
      }

      let nextPropertyId = propertyId;
      if (propertyId === "new" || customerId === "new") {
        const created = await client.properties.create.mutate({
          customerId: nextCustomerId,
          name: propertyName,
          line1,
          city,
          region,
          postalCode,
        });
        nextPropertyId = created.id;
      }

      if (rootArea.trim()) {
        const root = await client.areas.create.mutate({
          propertyId: nextPropertyId,
          name: rootArea,
        });
        if (childArea.trim()) {
          await client.areas.create.mutate({
            propertyId: nextPropertyId,
            parentAreaId: root.id,
            name: childArea,
          });
        }
      }

      const project = await client.projects.create.mutate({
        customerId: nextCustomerId,
        propertyId: nextPropertyId,
        name: projectName,
      });
      router.replace(`/projects/${project.id}`);
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return (
    <Screen title="New project" subtitle="Customer, property, and optional nested areas." scroll>
      <Pressable accessibilityRole="button" onPress={() => router.back()} className="min-h-12 justify-center">
        <Text className="font-sans text-base text-primary">Back</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => setCustomerId("new")}
        className="min-h-12 justify-center rounded-md border border-border bg-surface px-4"
      >
        <Text className="font-sans text-base text-foreground">
          {customerId === "new" ? "New customer" : "Switch to a new customer"}
        </Text>
      </Pressable>
      {customers.map((customer) => (
        <Pressable
          key={customer.id}
          accessibilityRole="button"
          accessibilityState={{ selected: customerId === customer.id }}
          onPress={() => setCustomerId(customer.id)}
          className={
            customerId === customer.id
              ? "min-h-12 justify-center rounded-md border border-primary bg-surface px-4"
              : "min-h-12 justify-center rounded-md border border-border bg-surface px-4"
          }
        >
          <Text className="font-sans text-base text-foreground">{customer.displayName}</Text>
        </Pressable>
      ))}
      {customerId === "new" ? (
        <>
          <TextField label="Customer name" value={customerName} onChangeText={setCustomerName} />
          <TextField label="Contact name" value={contactName} onChangeText={setContactName} />
          <TextField label="Contact email" value={contactEmail} onChangeText={setContactEmail} />
        </>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPropertyId("new")}
            className="min-h-12 justify-center rounded-md border border-border bg-surface px-4"
          >
            <Text className="font-sans text-base text-foreground">New property</Text>
          </Pressable>
          {properties.map((property) => (
            <Pressable
              key={property.id}
              accessibilityRole="button"
              accessibilityState={{ selected: propertyId === property.id }}
              onPress={() => setPropertyId(property.id)}
              className={
                propertyId === property.id
                  ? "min-h-12 justify-center rounded-md border border-primary bg-surface px-4"
                  : "min-h-12 justify-center rounded-md border border-border bg-surface px-4"
              }
            >
              <Text className="font-sans text-base text-foreground">{property.name}</Text>
            </Pressable>
          ))}
        </>
      )}
      {propertyId === "new" || customerId === "new" ? (
        <>
          <TextField label="Property name" value={propertyName} onChangeText={setPropertyName} />
          <TextField label="Street" value={line1} onChangeText={setLine1} />
          <TextField label="City" value={city} onChangeText={setCity} />
          <TextField label="State" value={region} onChangeText={setRegion} />
          <TextField label="Postal code" value={postalCode} onChangeText={setPostalCode} />
        </>
      ) : null}
      <TextField label="Area" value={rootArea} onChangeText={setRootArea} placeholder="Main floor" />
      <TextField label="Area inside it" value={childArea} onChangeText={setChildArea} placeholder="Kitchen" />
      <TextField label="Project name" value={projectName} onChangeText={setProjectName} />
      {message ? <Text className="font-sans text-base text-muted">{message}</Text> : null}
      <Button
        label="Create project"
        disabled={pending}
        onPress={() => {
          void submit();
        }}
      />
    </Screen>
  );
}
