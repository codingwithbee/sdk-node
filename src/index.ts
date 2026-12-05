/**
 * Official Node.js SDK for the Bee ecosystem.
 *
 * @packageDocumentation
 */

export { Client } from "./client.js";
export { BeeApiError, BeeCliError } from "./errors.js";
export type { BeeCliErrorOptions } from "./errors.js";
export { DEFAULT_API_URL } from "./transports/api.js";
export type {
  Backend,
  Chat,
  FrontendSlug,
  MessageOptions,
  MessageResult,
  StreamEvent,
  StreamEventData,
  UpdateInfo,
  UpdateProgress,
  UpdateResult,
  VersionInfo,
  Workspace,
} from "./types.js";
