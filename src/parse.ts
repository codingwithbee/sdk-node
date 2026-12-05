/** Internal helpers for tolerant parsing of backend payloads. */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Return the first non-empty string among `keys`. */
export function pickString(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (record === undefined) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

/** Return the first finite number among `keys` (numeric strings accepted). */
export function pickNumber(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): number | undefined {
  if (record === undefined) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

/** Return the first boolean among `keys`. */
export function pickBoolean(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): boolean | undefined {
  if (record === undefined) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

/** Return a string array (non-string entries are ignored). */
export function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === "string");
}

/** Return the last record carrying one of `keys`, preferring a matching type. */
export function findRecord(
  records: readonly Record<string, unknown>[],
  type: string,
  key?: string,
): Record<string, unknown> | undefined {
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record === undefined) continue;
    if (record.type === type) return record;
    if (key !== undefined && key in record) return record;
  }
  return undefined;
}

/** Normalize an arbitrary frontend value to a public slug. */
export function normalizeFrontend(
  value: string | undefined,
  fallback: "bee" | "bee-cli" | "bee-api",
): "bee" | "bee-cli" | "bee-api" {
  const normalized = value?.trim().toLowerCase();
  switch (normalized) {
    case "bee":
    case "gui":
      return "bee";
    case "bee-cli":
    case "cli":
      return "bee-cli";
    case "bee-api":
    case "api":
      return "bee-api";
    default:
      return fallback;
  }
}
