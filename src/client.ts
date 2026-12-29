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
} from "./types.js";
import { ApiTransport, DEFAULT_API_URL } from "./transports/api.js";
import { CliTransport } from "./transports/cli.js";
import type { Transport } from "./transports/transport.js";

const DEFAULT_CLI_COMMAND = "bee-cli";

/**
 * Bee SDK client.
 *
 * One client drives exactly one backend at a time. The default backend is the
 * CLI (`bee-cli`); call {@link useApi} to switch to a REST API and
 * {@link useCli} to switch back. Switching resets the transport.
 *
 * @example
 * ```ts
 * import { Client } from "@codingwithbee/sdk";
 *
 * const bee = new Client(); // CLI backend
 * console.log(await bee.version());
 *
 * bee.useApi("http://127.0.0.1:8787");
 * console.log(await bee.listWorkspaces());
 * ```
 */
export class Client {
  private transport: Transport;

  constructor() {
    this.transport = new CliTransport(DEFAULT_CLI_COMMAND);
  }

  /** Use the CLI backend. Returns the client for chaining. */
  useCli(command = DEFAULT_CLI_COMMAND): this {
    this.transport = new CliTransport(command);
    return this;
  }

  /** Use the REST API backend. Returns the client for chaining. */
  useApi(baseUrl = DEFAULT_API_URL): this {
    this.transport = new ApiTransport(baseUrl);
    return this;
  }

  /** Active backend (`"cli"` or `"api"`). */
  get backend(): Backend {
    return this.transport.backend;
  }

  /** CLI executable when the CLI backend is active. */
  get command(): string | undefined {
    return this.transport instanceof CliTransport
      ? this.transport.command
      : undefined;
  }

  /** API base URL when the API backend is active. */
  get baseUrl(): string | undefined {
    return this.transport instanceof ApiTransport
      ? this.transport.baseUrl
      : undefined;
  }

  version(): Promise<VersionInfo> {
    return this.transport.version();
  }

  listTools(): Promise<string[]> {
    return this.transport.listTools();
  }

  listWorkspaces(): Promise<Workspace[]> {
    return this.transport.listWorkspaces();
  }

  createWorkspace(name: string, directories: string[]): Promise<Workspace> {
    requireNonEmpty(name, "name");
    if (!Array.isArray(directories) || directories.length === 0) {
      throw new TypeError("directories must contain at least one path.");
    }
    for (const directory of directories) {
      requireNonEmpty(directory, "directory");
    }
    return this.transport.createWorkspace(name, directories);
  }

  deleteWorkspace(idOrName: string): Promise<void> {
    requireNonEmpty(idOrName, "idOrName");
    return this.transport.deleteWorkspace(idOrName);
  }

  listChats(workspace: string): Promise<Chat[]> {
    requireNonEmpty(workspace, "workspace");
    return this.transport.listChats(workspace);
  }

  createChat(workspace: string, title = ""): Promise<Chat> {
    requireNonEmpty(workspace, "workspace");
    return this.transport.createChat(workspace, title);
  }

  getChat(chatId: string): Promise<Chat> {
    requireNonEmpty(chatId, "chatId");
    return this.transport.getChat(chatId);
  }

  deleteChat(chatId: string): Promise<void> {
    requireNonEmpty(chatId, "chatId");
    return this.transport.deleteChat(chatId);
  }

  sendMessage(
    chatId: string,
    prompt: string,
    options: MessageOptions = {},
  ): Promise<MessageResult> {
    requireNonEmpty(chatId, "chatId");
    return this.transport.sendMessage(chatId, prompt, options);
  }

  streamMessage(
    chatId: string,
    prompt: string,
    onEvent: (event: StreamEvent) => void,
  ): Promise<void> {
    requireNonEmpty(chatId, "chatId");
    if (typeof onEvent !== "function") {
      throw new TypeError("onEvent must be a function.");
    }
    return this.transport.streamMessage(chatId, prompt, onEvent);
  }

  importConversation(
    chatId: string,
    content: string | Uint8Array,
    format = "auto",
  ): Promise<ConversationImportResult> {
    requireNonEmpty(chatId, "chatId");
    if (typeof content !== "string" && !(content instanceof Uint8Array)) {
      throw new TypeError("content must be a string or Uint8Array.");
    }
    return this.transport.importConversation(chatId, content, format);
  }

  usage(): Promise<UsageSummary> {
    return this.transport.usage();
  }

  setCompactionModel(
    provider: string,
    model: string,
  ): Promise<CompactionModel> {
    requireNonEmpty(provider, "provider");
    requireNonEmpty(model, "model");
    return this.transport.setCompactionModel(provider, model);
  }

  resetCompactionModel(): Promise<CompactionModel> {
    return this.transport.resetCompactionModel();
  }

  listPrompts(): Promise<PromptSummary[]> {
    return this.transport.listPrompts();
  }

  getPrompt(key: string): Promise<Prompt> {
    requireNonEmpty(key, "key");
    return this.transport.getPrompt(key);
  }

  createPrompt(key: string, prompt: string, label = ""): Promise<Prompt> {
    requireNonEmpty(key, "key");
    return this.transport.createPrompt(key, prompt, label);
  }

  updatePrompt(key: string, prompt: string, label = ""): Promise<Prompt> {
    requireNonEmpty(key, "key");
    return this.transport.updatePrompt(key, prompt, label);
  }

  deletePrompt(key: string): Promise<void> {
    requireNonEmpty(key, "key");
    return this.transport.deletePrompt(key);
  }

  checkUpdate(): Promise<UpdateInfo> {
    return this.transport.checkUpdate();
  }

  update(
    onProgress?: (progress: UpdateProgress) => void,
  ): Promise<UpdateResult> {
    if (onProgress !== undefined && typeof onProgress !== "function") {
      throw new TypeError("onProgress must be a function.");
    }
    return this.transport.update(onProgress);
  }
}

function requireNonEmpty(value: string, label: string): void {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
}
