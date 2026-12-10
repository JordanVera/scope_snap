"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

type CustomerOption = { id: string; displayName: string };
type PropertyOption = { id: string; name: string };

export function ProjectCreateForm({ customers }: { customers: CustomerOption[] }) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "new");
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
    if (customerId === "new") {
      setProperties([]);
      setPropertyId("new");
      return;
    }
    let cancelled = false;
    webApi.properties.list
      .query({ customerId })
      .then((rows) => {
        if (cancelled) {
          return;
        }
        setProperties(rows.map((row) => ({ id: row.id, name: row.name })));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessage(errorMessage(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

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
        const created = await webApi.customers.create.mutate({ displayName: customerName });
        nextCustomerId = created.id;
        if (contactName.trim()) {
          await webApi.customers.contacts.create.mutate({
            customerId: created.id,
            name: contactName,
            email: contactEmail,
          });
        }
      }

      let nextPropertyId = propertyId;
      if (propertyId === "new" || customerId === "new") {
        const created = await webApi.properties.create.mutate({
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
        const root = await webApi.areas.create.mutate({
          propertyId: nextPropertyId,
          name: rootArea,
        });
        if (childArea.trim()) {
          await webApi.areas.create.mutate({
            propertyId: nextPropertyId,
            parentAreaId: root.id,
            name: childArea,
          });
        }
      }

      const project = await webApi.projects.create.mutate({
        customerId: nextCustomerId,
        propertyId: nextPropertyId,
        name: projectName,
      });
      router.push(`/app/projects/${project.id}`);
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Customer</span>
        <select
          value={customerId}
          onChange={(event) => setCustomerId(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        >
          <option value="new">New customer</option>
          {customers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {customer.displayName}
            </option>
          ))}
        </select>
      </label>
      {customerId === "new" ? (
        <>
          <label className="grid gap-2 text-sm">
            <span className="text-muted">Customer name</span>
            <input
              required
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span className="text-muted">Contact name</span>
            <input
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span className="text-muted">Contact email</span>
            <input
              type="email"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
          </label>
        </>
      ) : null}
      {customerId === "new" ? null : (
        <label className="grid gap-2 text-sm">
          <span className="text-muted">Property</span>
          <select
            value={propertyId}
            onChange={(event) => setPropertyId(event.target.value)}
            className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
          >
            <option value="new">New property</option>
            {properties.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {propertyId === "new" || customerId === "new" ? (
        <>
          <label className="grid gap-2 text-sm">
            <span className="text-muted">Property name</span>
            <input
              required
              value={propertyName}
              onChange={(event) => setPropertyName(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span className="text-muted">Street</span>
            <input
              required
              value={line1}
              onChange={(event) => setLine1(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="grid gap-2 text-sm">
              <span className="text-muted">City</span>
              <input
                required
                value={city}
                onChange={(event) => setCity(event.target.value)}
                className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
              />
            </label>
            <label className="grid gap-2 text-sm">
              <span className="text-muted">State</span>
              <input
                required
                value={region}
                onChange={(event) => setRegion(event.target.value)}
                className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
              />
            </label>
            <label className="grid gap-2 text-sm">
              <span className="text-muted">Postal code</span>
              <input
                required
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value)}
                className="border-border bg-surface text-foreground numeric min-h-12 rounded-md border px-3"
              />
            </label>
          </div>
        </>
      ) : null}
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Area</span>
        <input
          value={rootArea}
          onChange={(event) => setRootArea(event.target.value)}
          placeholder="Main floor"
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Area inside it</span>
        <input
          value={childArea}
          onChange={(event) => setChildArea(event.target.value)}
          placeholder="Kitchen"
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Project name</span>
        <input
          required
          value={projectName}
          onChange={(event) => setProjectName(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      {message ? <p className="text-sm">{message}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-50 min-h-12 rounded-md px-4 text-sm font-medium"
      >
        Create project
      </button>
    </form>
  );
}
