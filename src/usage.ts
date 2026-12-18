import { isRecord, pickNumber, pickString, stringArray } from "./parse.js";
import type {
  CompactionModel,
  ConversationImportResult,
  UsageDay,
  UsageModel,
  UsageSummary,
} from "./types.js";

function integer(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : 0;
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeUsageModel(value: unknown): UsageModel {
  const record = isRecord(value) ? value : {};
  return {
    tokens: integer(pickNumber(record, ["tokens"])),
    cost: number(pickNumber(record, ["cost"])),
    input_tokens: integer(pickNumber(record, ["input_tokens"])),
    output_tokens: integer(pickNumber(record, ["output_tokens"])),
    cached_input_tokens: integer(pickNumber(record, ["cached_input_tokens"])),
  };
}

export function normalizeUsageSummary(value: unknown): UsageSummary | undefined {
  if (!isRecord(value)) return undefined;
  const days: UsageDay[] = [];
  if (Array.isArray(value.days)) {
    for (const rawDay of value.days) {
      if (!isRecord(rawDay)) continue;
      const models: Record<string, UsageModel> = {};
      if (isRecord(rawDay.models)) {
        for (const [name, rawModel] of Object.entries(rawDay.models)) {
          models[name] = normalizeUsageModel(rawModel);
        }
      }
      days.push({
        date: pickString(rawDay, ["date"]) ?? "",
        tokens: integer(pickNumber(rawDay, ["tokens"])),
        cost: number(pickNumber(rawDay, ["cost"])),
        input_tokens: integer(pickNumber(rawDay, ["input_tokens"])),
        output_tokens: integer(pickNumber(rawDay, ["output_tokens"])),
        cached_input_tokens: integer(
          pickNumber(rawDay, ["cached_input_tokens"]),
        ),
        models,
      });
    }
  }
  if (pickNumber(value, ["tokens"]) === undefined) return undefined;
  return {
    tokens: integer(pickNumber(value, ["tokens"])),
    cost: number(pickNumber(value, ["cost"])),
    input_tokens: integer(pickNumber(value, ["input_tokens"])),
    output_tokens: integer(pickNumber(value, ["output_tokens"])),
    cached_input_tokens: integer(pickNumber(value, ["cached_input_tokens"])),
    models: stringArray(value.models) ?? [],
    days,
  };
}

export function normalizeImportResult(
  value: unknown,
  fallbackChatId: string,
): ConversationImportResult {
  const record = isRecord(value) ? value : {};
  return {
    chat_id: pickString(record, ["chat_id"]) ?? fallbackChatId,
    format: pickString(record, ["format"]) ?? "",
    imported: integer(pickNumber(record, ["imported"])),
    skipped: integer(pickNumber(record, ["skipped"])),
  };
}

export function normalizeCompactionModel(
  value: unknown,
  fallbackProvider = "",
  fallbackModel = "",
): CompactionModel {
  const record = isRecord(value) ? value : {};
  const settings = isRecord(record.settings) ? record.settings : record;
  return {
    provider:
      pickString(settings, ["compaction_provider", "provider"]) ??
      fallbackProvider,
    model:
      pickString(settings, ["compaction_model", "model"]) ?? fallbackModel,
  };
}
