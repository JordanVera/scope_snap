const forbiddenKeys = new Set([
  "email",
  "emails",
  "address",
  "addresses",
  "token",
  "tokens",
  "authorization",
  "transcript",
  "transcripts",
  "transcriptText",
  "originalText",
  "text",
  "note",
  "notes",
  "body",
  "bytes",
  "mediaBytes",
  "url",
  "signedUrl",
  "playbackUrl",
  "objectKey",
  "price",
  "prices",
  "unitCost",
  "unitPrice",
  "customerAmount",
  "extendedCost",
  "markup",
  "markupRate",
  "margin",
  "marginRate",
  "subtotal",
  "total",
  "tax",
  "requestBody",
  "password",
  "secret",
  "announcement",
]);

export type PipelineLogValue = string | number | boolean | null | readonly (string | number | boolean | null)[];

export type PipelineLogFields = Record<string, PipelineLogValue | undefined>;

function forbiddenKey(key: string): boolean {
  if (forbiddenKeys.has(key)) {
    return true;
  }
  const lower = key.toLowerCase();
  return (
    lower.includes("email") ||
    lower.includes("address") ||
    lower.includes("token") ||
    lower.includes("transcript") ||
    lower.includes("authorization") ||
    lower.includes("secret") ||
    lower.endsWith("url")
  );
}

function safeValue(value: PipelineLogValue): PipelineLogValue | undefined {
  if (typeof value === "string" && value.length > 240) {
    return `${value.slice(0, 240)}…`;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 40);
  }
  return value;
}

/** Drops forbidden keys so a pipeline log cannot carry transcripts, secrets, or prices. */
export function sanitizePipelineLog(fields: PipelineLogFields): Record<string, PipelineLogValue> {
  const clean: Record<string, PipelineLogValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || forbiddenKey(key)) {
      continue;
    }
    const next = safeValue(value);
    if (next !== undefined) {
      clean[key] = next;
    }
  }
  return clean;
}

export function pipelineLogPayload(
  event: string,
  fields: PipelineLogFields,
): Record<string, PipelineLogValue> {
  return { event, ...sanitizePipelineLog(fields) };
}

/** One JSON object per event. Worker and API consoles can follow a walkthrough from this. */
export function logPipeline(
  event: string,
  fields: PipelineLogFields,
  level: "info" | "warn" = "info",
): void {
  const line = JSON.stringify(pipelineLogPayload(event, fields));
  if (level === "warn") {
    console.warn(line);
    return;
  }
  console.info(line);
}

export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}
