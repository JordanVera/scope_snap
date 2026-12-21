import {
  aiPresets,
  encryptSecret,
  last4,
  resolveModels,
  scopeCatalog,
  transcriptionCatalog,
  type AiPresetName,
} from "@scopesnap/ai";
import { roleHasPermission } from "@scopesnap/auth";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { aiSettingsViewSchema, type AiSettingsView } from "@scopesnap/validators";
import type { Actor } from "./records";
import { badRequest, writeAudit } from "./records";

type KeyAction = { action: "set"; value: string } | { action: "clear" };

const presetToEnum = {
  accuracy: "ACCURACY",
  balanced: "BALANCED",
  fast: "FAST",
} as const;

const enumToPreset = {
  ACCURACY: "accuracy",
  BALANCED: "balanced",
  FAST: "fast",
} as const;

export async function getAiSettings(actor: Actor): Promise<AiSettingsView> {
  const row = await getDb().organizationAiSettings.findFirst({
    where: { organizationId: actor.organizationId },
  });
  const preset = row ? enumToPreset[row.preset] : "accuracy";
  return aiSettingsViewSchema.parse({
    preset,
    transcriptionModelId: row?.transcriptionModelId ?? null,
    scopeModelId: row?.scopeModelId ?? null,
    allowNonZdr: row?.allowNonZdr ?? false,
    extraPhrases: row?.extraPhrases ?? "",
    gatewayConfigured: Boolean(process.env.AI_GATEWAY_API_KEY),
    secretsConfigured: Boolean(process.env.AI_SECRETS_KEY),
    canManage: roleHasPermission(actor.role, "organization:manage"),
    keys: {
      openai: row?.openaiLast4 ?? null,
      anthropic: row?.anthropicLast4 ?? null,
      google: row?.googleLast4 ?? null,
      azure: row?.azureLast4 ?? null,
    },
    transcriptionChoices: Object.values(transcriptionCatalog).map((model) => ({
      id: model.id,
      zdr: model.zdr,
    })),
    scopeChoices: Object.values(scopeCatalog)
      .filter((model) => model.role !== "verifier")
      .map((model) => model.id),
  });
}

export async function updateAiSettings(
  actor: Actor,
  input: {
    preset: AiPresetName;
    transcriptionModelId: string | null;
    scopeModelId: string | null;
    allowNonZdr: boolean;
    extraPhrases: string;
    openai?: KeyAction;
    anthropic?: KeyAction;
    google?: KeyAction;
    azure?: KeyAction;
  },
): Promise<AiSettingsView> {
  if (!aiPresets.includes(input.preset)) {
    badRequest("Choose Accuracy, Balanced, or Fast.");
  }
  try {
    resolveModels({
      preset: input.preset,
      transcriptionModelId: input.transcriptionModelId,
      scopeModelId: input.scopeModelId,
      allowNonZdr: input.allowNonZdr,
    });
  } catch (error) {
    badRequest(error instanceof Error ? error.message : "That model is not available.");
  }

  const db = getDb();
  const existing = await db.organizationAiSettings.findFirst({
    where: { organizationId: actor.organizationId },
  });
  const keyPatch = keyUpdates(input, existing);
  const data = {
    preset: presetToEnum[input.preset],
    transcriptionModelId: input.transcriptionModelId,
    scopeModelId: input.scopeModelId,
    allowNonZdr: input.allowNonZdr,
    extraPhrases: input.extraPhrases,
    ...keyPatch,
  };
  if (existing) {
    await db.organizationAiSettings.update({ where: { id: existing.id }, data });
  } else {
    await db.organizationAiSettings.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        ...data,
      },
    });
  }
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "ai_settings.update",
    resourceType: "organization",
    resourceId: actor.organizationId,
  });
  return getAiSettings(actor);
}

function keyUpdates(
  input: {
    openai?: KeyAction;
    anthropic?: KeyAction;
    google?: KeyAction;
    azure?: KeyAction;
  },
  existing: {
    openaiCiphertext: string | null;
    openaiNonce: string | null;
    openaiLast4: string | null;
    anthropicCiphertext: string | null;
    anthropicNonce: string | null;
    anthropicLast4: string | null;
    googleCiphertext: string | null;
    googleNonce: string | null;
    googleLast4: string | null;
    azureCiphertext: string | null;
    azureNonce: string | null;
    azureLast4: string | null;
  } | null,
) {
  const slots = ["openai", "anthropic", "google", "azure"] as const;
  const patch: Record<string, string | null> = {};
  for (const slot of slots) {
    const action = input[slot];
    if (!action) {
      continue;
    }
    const cipher = `${slot}Ciphertext`;
    const nonce = `${slot}Nonce`;
    const tail = `${slot}Last4`;
    if (action.action === "clear") {
      patch[cipher] = null;
      patch[nonce] = null;
      patch[tail] = null;
      continue;
    }
    const secretKey = process.env.AI_SECRETS_KEY;
    if (!secretKey) {
      badRequest("Key storage is not configured. Set AI_SECRETS_KEY on the server before saving a provider key.");
    }
    const sealed = encryptSecret(action.value, secretKey);
    patch[cipher] = sealed.ciphertext;
    patch[nonce] = sealed.nonce;
    patch[tail] = last4(action.value);
  }
  void existing;
  return patch;
}
