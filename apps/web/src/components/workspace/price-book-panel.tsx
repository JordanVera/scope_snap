"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

type Item = {
  id: string;
  category: string;
  name: string;
  unit: string;
  unitPrice: string | null;
  method: string | null;
  taxClass: string | null;
  optional: boolean;
  unitCost?: string | null;
  markupRate?: string | null;
  marginRate?: string | null;
};

type Book = {
  canManage: boolean;
  viewFinancials: boolean;
  items: Item[];
  taxRules: { taxClass: string; rate: string }[];
};

const methods = [
  "fixed",
  "unit",
  "labor_only",
  "material_only",
  "combined",
  "allowance",
  "cost_plus",
  "markup",
  "target_margin",
] as const;

const field = "border-border bg-surface text-foreground min-h-12 rounded-md border px-3";
const button = "bg-primary text-primary-foreground min-h-12 rounded-md px-4 disabled:opacity-50";

export function PriceBookPanel({ book }: { book: Book }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [category, setCategory] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("ea");
  const [unitCost, setUnitCost] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [method, setMethod] = useState<(typeof methods)[number]>("unit");
  const [rate, setRate] = useState("");
  const [taxClass, setTaxClass] = useState("exempt");
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [ruleClass, setRuleClass] = useState("standard");
  const [ruleRate, setRuleRate] = useState("0");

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
    <div className="mt-8 grid gap-12">
      <p className="text-muted max-w-xl text-sm leading-relaxed">
        Prices belong to this company. A row you type or import is not a market rate. Editing an item
        keeps the previous version. Saved estimates keep the version they copied.
      </p>
      <ul className="grid gap-3">
        {book.items.length === 0 ? <li className="text-muted text-sm">No items yet.</li> : null}
        {book.items.map((item) => (
          <li key={item.id} className="border-border grid gap-1 rounded-md border px-4 py-3 text-sm">
            <span>
              {item.category} · {item.name}
            </span>
            <span className="numeric">
              {item.unitPrice ?? "No price"} / {item.unit} · {item.method} · {item.taxClass}
            </span>
            {book.viewFinancials ? (
              <span className="numeric text-muted">
                Cost {item.unitCost ?? "—"} · markup {item.markupRate ?? "—"} · margin {item.marginRate ?? "—"}
              </span>
            ) : null}
            {book.canManage ? (
              <button
                type="button"
                className="text-primary min-h-12 text-left text-sm"
                disabled={pending}
                onClick={() => void run(() => webApi.priceBook.archiveItem.mutate({ id: item.id }))}
              >
                Archive
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {book.canManage ? (
        <>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const usesMargin = method === "target_margin";
              void run(async () => {
                await webApi.priceBook.saveItem.mutate({
                  category,
                  name,
                  unit,
                  unitCost,
                  unitPrice,
                  method,
                  markupRate: usesMargin || rate.length === 0 ? null : rate,
                  marginRate: usesMargin && rate.length > 0 ? rate : null,
                  taxClass,
                  minimumCharge: null,
                  optional: false,
                });
                setMessage("Item saved.");
              });
            }}
          >
            <h2 className="text-xl font-semibold">Item</h2>
            <input className={field} aria-label="Category" placeholder="Category" value={category} onChange={(event) => setCategory(event.target.value)} required />
            <input className={field} aria-label="Name" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} required />
            <input className={field} aria-label="Unit" placeholder="Unit" value={unit} onChange={(event) => setUnit(event.target.value)} required />
            <input className={`${field} numeric`} aria-label="Unit cost" placeholder="Unit cost" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} required />
            <input className={`${field} numeric`} aria-label="Unit price" placeholder="Unit price" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} required />
            <select
              className={field}
              aria-label="Pricing method"
              value={method}
              onChange={(event) => setMethod(event.target.value as (typeof methods)[number])}
            >
              {methods.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
            <input className={`${field} numeric`} placeholder="Markup or margin rate" value={rate} onChange={(event) => setRate(event.target.value)} />
            <input className={field} placeholder="Tax class" value={taxClass} onChange={(event) => setTaxClass(event.target.value)} required />
            <button className={button} disabled={pending} type="submit">Save item</button>
          </form>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await webApi.priceBook.saveTaxRule.mutate({ taxClass: ruleClass, rate: ruleRate });
                setMessage("Tax class saved.");
              });
            }}
          >
            <h2 className="text-xl font-semibold">Tax class</h2>
            <p className="text-muted text-sm">standard and exempt are always recognized. Other names need a rate here before a CSV row can use them.</p>
            <ul className="text-sm">
              {book.taxRules.map((rule) => (
                <li key={rule.taxClass} className="numeric">
                  {rule.taxClass} · {rule.rate}
                </li>
              ))}
            </ul>
            <input className={field} value={ruleClass} onChange={(event) => setRuleClass(event.target.value)} required />
            <input className={`${field} numeric`} value={ruleRate} onChange={(event) => setRuleRate(event.target.value)} required />
            <button className={button} disabled={pending} type="submit">Save tax class</button>
          </form>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const result = await webApi.priceBook.csvPreview.mutate({ csv });
                setPreview(
                  result.errors.length
                    ? result.errors.map((error) => `Line ${error.line}: ${error.message}`).join("\n")
                    : `${result.rows.length} rows ready. ${result.labeledSample}`,
                );
              });
            }}
          >
            <h2 className="text-xl font-semibold">CSV</h2>
            <p className="text-muted text-sm">
              Columns: category, name, unit, unitCost, unitPrice, method, rate, taxClass, synonyms. Synonyms are
              separated with a pipe. This is your file, not a published price list.
            </p>
            <textarea
              className={`${field} min-h-40 py-3`}
              aria-label="Price book CSV"
              value={csv}
              onChange={(event) => setCsv(event.target.value)}
              placeholder={"category,name,unit,unitCost,unitPrice,method,rate,taxClass,synonyms"}
              required
            />
            {preview ? <pre className="text-sm whitespace-pre-wrap">{preview}</pre> : null}
            <div className="flex flex-wrap gap-3">
              <button className={button} disabled={pending} type="submit">Preview</button>
              <button
                className={button}
                disabled={pending}
                type="button"
                onClick={() =>
                  void run(async () => {
                    const counts = await webApi.priceBook.csvCommit.mutate({ csv });
                    setMessage(`Created ${counts.created}, versioned ${counts.versioned}, unchanged ${counts.unchanged}.`);
                  })
                }
              >
                Commit
              </button>
            </div>
          </form>
        </>
      ) : (
        <p className="text-muted text-sm">You can use these items on an estimate. Changing the book needs an owner or administrator.</p>
      )}
      {message ? <p className="text-sm">{message}</p> : null}
    </div>
  );
}
