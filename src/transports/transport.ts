import type {
  Backend,
  Chat,
  CompactionModel,
  ConversationImportResult,
  MessageOptions,
  MessageResult,
  Prompt,
  PromptSummary,
  StreamEvent,
  UpdateInfo,
  UpdateProgress,
  UpdateResult,
  UsageSummary,
  VersionInfo,
  Workspace,
} from "../types.js";

/** Callback invoked for every event of a streamed turn. */
export type StreamEventHandler = (event: StreamEvent) => void;

/** Callback invoked while an update downloads or installs. */
export type UpdateProgressHandler = (progress: UpdateProgress) => void;

/**
 * Backend-neutral transport implemented by the CLI and API adapters.
 *
 * @internal
 */
export interface Transport {
  readonly backend: Backend;

  version(): Promise<VersionInfo>;
  listTools(): Promise<string[]>;
  listWorkspaces(): Promise<Workspace[]>;
  createWorkspace(name: string, directories: string[]): Promise<Workspace>;
  deleteWorkspace(idOrName: string): Promise<void>;
  listChats(workspace: string): Promise<Chat[]>;
  createChat(workspace: string, title?: string): Promise<Chat>;
  getChat(chatId: string): Promise<Chat>;
  deleteChat(chatId: string): Promise<void>;
  sendMessage(
    chatId: string,
    prompt: string,
    options?: MessageOptions,
  ): Promise<MessageResult>;
  streamMessage(
    chatId: string,
    prompt: string,
    onEvent: StreamEventHandler,
  ): Promise<void>;
  importConversation(
    chatId: string,
    content: string | Uint8Array,
    format: string,
  ): Promise<ConversationImportResult>;
  usage(): Promise<UsageSummary>;
  setCompactionModel(provider: string, model: string): Promise<CompactionModel>;
  resetCompactionModel(): Promise<CompactionModel>;
  listPrompts(): Promise<PromptSummary[]>;
  getPrompt(key: string): Promise<Prompt>;
  createPrompt(key: string, prompt: string, label?: string): Promise<Prompt>;
  updatePrompt(key: string, prompt: string, label?: string): Promise<Prompt>;
  deletePrompt(key: string): Promise<void>;
  checkUpdate(): Promise<UpdateInfo>;
  update(onProgress?: UpdateProgressHandler): Promise<UpdateResult>;
}

/** Join a base URL and a `/v1` path without duplicate slashes. */
export function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}

/** Build the `bee.stream` wrapper from one decoded NDJSON record. */
export function toStreamEvent(record: Record<string, unknown>): StreamEvent {
  const type = typeof record.type === "string" ? record.type : "";
  return { type, data: record };
}
