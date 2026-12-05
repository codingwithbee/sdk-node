import { normalizeFrontend, pickBoolean, pickNumber, pickString } from "./parse.js";
import type {
  FrontendSlug,
  UpdateInfo,
  UpdateProgress,
  UpdateResult,
} from "./types.js";

/** Shape recognized as an update progress record. */
export function isUpdateProgressRecord(
  record: Record<string, unknown>,
): boolean {
  const type = typeof record.type === "string" ? record.type.toLowerCase() : "";
  if (type.includes("progress")) return true;
  return (
    record.updated === undefined &&
    (typeof record.phase === "string" || typeof record.stage === "string")
  );
}

/** Normalize a backend update-check payload. */
export function normalizeUpdateInfo(
  record: Record<string, unknown>,
  fallbackFrontend: FrontendSlug,
): UpdateInfo {
  const currentVersion =
    pickString(record, ["current_version", "currentVersion", "current"]) ?? "";
  const latestVersion =
    pickString(record, ["latest_version", "latestVersion", "latest"]) ?? "";
  const currentAgentVersion =
    pickString(record, [
      "current_agent_version",
      "currentAgentVersion",
      "agent_version",
      "agentVersion",
    ]) ?? "";
  const latestAgentVersion =
    pickString(record, [
      "latest_agent_version",
      "latestAgentVersion",
      "latest_agent",
      "latestAgent",
    ]) ?? "";
  const frontendDiffers =
    currentVersion !== "" &&
    latestVersion !== "" &&
    currentVersion !== latestVersion;
  const agentDiffers =
    currentAgentVersion !== "" &&
    latestAgentVersion !== "" &&
    currentAgentVersion !== latestAgentVersion;
  const available =
    frontendDiffers || agentDiffers || pickBoolean(record, ["available"]) === true;
  const downloadUrl = pickString(record, ["download_url", "downloadUrl"]);

  return {
    available,
    frontend: normalizeFrontend(
      pickString(record, ["frontend", "slug"]),
      fallbackFrontend,
    ),
    current_version: currentVersion,
    latest_version: latestVersion,
    current_agent_version: currentAgentVersion,
    latest_agent_version: latestAgentVersion,
    ...(downloadUrl === undefined ? {} : { download_url: downloadUrl }),
  };
}

/** Normalize one progress record; returns `undefined` for unknown phases. */
export function normalizeUpdateProgress(
  record: Record<string, unknown>,
): UpdateProgress | undefined {
  const rawPhase =
    pickString(record, ["phase", "stage", "step"])?.trim().toLowerCase() ?? "";
  let phase: UpdateProgress["phase"];
  switch (rawPhase) {
    case "downloading":
    case "download":
      phase = "downloading";
      break;
    case "installing":
    case "install":
    case "extracting":
    case "extract":
    case "restarting":
    case "restart":
      phase = "installing";
      break;
    default:
      return undefined;
  }
  const received =
    pickNumber(record, [
      "received",
      "bytes",
      "transferred",
      "downloaded",
      "progress",
    ]) ?? 0;
  const total = pickNumber(record, [
    "total",
    "total_bytes",
    "totalBytes",
    "content_length",
    "contentLength",
    "size",
  ]);
  return total === undefined ? { phase, received } : { phase, received, total };
}

/** Normalize a backend update result payload. */
export function normalizeUpdateResult(
  record: Record<string, unknown>,
): UpdateResult {
  const message = typeof record.message === "string" ? record.message : undefined;
  return {
    updated: pickBoolean(record, ["updated", "success"]) ?? false,
    restart_required:
      pickBoolean(record, ["restart_required", "restartRequired"]) ?? false,
    version: pickString(record, ["version", "latest_version", "latestVersion"]) ?? "",
    ...(message === undefined ? {} : { message }),
  };
}
