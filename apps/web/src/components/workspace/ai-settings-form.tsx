"use client";

import type { AiSettingsView } from "@scopesnap/validators";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

export function AiSettingsForm({ settings }: { settings: AiSettingsView }) {
  const router = useRouter();
  const [preset, setPreset] = useState(settings.preset);
  const [transcriptionModelId, setTranscriptionModelId] = useState(settings.transcriptionModelId ?? "");
  const [scopeModelId, setScopeModelId] = useState(settings.scopeModelId ?? "");
  const [allowNonZdr, setAllowNonZdr] = useState(settings.allowNonZdr);
  const [extraPhrases, setExtraPhrases] = useState(settings.extraPhrases);
  const [openai, setOpenai] = useState("");
  const [anthropic, setAnthropic] = useState("");
  const [google, setGoogle] = useState("");
  const [azure, setAzure] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!settings.canManage) {
    return (
      <section className="border-border mt-10 border-t pt-6">
        <h2 className="text-2xl font-semibold">AI</h2>
        <p className="text-muted mt-3 text-sm">
          Preset {settings.preset}. An owner or administrator chooses the model.
        </p>
      </section>
    );
  }

  async function save() {
    setPending(true);
    setMessage(null);
    try {
      await webApi.aiSettings.update.mutate({
        preset,
        transcriptionModelId: transcriptionModelId || null,
        scopeModelId: scopeModelId || null,
        allowNonZdr,
        extraPhrases,
        ...(openai ? { openai: { action: "set" as const, value: openai } } : {}),
        ...(anthropic ? { anthropic: { action: "set" as const, value: anthropic } } : {}),
        ...(google ? { google: { action: "set" as const, value: google } } : {}),
        ...(azure ? { azure: { action: "set" as const, value: azure } } : {}),
      });
      setOpenai("");
      setAnthropic("");
      setGoogle("");
      setAzure("");
      setMessage("Saved.");
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="border-border mt-10 border-t pt-6">
      <h2 className="text-2xl font-semibold">AI</h2>
      <p className="text-muted mt-3 text-sm leading-relaxed">
        Accuracy is the default. Company keys are encrypted and used for that provider only, with no fallback model.
        They still need the platform gateway key. Without it, scope runs stay on the labeled sample.
        {!settings.gatewayConfigured ? " The gateway key is not set." : ""}
        {!settings.secretsConfigured ? " AI_SECRETS_KEY is not set, so a new key cannot be saved." : ""}
      </p>
      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="grid gap-2 text-sm">
          <span className="text-muted">Preset</span>
          <select
            value={preset}
            onChange={(event) => setPreset(event.target.value as AiSettingsView["preset"])}
            className="border-border bg-surface min-h-12 rounded-md border px-3"
          >
            <option value="accuracy">Accuracy</option>
            <option value="balanced">Balanced</option>
            <option value="fast">Fast</option>
          </select>
        </label>
        <label className="grid gap-2 text-sm">
          <span className="text-muted">Transcription model</span>
          <select
            value={transcriptionModelId}
            onChange={(event) => setTranscriptionModelId(event.target.value)}
            className="border-border bg-surface min-h-12 rounded-md border px-3"
          >
            <option value="">Preset default</option>
            {settings.transcriptionChoices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.id}
                {choice.zdr === "none" ? " (no zero data retention)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm">
          <span className="text-muted">Scope model</span>
          <select
            value={scopeModelId}
            onChange={(event) => setScopeModelId(event.target.value)}
            className="border-border bg-surface min-h-12 rounded-md border px-3"
          >
            <option value="">Preset default</option>
            {settings.scopeChoices.map((choice) => (
              <option key={choice} value={choice}>
                {choice}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={allowNonZdr}
            onChange={(event) => setAllowNonZdr(event.target.checked)}
          />
          Allow a transcription model that does not offer zero data retention
        </label>
        <label className="grid gap-2 text-sm">
          <span className="text-muted">Extra recognition phrases</span>
          <textarea
            value={extraPhrases}
            onChange={(event) => setExtraPhrases(event.target.value)}
            className="border-border bg-surface min-h-24 rounded-md border px-3 py-2"
          />
        </label>
        <KeyField label="OpenAI key" configured={settings.keys.openai} value={openai} onChange={setOpenai} />
        <KeyField label="Anthropic key" configured={settings.keys.anthropic} value={anthropic} onChange={setAnthropic} />
        <KeyField label="Google key" configured={settings.keys.google} value={google} onChange={setGoogle} />
        <KeyField label="Azure key" configured={settings.keys.azure} value={azure} onChange={setAzure} />
        <button type="submit" disabled={pending} className="bg-primary text-primary-foreground min-h-12 rounded-md px-4 disabled:opacity-50">
          Save AI settings
        </button>
        {message ? <p className="text-sm">{message}</p> : null}
      </form>
    </section>
  );
}

function KeyField({
  label,
  configured,
  value,
  onChange,
}: {
  label: string;
  configured: string | null;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-2 text-sm">
      <span className="text-muted">
        {label}
        {configured ? ` · ending ${configured}` : " · not set"}
      </span>
      <input
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="border-border bg-surface min-h-12 rounded-md border px-3"
        placeholder="Leave blank to keep the saved key"
      />
    </label>
  );
}
