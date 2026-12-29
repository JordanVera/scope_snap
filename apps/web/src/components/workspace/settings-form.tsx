"use client";

import type { WorkspaceCurrent } from "@scopesnap/validators";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

export function SettingsForm({ workspace }: { workspace: WorkspaceCurrent }) {
  const router = useRouter();
  const [currencyCode, setCurrencyCode] = useState(workspace.currencyCode);
  const [measurementSystem, setMeasurementSystem] = useState(workspace.measurementSystem);
  const [legalName, setLegalName] = useState(workspace.branding?.legalName ?? "");
  const [phone, setPhone] = useState(workspace.branding?.phone ?? "");
  const [email, setEmail] = useState(workspace.branding?.email ?? "");
  const [website, setWebsite] = useState(workspace.branding?.website ?? "");
  const [proposalNote, setProposalNote] = useState(workspace.branding?.proposalNote ?? "");
  const [serviceCity, setServiceCity] = useState(workspace.serviceCity ?? "");
  const [serviceRegion, setServiceRegion] = useState(workspace.serviceRegion ?? "");
  const [servicePostalCode, setServicePostalCode] = useState(workspace.servicePostalCode ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!workspace.canManageOrganization) {
    return (
      <dl className="border-border grid gap-4 border-t pt-6 text-sm">
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Currency</dt>
          <dd className="numeric">{workspace.currencyCode}</dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Measurements</dt>
          <dd>{workspace.measurementSystem === "METRIC" ? "Meters" : "Feet"}</dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Legal name</dt>
          <dd>{workspace.branding?.legalName ?? "Not set"}</dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Service area</dt>
          <dd>
            {[workspace.serviceCity, workspace.serviceRegion, workspace.servicePostalCode]
              .filter(Boolean)
              .join(", ") || "Not set"}
          </dd>
        </div>
        <p className="text-muted">Your role can view the company profile. Changing it needs an owner or administrator.</p>
      </dl>
    );
  }

  async function save() {
    setPending(true);
    setMessage(null);
    try {
      await webApi.workspace.updateSettings.mutate({
        currencyCode,
        measurementSystem,
        legalName,
        phone,
        email,
        website,
        proposalNote,
        serviceCity,
        serviceRegion,
        servicePostalCode,
      });
      setMessage("Saved.");
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Legal name</span>
        <input
          value={legalName}
          onChange={(event) => setLegalName(event.target.value)}
          required
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Currency</span>
        <input
          value={currencyCode}
          onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())}
          maxLength={3}
          required
          className="border-border bg-surface text-foreground numeric min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Measurements</span>
        <select
          value={measurementSystem}
          onChange={(event) =>
            setMeasurementSystem(event.target.value === "METRIC" ? "METRIC" : "IMPERIAL")
          }
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        >
          <option value="IMPERIAL">Feet</option>
          <option value="METRIC">Meters</option>
        </select>
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Phone</span>
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Email</span>
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Website</span>
        <input
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Service city</span>
        <input
          value={serviceCity}
          onChange={(event) => setServiceCity(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Service state or region</span>
        <input
          value={serviceRegion}
          onChange={(event) => setServiceRegion(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Service postal code</span>
        <input
          value={servicePostalCode}
          onChange={(event) => setServicePostalCode(event.target.value)}
          className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
        />
      </label>
      <label className="grid gap-2 text-sm">
        <span className="text-muted">Proposal note</span>
        <textarea
          value={proposalNote}
          onChange={(event) => setProposalNote(event.target.value)}
          rows={4}
          className="border-border bg-surface text-foreground rounded-md border px-3 py-3"
        />
      </label>
      <p className="text-muted text-sm">
        Logo upload is Phase 4. This screen stores the company text a proposal will use later.
      </p>
      {message ? <p className="text-sm">{message}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-50 min-h-12 rounded-md px-4 text-sm font-medium"
      >
        Save profile
      </button>
    </form>
  );
}
