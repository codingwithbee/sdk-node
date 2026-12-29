/**
 * Backend used by a {@link Client}.
 *
 * - `cli`: spawns the `bee-cli` executable and reads its JSON/NDJSON output.
 * - `api`: talks HTTP to a Bee API server under `/v1`.
 */
export type Backend = "cli" | "api";

/** Public frontend identifiers used by the Bee version/update endpoints. */
export type FrontendSlug = "bee" | "bee-cli" | "bee-api";

/** Result of `version()`. */
export interface VersionInfo {
  /** Public frontend slug: `bee` (GUI), `bee-cli` or `bee-api`. */
  frontend: FrontendSlug;
  /** Frontend version, without a leading `v`. */
  version: string;
  /** Version of the embedded Bee agent. */
  agent_version: string;
  /** Which SDK backend produced this value. */
  backend: Backend;
}

/** A registered Bee workspace. */
export interface Workspace {
  /** Stable workspace id. CLI mode falls back to the workspace name. */
  id: string;
  name: string;
  /** Registered directories. The first one is the workspace root. */
  directories: string[];
}

/** A conversation inside a workspace. */
export interface Chat {
  id: string;
  workspace_id: string;
  title: string;
}

/** Per-message overrides accepted by `sendMessage`/`streamMessage`. */
export interface MessageOptions {
  /** Provider override for this turn. */
  provider?: string;
  /** Model override for this turn. */
  model?: string;
  /** Approve dangerous tools without prompting (CLI `--yes`). */
  yes?: boolean;
  /** Image paths to attach to the prompt (CLI `--image`). */
  images?: string[];
}

/**
 * One `bee.stream` version 1 event object.
 *
 * The protocol is intentionally open-ended: known fields are typed below and
 * unknown fields are preserved through the index signature.
 */
export interface StreamEventData {
  type?: string;
  protocol?: string;
  version?: number;
  sequence?: number;
  conversation?: string;
  workspace?: string;
  timestamp?: string;
  provider?: string;
  model?: string;
  kind?: string;
  role?: string;
  is_tool?: boolean;
  text?: string;
  tool?: Record<string, unknown>;
  usage?: Record<string, unknown>;
  [key: string]: unknown;
}

/** An event delivered by `streamMessage`. */
export interface StreamEvent {
  /** Event type, for example `message_delta`, `tool_start` or `done`. */
  type: string;
  /** Complete `bee.stream` v1 event object (`data.type` is also available). */
  data: StreamEventData;
}

/** Result of a non-streaming `sendMessage`. */
export interface MessageResult {
  chat_id: string;
  /** Concatenated assistant text from all `message_delta` events. */
  text: string;
  /** Every `bee.stream` event observed while the turn ran. */
  events: StreamEvent[];
}

/** Normalized update availability information. */
export interface UpdateInfo {
  /** True when the frontend or agent version differs from the published one. */
  available: boolean;
  /** Published frontend slug. */
  frontend: FrontendSlug;
  current_version: string;
  latest_version: string;
  current_agent_version: string;
  latest_agent_version: string;
  /** Optional direct download URL for the current platform. */
  download_url?: string;
}

/** Progress reported while an update downloads or installs. */
export interface UpdateProgress {
  phase: "downloading" | "installing";
  /** Bytes received so far (or the current step count). */
  received: number;
  /** Total bytes when the backend can report it. */
  total?: number;
}

/** Result of `update()`. */
export interface UpdateResult {
  updated: boolean;
  restart_required: boolean;
  version: string;
  message?: string;
}


/** Result of `importConversation()`. */
export interface ConversationImportResult {
  chat_id: string;
  format: string;
  imported: number;
  skipped: number;
}

/** Dedicated compaction provider/model; empty values mean active model. */
export interface CompactionModel {
  provider: string;
  model: string;
}

/** Usage for one model on one day. */
export interface UsageModel {
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
}

/** Usage for one UTC date. */
export interface UsageDay {
  date: string;
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  models: Record<string, UsageModel>;
}

/** Shared usage ledger totals, days and model breakdown. */
export interface UsageSummary {
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  models: string[];
  days: UsageDay[];
}

/** Summary of a stored prompt, without its body. */
export interface PromptSummary {
  /** Unique prompt key (1-50 characters, letters, digits, `-` or `_`). */
  key: string;
  label: string;
  /** Protected prompts are readable but cannot be changed through CLI/API. */
  is_protected: boolean;
  /** True for prompts seeded by the frontend/agent. */
  builtin: boolean;
  updated_at: string;
}

/** A stored prompt including its body. */
export interface Prompt {
  key: string;
  label: string;
  prompt: string;
  is_protected: boolean;
  builtin: boolean;
  updated_at: string;
}
