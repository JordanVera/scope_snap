# ADR 0008 — AI Gateway, ZDR default, allowlist, and company keys

**Status:** Accepted. The catalog and the mock adapter are in `packages/ai`. A live gateway call was not run.

## Decision

Scope generation goes through the Vercel AI Gateway. The company picks a preset, not a free-text model id. The preset is stored as `ACCURACY`, `BALANCED`, or `FAST`.

Accuracy uses `microsoft/mai-transcribe-2` for speech, `anthropic/claude-opus-5.5` to write the scope, and `openai/gpt-5.4` as a text-only verifier. Balanced uses `anthropic/claude-sonnet-5.5` with no verifier. Fast uses `anthropic/claude-haiku-5.5` with no verifier. When the company has no key of its own, the fallback is `google/gemini-3.7-flash`.

The default transcription model retains zero data (`zdr: all`) and returns word timestamps. It does not accept the extracted `audio/mp4`, so the worker transcodes 16 kHz mono WAV and stores that derivative. `openai/gpt-transcribe` and `elevenlabs/scribe-v2` do not retain zero data. They stay off unless the company sets `allowNonZdr`.

Model ids live in `packages/ai`. Prompts and domain types do not name a vendor.

Company keys, when present, are encrypted with AES-256-GCM under `AI_SECRETS_KEY`. The API returns the last four characters only. Slots are OpenAI, Anthropic, Google, and Azure. A company key does not add the platform fallback model list. If `AI_GATEWAY_API_KEY` is empty, the run is the labeled mock even when a company key is stored. The mock says “Sample — AI is not configured” and contains no prices.

Phase 6 may later pass an embedding candidate into the matcher. The catalog id is `amazon/titan-embed-text-v2`. That call is not wired. An embedding match cannot beat an exact name, synonym, or prior company match, and it stays unverified.

## Why

A gateway keeps provider credentials and model routing on the server. An allowlist stops a settings field from becoming an arbitrary model string. Zero-data retention is the default because walkthrough audio is customer-site evidence. Bring-your-own keys let a company pay its own provider without putting that secret in the phone or the browser bundle.

## Consequences

`AI_GATEWAY_API_KEY` and `AI_SECRETS_KEY` are server and worker environment only. Empty values stay unconfigured. Changing the preset does not rerun a stage that already succeeded. “Run again from observations” starts a new generation at observe and does not transcribe. The model does not see the price book and does not compute money.
