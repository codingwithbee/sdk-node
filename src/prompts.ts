import { isRecord, pickBoolean, pickString } from "./parse.js";
import type { Prompt, PromptSummary } from "./types.js";

function normalizePromptSummary(value: unknown): PromptSummary {
  const record = isRecord(value) ? value : {};
  return {
    key: pickString(record, ["key"]) ?? "",
    label: pickString(record, ["label"]) ?? "",
    is_protected:
      pickBoolean(record, ["is_protected", "isProtected"]) ?? false,
    builtin: pickBoolean(record, ["builtin"]) ?? false,
    updated_at: pickString(record, ["updated_at", "updatedAt"]) ?? "",
  };
}

export { normalizePromptSummary };

export function normalizePrompt(value: unknown): Prompt {
  const record = isRecord(value) ? value : {};
  const summary = normalizePromptSummary(value);
  return {
    key: summary.key,
    label: summary.label,
    prompt: pickString(record, ["prompt"]) ?? "",
    is_protected: summary.is_protected,
    builtin: summary.builtin,
    updated_at: summary.updated_at,
  };
}
