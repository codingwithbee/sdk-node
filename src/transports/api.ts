import { BeeApiError } from "../errors.js";
import { findRecord, isRecord, pickString, stringArray } from "../parse.js";
import { normalizePrompt, normalizePromptSummary } from "../prompts.js";
import {
  normalizeCompactionModel,
  normalizeImportResult,
  normalizeUsageSummary,
} from "../usage.js";
import {
  isUpdateProgressRecord,
  normalizeUpdateInfo,
  normalizeUpdateProgress,
  normalizeUpdateResult,
} from "../update.js";
import type {
  Chat,
  CompactionModel,
  ConversationImportResult,
  MessageOptions,
  MessageResult,
  Prompt,
  PromptSummary,
  UpdateInfo,
  UpdateResult,
  UsageSummary,
  VersionInfo,
  Workspace,
} from "../types.js";
import {
  joinUrl,
  toStreamEvent,
  type StreamEventHandler,
  type Transport,
  type UpdateProgressHandler,
} from "./transport.js";

/** Default Bee API endpoint used by `useApi()`. */
export const DEFAULT_API_URL = "http://127.0.0.1:8787";

function normalizeWorkspace(value: unknown): Workspace {
  const raw = isRecord(value) ? value : {};
  const name = pickString(raw, ["name"]) ?? "";
  const id = pickString(raw, ["id"]) ?? name;
  const path = pickString(raw, ["path"]);
  const directories =
    stringArray(raw.directories) ??
    (path === undefined ? [] : [path]);
  return { id, name, directories };
}

function normalizeChat(value: unknown, fallbackWorkspace: string): Chat {
  const raw = isRecord(value) ? value : {};
  const workspace = isRecord(raw.workspace) ? raw.workspace : undefined;
  return {
    id: pickString(raw, ["id", "chat_id", "chatId"]) ?? "",
    workspace_id:
      pickString(raw, ["workspace_id", "workspaceId"]) ??
      pickString(workspace, ["id"]) ??
      fallbackWorkspace,
    title: pickString(raw, ["title"]) ?? "",
  };
}

/**
 * Transport that talks to the Bee REST API under `/v1`.
 */
export class ApiTransport implements Transport {
  readonly backend = "api" as const;
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    const trimmed = baseUrl.trim();
    if (trimmed === "") {
      throw new TypeError("API base URL must not be empty.");
    }
    try {
      // Validate early so malformed URLs fail before the first request.
      new URL(trimmed);
    } catch {
      throw new TypeError(`Invalid API base URL: ${baseUrl}`);
    }
    this.baseUrl = trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
  }

  async version(): Promise<VersionInfo> {
    const raw = await this.getJson("/v1/version");
    const record = isRecord(raw) ? raw : {};
    const version = pickString(record, ["api_version", "apiVersion", "version"]);
    const agent = pickString(record, ["agent_version", "agentVersion"]);
    if (version === undefined || agent === undefined) {
      throw this.invalidResponse("GET /v1/version", "api_version and agent_version");
    }
    return {
      frontend: "bee-api",
      version,
      agent_version: agent,
      backend: "api",
    };
  }

  async listTools(): Promise<string[]> {
    const raw = await this.getJson("/v1/tools");
    const record = isRecord(raw) ? raw : {};
    const tools = stringArray(record.tools) ?? stringArray(raw);
    if (tools === undefined) {
      throw this.invalidResponse("GET /v1/tools", "tools array");
    }
    return tools;
  }

  async listWorkspaces(): Promise<Workspace[]> {
    const raw = await this.getJson("/v1/workspaces");
    const record = isRecord(raw) ? raw : {};
    const list = Array.isArray(record.workspaces)
      ? record.workspaces
      : Array.isArray(raw)
        ? raw
        : undefined;
    if (list === undefined) {
      throw this.invalidResponse("GET /v1/workspaces", "workspaces array");
    }
    return list.map((workspace) => normalizeWorkspace(workspace));
  }

  async createWorkspace(
    name: string,
    directories: string[],
  ): Promise<Workspace> {
    const primary = directories[0];
    if (primary === undefined) {
      throw new TypeError("createWorkspace requires at least one directory.");
    }
    const raw = await this.postJson("/v1/workspaces", {
      name,
      path: primary,
      directories: directories.slice(1),
    });
    return normalizeWorkspace(raw);
  }

  async deleteWorkspace(idOrName: string): Promise<void> {
    await this.requestJson(
      `/v1/workspaces/${encodeURIComponent(idOrName)}`,
      this.init("DELETE"),
    );
  }

  async listChats(workspace: string): Promise<Chat[]> {
    const path = `/v1/chats?workspace=${encodeURIComponent(workspace)}`;
    const raw = await this.getJson(path);
    const record = isRecord(raw) ? raw : {};
    const workspaceRecord = isRecord(record.workspace)
      ? record.workspace
      : undefined;
    const list = Array.isArray(record.chats)
      ? record.chats
      : Array.isArray(raw)
        ? raw
        : undefined;
    if (list === undefined) {
      throw this.invalidResponse(`GET ${path}`, "chats array");
    }
    const fallback =
      pickString(record, ["workspace_id", "workspaceId"]) ??
      pickString(workspaceRecord, ["id"]) ??
      workspace;
    return list.map((chat) => normalizeChat(chat, fallback));
  }

  async createChat(workspace: string, title = ""): Promise<Chat> {
    const body: Record<string, unknown> = { workspace };
    if (title !== "") body.title = title;
    const raw = await this.postJson("/v1/chats", body);
    return normalizeChat(raw, workspace);
  }

  async getChat(chatId: string): Promise<Chat> {
    const raw = await this.getJson(
      `/v1/chats/${encodeURIComponent(chatId)}`,
    );
    const record = isRecord(raw) ? raw : {};
    const conversation = isRecord(record.conversation)
      ? record.conversation
      : record;
    const workspace = isRecord(record.workspace) ? record.workspace : undefined;
    const fallback =
      pickString(record, ["workspace_id", "workspaceId"]) ??
      pickString(workspace, ["id"]) ??
      "";
    return normalizeChat(conversation, fallback);
  }

  async deleteChat(chatId: string): Promise<void> {
    await this.requestJson(
      `/v1/chats/${encodeURIComponent(chatId)}`,
      this.init("DELETE"),
    );
  }

  async sendMessage(
    chatId: string,
    prompt: string,
    options: MessageOptions = {},
  ): Promise<MessageResult> {
    const path = `/v1/chats/${encodeURIComponent(chatId)}/messages`;
    const raw = await this.postJson(path, this.messagePayload(prompt, options));
    const record = isRecord(raw) ? raw : {};
    return {
      chat_id:
        pickString(record, ["chat", "chat_id", "chatId"]) ?? chatId,
      text: pickString(record, ["text"]) ?? "",
      events: [],
    };
  }

  async streamMessage(
    chatId: string,
    prompt: string,
    onEvent: StreamEventHandler,
  ): Promise<void> {
    const path = `/v1/chats/${encodeURIComponent(chatId)}/messages/stream`;
    const response = await this.request(path, {
      method: "POST",
      headers: {
        accept: "application/x-ndjson",
        "content-type": "application/json",
      },
      body: JSON.stringify(this.messagePayload(prompt, {})),
    });
    if (!response.ok) await this.fail(response);
    await this.consumeNdjson(response, (record) => {
      onEvent(toStreamEvent(record));
    });
  }

  async importConversation(
    chatId: string,
    content: string | Uint8Array,
    format: string,
  ): Promise<ConversationImportResult> {
    const raw = await this.postJson(
      `/v1/chats/${encodeURIComponent(chatId)}/import`,
      {
        content_base64: Buffer.from(content).toString("base64"),
        format: format.trim() === "" ? "auto" : format,
      },
    );
    return normalizeImportResult(raw, chatId);
  }

  async usage(): Promise<UsageSummary> {
    const raw = await this.getJson("/v1/usage");
    const summary = normalizeUsageSummary(raw);
    if (summary === undefined) {
      throw this.invalidResponse("GET /v1/usage", "usage summary");
    }
    return summary;
  }

  async setCompactionModel(
    provider: string,
    model: string,
  ): Promise<CompactionModel> {
    const raw = await this.requestJson(
      "/v1/settings/compaction-model",
      this.init("PUT", { provider, model }),
    );
    return normalizeCompactionModel(raw, provider, model);
  }

  async resetCompactionModel(): Promise<CompactionModel> {
    const raw = await this.requestJson(
      "/v1/settings/compaction-model",
      this.init("DELETE"),
    );
    return normalizeCompactionModel(raw);
  }

  async listPrompts(): Promise<PromptSummary[]> {
    const raw = await this.getJson("/v1/prompts");
    const record = isRecord(raw) ? raw : {};
    const list = Array.isArray(record.prompts)
      ? record.prompts
      : Array.isArray(raw)
        ? raw
        : undefined;
    if (list === undefined) {
      throw this.invalidResponse("GET /v1/prompts", "prompts array");
    }
    return list.map((prompt) => normalizePromptSummary(prompt));
  }

  async getPrompt(key: string): Promise<Prompt> {
    const raw = await this.getJson(
      `/v1/prompts/${encodeURIComponent(key)}`,
    );
    return normalizePrompt(raw);
  }

  async createPrompt(
    key: string,
    prompt: string,
    label = "",
  ): Promise<Prompt> {
    const body: Record<string, unknown> = { key, prompt };
    if (label !== "") body.label = label;
    const raw = await this.postJson("/v1/prompts", body);
    return normalizePrompt(raw);
  }

  async updatePrompt(
    key: string,
    prompt: string,
    label = "",
  ): Promise<Prompt> {
    const body: Record<string, unknown> = { prompt };
    if (label !== "") body.label = label;
    const raw = await this.requestJson(
      `/v1/prompts/${encodeURIComponent(key)}`,
      this.init("PUT", body),
    );
    return normalizePrompt(raw);
  }

  async deletePrompt(key: string): Promise<void> {
    await this.requestJson(
      `/v1/prompts/${encodeURIComponent(key)}`,
      this.init("DELETE"),
    );
  }

  async checkUpdate(): Promise<UpdateInfo> {
    const raw = await this.getJson("/v1/update");
    const record = isRecord(raw) ? raw : {};
    return normalizeUpdateInfo(record, "bee-api");
  }

  async update(
    onProgress?: UpdateProgressHandler,
  ): Promise<UpdateResult> {
    const response = await this.request("/v1/update", {
      method: "POST",
      headers: { accept: "application/x-ndjson, application/json" },
    });
    if (!response.ok) await this.fail(response);

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.toLowerCase().includes("ndjson")) {
      const finals: Record<string, unknown>[] = [];
      await this.consumeNdjson(response, (record) => {
        if (isUpdateProgressRecord(record)) {
          const progress = normalizeUpdateProgress(record);
          if (progress !== undefined) onProgress?.(progress);
          return;
        }
        finals.push(record);
      });
      const final =
        findRecord(finals, "update", "updated") ??
        [...finals].reverse().find((record) => record.updated !== undefined);
      if (final === undefined) {
        throw this.invalidResponse("POST /v1/update", "update result");
      }
      return normalizeUpdateResult(final);
    }

    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = text.trim() === "" ? undefined : JSON.parse(text);
    } catch {
      throw new BeeApiError(
        response.status,
        "invalid_json",
        "POST /v1/update returned malformed JSON.",
        { body: text.slice(0, 500) },
      );
    }
    if (isRecord(parsed)) {
      if (isUpdateProgressRecord(parsed)) {
        const progress = normalizeUpdateProgress(parsed);
        if (progress !== undefined) onProgress?.(progress);
        throw this.invalidResponse("POST /v1/update", "update result");
      }
      return normalizeUpdateResult(parsed);
    }
    if (Array.isArray(parsed)) {
      const records = parsed.filter(isRecord);
      const final =
        findRecord(records, "update", "updated") ??
        [...records].reverse().find((record) => record.updated !== undefined);
      if (final === undefined) {
        throw this.invalidResponse("POST /v1/update", "update result");
      }
      return normalizeUpdateResult(final);
    }
    throw this.invalidResponse("POST /v1/update", "update result");
  }

  private messagePayload(
    prompt: string,
    options: MessageOptions,
  ): Record<string, unknown> {
    const payload: Record<string, unknown> = { text: prompt };
    if (options.images !== undefined && options.images.length > 0) {
      payload.images = options.images;
    }
    if (options.provider !== undefined && options.provider !== "") {
      payload.provider = options.provider;
    }
    if (options.model !== undefined && options.model !== "") {
      payload.model = options.model;
    }
    if (options.yes === true) payload.auto_approve = true;
    return payload;
  }

  private async consumeNdjson(
    response: Response,
    onRecord: (record: Record<string, unknown>) => void,
  ): Promise<void> {
    if (response.body === null) {
      throw this.invalidResponse("stream response", "a readable body");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const dispatch = (line: string): void => {
      const trimmed = line.trim();
      if (trimmed === "") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (isRecord(parsed)) onRecord(parsed);
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf("\n");
        while (index !== -1) {
          let line = buffer.slice(0, index);
          buffer = buffer.slice(index + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          dispatch(line);
          index = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      dispatch(buffer);
    } catch (error) {
      try {
        await reader.cancel();
      } catch {
        // The reader may already be closed; preserve the original error.
      }
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  private async getJson(path: string): Promise<unknown> {
    return this.requestJson(path, this.init("GET"));
  }

  private async postJson(
    path: string,
    body: unknown,
  ): Promise<unknown> {
    return this.requestJson(path, this.init("POST", body));
  }

  private init(method: string, body?: unknown): RequestInit {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body === undefined) return { method, headers };
    headers["content-type"] = "application/json";
    return { method, headers, body: JSON.stringify(body) };
  }

  private async requestJson(
    path: string,
    init: RequestInit,
  ): Promise<unknown> {
    const response = await this.request(path, init);
    if (!response.ok) await this.fail(response);
    const text = await response.text();
    if (text.trim() === "") return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new BeeApiError(
        response.status,
        "invalid_json",
        `${init.method ?? "GET"} ${path} returned malformed JSON.`,
        { body: text.slice(0, 500) },
      );
    }
  }

  private async request(
    path: string,
    init: RequestInit,
  ): Promise<Response> {
    const url = joinUrl(this.baseUrl, path);
    try {
      return await fetch(url, init);
    } catch (error) {
      throw new BeeApiError(
        0,
        "network_error",
        `Could not reach ${url}: ${error instanceof Error ? error.message : String(error)}`,
        { url },
        { cause: error },
      );
    }
  }

  private async fail(response: Response): Promise<never> {
    const text = await response.text().catch(() => "");
    let code = `http_${response.status}`;
    let message = response.statusText || `HTTP ${response.status}`;
    let details: unknown;
    if (text.trim() !== "") {
      try {
        const parsed: unknown = JSON.parse(text);
        const record =
          isRecord(parsed) && isRecord(parsed.error) ? parsed.error : parsed;
        if (isRecord(record)) {
          code = pickString(record, ["code"]) ?? code;
          message = pickString(record, ["message"]) ?? message;
          details = record.details;
        }
      } catch {
        message = text.trim().slice(0, 500);
      }
    }
    throw new BeeApiError(response.status, code, message, details);
  }

  private invalidResponse(path: string, expected: string): BeeApiError {
    return new BeeApiError(
      200,
      "invalid_response",
      `${path} returned an invalid payload: expected ${expected}.`,
    );
  }
}
