import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";

import { BeeCliError } from "../errors.js";
import {
  findRecord,
  isRecord,
  pickString,
  stringArray,
} from "../parse.js";
import { normalizePrompt, normalizePromptSummary } from "../prompts.js";
import {
  isUpdateProgressRecord,
  normalizeUpdateInfo,
  normalizeUpdateProgress,
  normalizeUpdateResult,
} from "../update.js";
import {
  normalizeCompactionModel,
  normalizeImportResult,
  normalizeUsageSummary,
} from "../usage.js";
import type {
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
import {
  toStreamEvent,
  type StreamEventHandler,
  type Transport,
  type UpdateProgressHandler,
} from "./transport.js";

interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

interface RunOptions {
  onJsonLine?: (record: Record<string, unknown>) => void;
}

interface JsonRun {
  record: Record<string, unknown>;
  records: Record<string, unknown>[];
  result: RunResult;
  invocation: string;
}

/** Split streamed text into complete lines. */
function createLineSplitter(
  onLine: (line: string) => void,
): { push(chunk: string): void; flush(): void } {
  let buffer = "";
  return {
    push(chunk: string): void {
      buffer += chunk;
      let index = buffer.indexOf("\n");
      while (index !== -1) {
        let line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line.trim() !== "") onLine(line);
        index = buffer.indexOf("\n");
      }
    },
    flush(): void {
      const line = buffer.trim();
      buffer = "";
      if (line !== "") onLine(line);
    },
  };
}

function quote(part: string): string {
  return /[\s"]/u.test(part) ? JSON.stringify(part) : part;
}

function normalizeWorkspace(
  value: unknown,
  fallbackDirectories: readonly string[] = [],
): Workspace {
  const raw = isRecord(value) ? value : {};
  const path = pickString(raw, ["path"]);
  const name = pickString(raw, ["name"]) ?? path ?? "";
  const id = pickString(raw, ["id"]) ?? name;
  const directories =
    stringArray(raw.directories) ??
    stringArray(raw.dirs) ??
    (path === undefined ? [...fallbackDirectories] : [path]);
  return { id, name, directories };
}

function normalizeChat(
  value: unknown,
  fallbackWorkspace: string,
): Chat {
  const raw = isRecord(value) ? value : {};
  return {
    id: pickString(raw, ["id", "chat_id", "chatId"]) ?? "",
    workspace_id:
      pickString(raw, ["workspace_id", "workspaceId"]) ??
      pickString(raw, ["workspace", "project"]) ??
      fallbackWorkspace,
    title: pickString(raw, ["title"]) ?? "",
  };
}

/**
 * Transport that spawns the Bee CLI (`bee-cli` by default).
 *
 * Every call is a fresh process. JSON flag output is expected; human output is
 * accepted for `version()` and plain newline output for `listTools()`.
 */
export class CliTransport implements Transport {
  readonly backend = "cli" as const;

  constructor(readonly command: string) {
    if (command.trim() === "") {
      throw new TypeError("CLI command must not be empty.");
    }
  }

  async version(): Promise<VersionInfo> {
    const args = ["--version"];
    const invocation = this.invocation(args);
    const result = await this.run(args);
    const records = this.parseRecords(result.stdout);
    this.ensureSuccess(result, invocation, records);

    for (const record of records) {
      const version = pickString(record, ["version", "cli_version", "cliVersion"]);
      const agent = pickString(record, ["agent_version", "agentVersion"]);
      if (version !== undefined && agent !== undefined) {
        return {
          frontend: "bee-cli",
          version,
          agent_version: agent,
          backend: "cli",
        };
      }
    }

    const match =
      /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\s*\(\s*agent\s+([^)\s]+)\s*\)/iu.exec(
        result.stdout,
      );
    if (match === null) {
      throw new BeeCliError(
        invocation,
        result.exitCode,
        `Could not parse the version output of ${invocation}: ${result.stdout.trim()}`,
        { stdout: result.stdout, stderr: result.stderr },
      );
    }
    return {
      frontend: "bee-cli",
      version: match[1] ?? "",
      agent_version: match[2] ?? "",
      backend: "cli",
    };
  }

  async listTools(): Promise<string[]> {
    const args = ["--list-tools", "--json"];
    const invocation = this.invocation(args);
    const result = await this.run(args);
    const records = this.parseRecords(result.stdout);
    this.ensureSuccess(result, invocation, records);

    const payload = findRecord(records, "tools", "tools");
    const tools = stringArray(payload?.tools);
    if (tools !== undefined) return tools;

    const lines = result.stdout
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (lines.length > 0 && records.length === 0) return lines;

    throw new BeeCliError(
      invocation,
      result.exitCode,
      `${invocation} did not return a tool list.`,
      { stdout: result.stdout, stderr: result.stderr },
    );
  }

  async listWorkspaces(): Promise<Workspace[]> {
    const { record } = await this.runJson(
      ["--list-workspaces", "--json"],
      "workspaces",
    );
    if (!Array.isArray(record.workspaces)) {
      throw this.invalidPayload(
        "--list-workspaces",
        "workspaces array",
        record,
      );
    }
    return record.workspaces.map((workspace) => normalizeWorkspace(workspace));
  }

  async createWorkspace(
    name: string,
    directories: string[],
  ): Promise<Workspace> {
    const primary = directories[0];
    if (primary === undefined) {
      throw new TypeError("createWorkspace requires at least one directory.");
    }
    const args = ["--create-workspace", primary, "--name", name];
    for (const directory of directories.slice(1)) {
      args.push("--directory", directory);
    }
    args.push("--json");
    const { record } = await this.runJson(args, "workspace_created");
    return normalizeWorkspace(record, directories);
  }

  async deleteWorkspace(idOrName: string): Promise<void> {
    const args = ["--delete-workspace", idOrName, "--json"];
    const invocation = this.invocation(args);
    const result = await this.run(args);
    this.ensureSuccess(result, invocation, this.parseRecords(result.stdout));
  }

  async listChats(workspace: string): Promise<Chat[]> {
    const { record } = await this.runJson(
      ["--list-chats", "--workspace", workspace, "--json"],
      "chats",
    );
    if (!Array.isArray(record.chats)) {
      throw this.invalidPayload("--list-chats", "chats array", record);
    }
    const fallback =
      pickString(record, ["workspace_id", "workspace", "path"]) ?? workspace;
    return record.chats.map((chat) => normalizeChat(chat, fallback));
  }

  async createChat(workspace: string, title = ""): Promise<Chat> {
    const args = [
      "--create-chat",
      "--workspace",
      workspace,
      "--name",
      title,
      "--json",
    ];
    const { record } = await this.runJson(args, "chat_created");
    return normalizeChat(record, workspace);
  }

  async getChat(chatId: string): Promise<Chat> {
    const { record } = await this.runJson(
      ["--show-chat", chatId, "--json"],
      "chat",
    );
    const conversation = isRecord(record.conversation)
      ? record.conversation
      : record;
    const workspace = isRecord(record.workspace) ? record.workspace : undefined;
    const fallback =
      pickString(conversation, ["workspace_id", "workspace", "project"]) ??
      pickString(workspace, ["id", "name"]) ??
      "";
    return normalizeChat(conversation, fallback);
  }

  async deleteChat(chatId: string): Promise<void> {
    const args = ["--delete-chat", chatId, "--json"];
    const invocation = this.invocation(args);
    const result = await this.run(args);
    this.ensureSuccess(result, invocation, this.parseRecords(result.stdout));
  }

  async sendMessage(
    chatId: string,
    prompt: string,
    options: MessageOptions = {},
  ): Promise<MessageResult> {
    const args = this.messageArgs(chatId, prompt, options);
    const invocation = this.invocation(args);
    const records: Record<string, unknown>[] = [];
    const result = await this.run(args, {
      onJsonLine: (record) => {
        records.push(record);
      },
    });
    this.ensureSuccess(result, invocation, records);
    return this.toMessageResult(chatId, records);
  }

  async streamMessage(
    chatId: string,
    prompt: string,
    onEvent: StreamEventHandler,
  ): Promise<void> {
    const args = this.messageArgs(chatId, prompt, {});
    const invocation = this.invocation(args);
    const records: Record<string, unknown>[] = [];
    const result = await this.run(args, {
      onJsonLine: (record) => {
        records.push(record);
        onEvent(toStreamEvent(record));
      },
    });
    this.ensureSuccess(result, invocation, records);
  }

  async importConversation(
    chatId: string,
    content: string | Uint8Array,
    format: string,
  ): Promise<ConversationImportResult> {
    const path = join(
      tmpdir(),
      `bee-import-${process.pid}-${randomUUID()}.tmp`,
    );
    await writeFile(path, content);
    try {
      const { record } = await this.runJson(
        [
          "--import-conversation",
          path,
          "--chat",
          chatId,
          "--conversation-format",
          format.trim() === "" ? "auto" : format,
          "--json",
        ],
        "conversation_imported",
      );
      return normalizeImportResult(record, chatId);
    } finally {
      await unlink(path).catch(() => {
        // The temporary file is best-effort cleanup.
      });
    }
  }

  async usage(): Promise<UsageSummary> {
    const { record } = await this.runJson(["--usage", "--json"], "usage");
    const summary = normalizeUsageSummary(record);
    if (summary === undefined) {
      throw this.invalidPayload("--usage", "usage summary", record);
    }
    return summary;
  }

  async setCompactionModel(
    provider: string,
    model: string,
  ): Promise<CompactionModel> {
    const { record } = await this.runJson(
      ["--set-compaction-model", `${provider}:${model}`, "--json"],
      "compaction_model_updated",
    );
    return normalizeCompactionModel(record, provider, model);
  }

  async resetCompactionModel(): Promise<CompactionModel> {
    const { record } = await this.runJson(
      ["--reset-compaction-model", "--json"],
      "compaction_model_reset",
    );
    return normalizeCompactionModel(record);
  }

  async listPrompts(): Promise<PromptSummary[]> {
    const { record } = await this.runJson(
      ["--list-prompts", "--json"],
      "prompts",
    );
    if (!Array.isArray(record.prompts)) {
      throw this.invalidPayload("--list-prompts", "prompts array", record);
    }
    return record.prompts.map((prompt) => normalizePromptSummary(prompt));
  }

  async getPrompt(key: string): Promise<Prompt> {
    const { record } = await this.runJson(
      ["--get-prompt", key, "--json"],
      "prompt",
    );
    return normalizePrompt(record);
  }

  async createPrompt(
    key: string,
    prompt: string,
    label = "",
  ): Promise<Prompt> {
    const args = ["--create-prompt", key, "--prompt-text", prompt];
    if (label !== "") args.push("--prompt-label", label);
    args.push("--json");
    const { record } = await this.runJson(args, "prompt");
    return normalizePrompt(record);
  }

  async updatePrompt(
    key: string,
    prompt: string,
    label = "",
  ): Promise<Prompt> {
    const args = ["--update-prompt", key, "--prompt-text", prompt];
    if (label !== "") args.push("--prompt-label", label);
    args.push("--json");
    const { record } = await this.runJson(args, "prompt");
    return normalizePrompt(record);
  }

  async deletePrompt(key: string): Promise<void> {
    const args = ["--delete-prompt", key, "--json"];
    const invocation = this.invocation(args);
    const result = await this.run(args);
    this.ensureSuccess(result, invocation, this.parseRecords(result.stdout));
  }

  async checkUpdate(): Promise<UpdateInfo> {
    const { record } = await this.runJson(
      ["--check-update", "--json"],
      "update_check",
    );
    return normalizeUpdateInfo(record, "bee-cli");
  }

  async update(
    onProgress?: UpdateProgressHandler,
  ): Promise<UpdateResult> {
    const args = ["--update", "--json"];
    const invocation = this.invocation(args);
    const records: Record<string, unknown>[] = [];
    const result = await this.run(args, {
      onJsonLine: (record) => {
        records.push(record);
        if (isUpdateProgressRecord(record)) {
          const progress = normalizeUpdateProgress(record);
          if (progress !== undefined) onProgress?.(progress);
        }
      },
    });
    this.ensureSuccess(result, invocation, records);

    const final =
      findRecord(records, "update", "updated") ??
      [...records].reverse().find((record) => record.updated !== undefined);
    if (final === undefined) {
      throw new BeeCliError(
        invocation,
        result.exitCode,
        `${invocation} did not return an update result.`,
        { stdout: result.stdout, stderr: result.stderr },
      );
    }
    return normalizeUpdateResult(final);
  }

  private messageArgs(
    chatId: string,
    prompt: string,
    options: MessageOptions,
  ): string[] {
    const args = ["--prompt", prompt, "--chat", chatId];
    if (options.provider !== undefined && options.provider !== "") {
      args.push("--provider", options.provider);
    }
    if (options.model !== undefined && options.model !== "") {
      args.push("--model", options.model);
    }
    if (options.yes === true) args.push("--yes");
    for (const image of options.images ?? []) {
      args.push("--image", image);
    }
    args.push("--json");
    return args;
  }

  private toMessageResult(
    chatId: string,
    records: readonly Record<string, unknown>[],
  ): MessageResult {
    let text = "";
    let resultChat = chatId;
    for (const record of records) {
      const type = typeof record.type === "string" ? record.type : "";
      if (type === "message_delta") {
        const chunk = pickString(record, ["text"]);
        if (chunk !== undefined) text += chunk;
      } else if (type === "done") {
        const doneChat = pickString(record, ["chat", "chat_id"]);
        if (doneChat !== undefined) resultChat = doneChat;
      }
    }
    return {
      chat_id: resultChat,
      text,
      events: records.map((record) => toStreamEvent(record)),
    };
  }

  private async runJson(
    args: string[],
    type: string,
  ): Promise<JsonRun> {
    const invocation = this.invocation(args);
    const result = await this.run(args);
    const records = this.parseRecords(result.stdout);
    this.ensureSuccess(result, invocation, records);
    const record =
      findRecord(records, type) ?? records[records.length - 1];
    if (record === undefined) {
      throw new BeeCliError(
        invocation,
        result.exitCode,
        `${invocation} did not return a JSON object.`,
        { stdout: result.stdout, stderr: result.stderr },
      );
    }
    return { record, records, result, invocation };
  }

  private invalidPayload(
    args: string,
    expected: string,
    record: Record<string, unknown>,
  ): BeeCliError {
    return new BeeCliError(
      `${this.command} ${args}`,
      0,
      `${this.command} returned an invalid payload: expected ${expected}.`,
      { stdout: JSON.stringify(record) },
    );
  }

  private parseRecords(stdout: string): Record<string, unknown>[] {
    const records: Record<string, unknown>[] = [];
    for (const line of stdout.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (trimmed === "") continue;
      try {
        const value: unknown = JSON.parse(trimmed);
        if (isRecord(value)) records.push(value);
      } catch {
        // Non-JSON output is tolerated; callers decide whether it is valid.
      }
    }
    return records;
  }

  private ensureSuccess(
    result: RunResult,
    invocation: string,
    records: readonly Record<string, unknown>[],
  ): void {
    const errorRecord = [...records, ...this.parseRecords(result.stderr)]
      .reverse()
      .find((record) => record.type === "error");
    if (result.exitCode === 0 && errorRecord === undefined) return;
    const code = pickString(errorRecord, ["code"]);
    const message =
      pickString(errorRecord, ["message"]) ??
      result.stderr.trim() ??
      `${invocation} exited with code ${result.exitCode}`;
    throw new BeeCliError(invocation, result.exitCode, message, {
      ...(code === undefined ? {} : { code }),
      stdout: result.stdout,
      stderr: result.stderr,
    });
  }

  private invocation(args: readonly string[]): string {
    return [this.command, ...args].map(quote).join(" ");
  }

  private run(args: string[], options: RunOptions = {}): Promise<RunResult> {
    const invocation = this.invocation(args);
    return new Promise<RunResult>((resolve, reject) => {
      let child: ChildProcessByStdio<null, Readable, Readable>;
      try {
        child = spawn(this.command, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (error) {
        reject(
          new BeeCliError(
            invocation,
            -1,
            `Could not start ${this.command}: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          ),
        );
        return;
      }

      let stdout = "";
      let stderr = "";
      let callbackError: unknown;
      let settled = false;

      const splitter = createLineSplitter((line) => {
        let value: unknown;
        try {
          value = JSON.parse(line);
        } catch {
          return;
        }
        if (!isRecord(value)) return;
        try {
          options.onJsonLine?.(value);
        } catch (error) {
          callbackError ??= error;
          child.kill("SIGTERM");
        }
      });

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
        splitter.push(chunk);
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });

      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        reject(
          new BeeCliError(
            invocation,
            -1,
            `Could not run ${invocation}: ${error.message}`,
            { cause: error, stderr, stdout },
          ),
        );
      });

      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        splitter.flush();
        if (callbackError !== undefined) {
          reject(callbackError);
          return;
        }
        resolve({ stdout, stderr, exitCode: code ?? -1 });
      });
    });
  }
}
