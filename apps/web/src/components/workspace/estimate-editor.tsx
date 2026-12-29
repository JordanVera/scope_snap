"use client";

import type { EstimateView } from "@scopesnap/validators";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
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
        {draft && version ? (
          <>
            <button className={button} disabled={pending || version.finishTier === "standard"} type="button" onClick={() => void run(() => webApi.estimates.setFinishTier.mutate({ versionId: version.id, finishTier: "standard" }))}>
              Standard rates
            </button>
            <button className={button} disabled={pending || version.finishTier === "high_end"} type="button" onClick={() => void run(() => webApi.estimates.setFinishTier.mutate({ versionId: version.id, finishTier: "high_end" }))}>
              High-end rates
            </button>
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        {estimate.versions.map((entry) => (
          <Link key={entry.id} href={`/app/projects/${projectId}/estimate?version=${entry.id}`} className="border-border inline-flex min-h-12 items-center rounded-md border px-3">
            v{entry.number} {entry.status} · <span className="numeric ml-1">{entry.total}</span>
          </Link>
        ))}
      </div>
      {!version ? <p className="text-muted text-sm">No estimate yet. A draft appears after the video is processed.</p> : null}
      {version ? (
        <div className="grid gap-6">
          <section className="border-border grid gap-2 rounded-md border px-4 py-4">
            <p className="text-sm">Quote #{version.number}</p>
            <h2 className="text-2xl font-semibold">{estimate.customerName || "Customer"}</h2>
            {estimate.propertyAddress ? <p>{estimate.propertyAddress}</p> : null}
            <p className="text-muted text-sm">{new Date(version.createdAt).toLocaleDateString("en-US")}</p>
            <p className="numeric text-xl">Total {version.total}</p>
            {estimate.companyName ? (
              <p className="text-muted text-sm">
                {[estimate.companyName, estimate.companyPhone, estimate.companyEmail, estimate.companyWebsite].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            {estimate.needsLocation ? (
              <p className="text-sm">Add a job address or company service area to price unmatched lines.</p>
            ) : version.rateLocality ? (
              <p className="text-muted text-sm">Regional rates for {version.rateLocality} · {version.finishTier === "high_end" ? "High end" : "Standard"}</p>
            ) : null}
          </section>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-border border-b">
                  <th className="py-2 pr-3">Product/Service</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3">Qty.</th>
                  <th className="py-2 pr-3">Unit Price</th>
                  <th className="py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {version.sections.map((section) => (
                  <Fragment key={section.id}>
                    <tr>
                      <td className="pt-4 pb-2 font-semibold" colSpan={5}>— {section.name.toUpperCase()} —</td>
                    </tr>
                    {section.dimensionNote ? (
                      <tr>
                        <td className="text-muted pb-2 text-sm" colSpan={5}>
                          {section.dimensionNote}
                          {section.dimensionsEstimated ? " · Needs review" : ""}
                        </td>
                      </tr>
                    ) : null}
                    {version.lines.filter((line) => line.sectionId === section.id).map((line) => (
                      <tr key={line.id} className="border-border border-b align-top">
                        <td className="py-2 pr-3">{line.productName}</td>
                        <td className="py-2 pr-3">{line.description}</td>
                        <td className="numeric py-2 pr-3">{line.quantity ?? "—"}</td>
                        <td className="numeric py-2 pr-3">{line.unitPrice ?? "—"}</td>
                        <td className="numeric py-2">{line.customerAmount ?? "Needs a price"}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {version.sections.map((section) => (
            <section key={section.id} className="grid gap-3">
              <h2 className="text-xl font-semibold">{section.name}</h2>
              {section.dimensionNote ? (
                <p className="text-muted text-sm">
                  {section.dimensionNote}
                  {section.dimensionsEstimated ? " · Needs review" : ""}
                </p>
              ) : null}
              {draft && section.areaId ? (
                <RoomSizeForm
                  section={section}
                  versionId={version.id}
                  pending={pending}
                  onSave={(input) => run(() => webApi.estimates.updateRoomDimensions.mutate(input))}
                />
              ) : null}
              {version.lines.filter((line) => line.sectionId === section.id).map((line) => (
                <LineEditor
                  key={`${line.id}:${line.productName}:${line.description}:${line.quantity}:${line.unit}:${line.unitPrice ?? ""}:${line.optional}:${line.selected}`}
                  line={line}
                  items={items}
                  draft={draft}
                  showCost={estimate.canViewFinancials}
                  pending={pending}
                  onSave={(input) => run(() => webApi.estimates.updateLine.mutate(input))}
                  onRemove={() => run(() => webApi.estimates.removeLine.mutate({ id: line.id }))}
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

function RoomSizeForm({
  section,
  versionId,
  pending,
  onSave,
}: {
  section: NonNullable<EstimateView["version"]>["sections"][number];
  versionId: string;
  pending: boolean;
  onSave: (input: {
    versionId: string;
    sectionId: string;
    length: string;
    width: string;
    height: string;
    unit: string;
  }) => Promise<unknown>;
}) {
  const [length, setLength] = useState(section.length ?? "");
  const [width, setWidth] = useState(section.width ?? "");
  const [height, setHeight] = useState(section.height ?? "");
  const [unit, setUnit] = useState(section.unit ?? "ft");
  return (
    <form
      className="grid gap-3 md:grid-cols-5"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({ versionId, sectionId: section.id, length, width, height, unit });
      }}
    >
      <input className={`${field} numeric`} placeholder="Length" value={length} onChange={(event) => setLength(event.target.value)} required />
      <input className={`${field} numeric`} placeholder="Width" value={width} onChange={(event) => setWidth(event.target.value)} required />
      <input className={`${field} numeric`} placeholder="Height" value={height} onChange={(event) => setHeight(event.target.value)} required />
      <input className={field} placeholder="Unit" value={unit} onChange={(event) => setUnit(event.target.value)} required />
      <button className={button} disabled={pending} type="submit">
        Save room size
      </button>
    </form>
  );
}

function LineEditor({
  line,
  items,
  draft,
  showCost,
  pending,
  onSave,
  onRemove,
}: {
  line: NonNullable<EstimateView["version"]>["lines"][number];
  items: CatalogItem[];
  draft: boolean;
  showCost: boolean;
  pending: boolean;
  onSave: (input: {
    id: string;
    productName: string;
    description: string;
    quantity: string;
    unit: string;
    selected: boolean;
    optional: boolean;
    priceBookItemId: string | null;
    unitPrice: string | null;
    discountKind: "percent" | "fixed" | null;
    discountValue: string | null;
  }) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}) {
  const [quantity, setQuantity] = useState(line.quantity ?? "");
  const [productName, setProductName] = useState(line.productName);
  const [description, setDescription] = useState(line.description);
  const [unit, setUnit] = useState(line.unit);
  const [unitPrice, setUnitPrice] = useState(line.unitPrice ?? "");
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
          productName,
          description,
          quantity,
          unit,
          selected,
          optional,
          priceBookItemId: priceBookItemId || null,
          unitPrice: unitPrice.trim() || null,
          discountKind: null,
          discountValue: null,
        });
      }}
    >
      <input className={field} aria-label="Product/Service" value={productName} onChange={(event) => setProductName(event.target.value)} disabled={!draft} />
      <input className={field} aria-label="Description" value={description} onChange={(event) => setDescription(event.target.value)} disabled={!draft} />
      <div className="flex flex-wrap gap-3">
        <input className={`${field} numeric w-32`} aria-label="Quantity" value={quantity} onChange={(event) => setQuantity(event.target.value)} disabled={!draft} required={draft} placeholder={line.quantity === null ? "Quantity missing" : undefined} />
        <input className={`${field} w-24`} aria-label="Unit" value={unit} onChange={(event) => setUnit(event.target.value)} disabled={!draft} />
        <input className={`${field} numeric w-32`} aria-label="Unit price" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} disabled={!draft} />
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
        {line.quantity === null
          ? "Quantity missing"
          : line.customerAmount === null
            ? "Needs a price"
            : `${line.customerAmount} · tax ${line.taxAmount ?? "0"}`}
        {line.requiresReview ? " · requires review" : ""}
      </p>
      {showCost ? (
        <p className="numeric text-muted text-sm">
          Cost {line.unitCost ?? "—"} · markup {line.markupRate ?? "—"} · margin {line.marginRate ?? "—"}
        </p>
      ) : null}
      {draft ? (
        <div className="flex flex-wrap gap-3">
          <button className={button} disabled={pending} type="submit">
            Update line
          </button>
          <button className="border-border min-h-12 rounded-md border px-4" disabled={pending} type="button" onClick={() => void onRemove()}>
            Remove line
          </button>
        </div>
      ) : null}
    </form>
  );
}
