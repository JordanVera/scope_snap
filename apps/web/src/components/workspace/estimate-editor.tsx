"use client";

import type { EstimateView } from "@scopesnap/validators";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

type CatalogItem = {
  id: string;
  name: string;
  unitPrice: string | null;
  unitCost?: string | null;
};

const field = "border-border bg-surface text-foreground min-h-12 rounded-md border px-3";
const button = "bg-primary text-primary-foreground min-h-12 rounded-md px-4 disabled:opacity-50";

export function EstimateEditor({
  projectId,
  estimate,
  items,
}: {
  projectId: string;
  estimate: EstimateView;
  items: CatalogItem[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sectionName, setSectionName] = useState("");
  const [adjustmentLabel, setAdjustmentLabel] = useState("");
  const [adjustmentValue, setAdjustmentValue] = useState("");
  const version = estimate.version;
  const draft = version?.status === "DRAFT";

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setMessage(null);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-8 grid gap-10">
      <div className="flex flex-wrap gap-3">
        <button className={button} disabled={pending} type="button" onClick={() => void run(() => webApi.estimates.build.mutate({ projectId }))}>
          Rebuild draft estimate
        </button>
        {version ? (
          <button className={button} disabled={pending} type="button" onClick={() => void run(() => webApi.estimates.refresh.mutate({ id: version.id }))}>
            Refresh prices
          </button>
        ) : null}
        {draft && version ? (
          <button className={button} disabled={pending} type="button" onClick={() => void run(() => webApi.estimates.saveVersion.mutate({ id: version.id }))}>
            Save version
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        {estimate.versions.map((entry) => (
          <Link key={entry.id} href={`/app/projects/${projectId}/estimate?version=${entry.id}`} className="border-border inline-flex min-h-12 items-center rounded-md border px-3">
            v{entry.number} {entry.status} · <span className="numeric ml-1">{entry.total}</span>
          </Link>
        ))}
      </div>
      {!version ? <p className="text-muted text-sm">No estimate yet. A draft appears after scope is generated. Suggested lines stay unapproved until you approve them.</p> : null}
      {version ? (
        <div className="grid gap-6">
          <p className="text-sm">
            Version {version.number} · {version.status}
          </p>
          {version.sections.map((section) => (
            <section key={section.id} className="grid gap-3">
              <h2 className="text-xl font-semibold">{section.name}</h2>
              {version.lines.filter((line) => line.sectionId === section.id).map((line) => (
                <LineEditor
                  key={line.id}
                  line={line}
                  items={items}
                  draft={draft}
                  showCost={estimate.canViewFinancials}
                  pending={pending}
                  onSave={(input) => run(() => webApi.estimates.updateLine.mutate(input))}
                />
              ))}
            </section>
          ))}
          <p className="numeric text-lg">
            Subtotal {version.subtotal} · Tax {version.tax} · Total {version.total}
          </p>
          {draft ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => webApi.estimates.addSection.mutate({ versionId: version.id, name: sectionName }));
              }}
            >
              <input className={field} placeholder="New section" value={sectionName} onChange={(event) => setSectionName(event.target.value)} required />
              <button className={button} disabled={pending} type="submit">Add section</button>
            </form>
          ) : null}
          {draft && version.sections[0] ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run(() =>
                  webApi.estimates.addLine.mutate({
                    versionId: version.id,
                    sectionId: String(form.get("sectionId")),
                    description: String(form.get("description")),
                    quantity: String(form.get("quantity")),
                    unit: String(form.get("unit")),
                    priceBookItemId: String(form.get("priceBookItemId") || "") || null,
                  }),
                );
              }}
            >
              <h2 className="text-xl font-semibold">Add a line</h2>
              <select name="sectionId" className={field}>
                {version.sections.map((section) => (
                  <option key={section.id} value={section.id}>{section.name}</option>
                ))}
              </select>
              <input name="description" className={field} placeholder="Description" required />
              <input name="quantity" className={`${field} numeric`} placeholder="Quantity" required />
              <input name="unit" className={field} placeholder="Unit" defaultValue="ea" required />
              <select name="priceBookItemId" className={field} defaultValue="">
                <option value="">No price yet</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <button className={button} disabled={pending} type="submit">Add line</button>
            </form>
          ) : null}
          <ul className="grid gap-2 text-sm">
            {version.adjustments.map((adjustment) => (
              <li key={adjustment.id} className="flex items-center justify-between gap-3">
                <span className="numeric">
                  {adjustment.label} · {adjustment.kind} · {adjustment.value}
                </span>
                {draft ? (
                  <button type="button" className="text-primary min-h-12" disabled={pending} onClick={() => void run(() => webApi.estimates.removeAdjustment.mutate({ id: adjustment.id }))}>
                    Remove
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {draft ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run(() =>
                  webApi.estimates.addAdjustment.mutate({
                    versionId: version.id,
                    label: adjustmentLabel,
                    kind: "fixed",
                    value: adjustmentValue,
                  }),
                );
              }}
            >
              <input className={field} placeholder="Adjustment label" value={adjustmentLabel} onChange={(event) => setAdjustmentLabel(event.target.value)} required />
              <input className={`${field} numeric`} placeholder="Fixed amount, such as -10" value={adjustmentValue} onChange={(event) => setAdjustmentValue(event.target.value)} required />
              <button className={button} disabled={pending} type="submit">Add adjustment</button>
            </form>
          ) : null}
        </div>
      ) : null}
      {message ? <p className="text-sm">{message}</p> : null}
    </div>
  );
}

function LineEditor({
  line,
  items,
  draft,
  showCost,
  pending,
  onSave,
}: {
  line: NonNullable<EstimateView["version"]>["lines"][number];
  items: CatalogItem[];
  draft: boolean;
  showCost: boolean;
  pending: boolean;
  onSave: (input: {
    id: string;
    description: string;
    quantity: string;
    unit: string;
    selected: boolean;
    optional: boolean;
    priceBookItemId: string | null;
    discountKind: "percent" | "fixed" | null;
    discountValue: string | null;
  }) => Promise<unknown>;
}) {
  const [quantity, setQuantity] = useState(line.quantity);
  const [description, setDescription] = useState(line.description);
  const [selected, setSelected] = useState(line.selected);
  const [optional, setOptional] = useState(line.optional);
  const [priceBookItemId, setPriceBookItemId] = useState(line.priceBookItemId ?? "");

  return (
    <form
      className="border-border grid gap-3 rounded-md border px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          id: line.id,
          description,
          quantity,
          unit: line.unit,
          selected,
          optional,
          priceBookItemId: priceBookItemId || null,
          discountKind: null,
          discountValue: null,
        });
      }}
    >
      <input className={field} aria-label="Description" value={description} onChange={(event) => setDescription(event.target.value)} disabled={!draft} />
      <div className="flex flex-wrap gap-3">
        <input className={`${field} numeric w-32`} aria-label="Quantity" value={quantity} onChange={(event) => setQuantity(event.target.value)} disabled={!draft} />
        <span className="text-muted inline-flex min-h-12 items-center text-sm">{line.unit}</span>
      </div>
      <select className={field} value={priceBookItemId} onChange={(event) => setPriceBookItemId(event.target.value)} disabled={!draft}>
        <option value="">No price yet</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
            {item.unitPrice ? ` · ${item.unitPrice}` : ""}
            {showCost && item.unitCost ? ` · cost ${item.unitCost}` : ""}
          </option>
        ))}
      </select>
      <label className="flex min-h-12 items-center gap-2 text-sm">
        <input type="checkbox" checked={optional} onChange={(event) => setOptional(event.target.checked)} disabled={!draft} />
        Optional
      </label>
      <label className="flex min-h-12 items-center gap-2 text-sm">
        <input type="checkbox" checked={selected} onChange={(event) => setSelected(event.target.checked)} disabled={!draft} />
        Selected
      </label>
      <p className="numeric text-sm">
        {line.customerAmount === null ? "Needs a price" : `${line.customerAmount} · tax ${line.taxAmount ?? "0"}`}
        {line.unapproved ? " · unapproved" : ""}
        {line.requiresReview ? " · requires review" : ""}
      </p>
      {showCost ? (
        <p className="numeric text-muted text-sm">
          Cost {line.unitCost ?? "—"} · markup {line.markupRate ?? "—"} · margin {line.marginRate ?? "—"}
        </p>
      ) : null}
      {draft ? (
        <button className={button} disabled={pending} type="submit">
          Update line
        </button>
      ) : null}
    </form>
  );
}
