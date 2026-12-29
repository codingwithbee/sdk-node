# @codingwithbee/sdk

Official Node.js SDK for the [Bee](https://github.com/codingwithbee) ecosystem.
One typed client drives either the local Bee CLI (`bee-cli`) or the Bee REST
API (`/v1`). The client is a transport: it does not own agent state, storage,
provider logic or update logic.

- Node.js **20+**
- TypeScript **strict** declarations
- **ESM** only
- Uses the built-in `fetch` and `node:child_process`
- Zero runtime dependencies

## Install

```console
$ npm install @codingwithbee/sdk
```

## Quick start

The default backend is the CLI. `new Client()` runs `bee-cli`:

```ts
import { Client, BeeCliError } from "@codingwithbee/sdk";

const bee = new Client(); // CLI backend, command "bee-cli"

const version = await bee.version();
// { frontend: "bee-cli", version: "0.8.0", agent_version: "0.7.1", backend: "cli" }

const tools = await bee.listTools();
const workspaces = await bee.listWorkspaces();
const workspace = await bee.createWorkspace("My project", ["/home/me/project"]);
const chat = await bee.createChat(workspace.name, "Planning");

const reply = await bee.sendMessage(chat.id, "Summarize the repository.", {
  yes: true,
});
console.log(reply.text);
```

Switch to the REST API with `useApi`:

```ts
const bee = new Client().useApi("http://127.0.0.1:8787"); // /v1

const version = await bee.version();
// { frontend: "bee-api", version: "0.5.1", agent_version: "0.7.1", backend: "api" }
```

Both methods return the client, so switching is chainable. Switching resets the
transport:

```ts
const bee = new Client()
  .useApi("http://127.0.0.1:8787")
  .useCli("/opt/bee/bin/bee-cli");
```

## API

```ts
class Client {
  useCli(command?: string): this; // default "bee-cli"
  useApi(baseUrl?: string): this; // default "http://127.0.0.1:8787"
  version(): Promise<VersionInfo>;
  listTools(): Promise<string[]>;
  listWorkspaces(): Promise<Workspace[]>;
  createWorkspace(name: string, directories: string[]): Promise<Workspace>;
  deleteWorkspace(idOrName: string): Promise<void>;
  listChats(workspace: string): Promise<Chat[]>;
  createChat(workspace: string, title?: string): Promise<Chat>;
  getChat(chatId: string): Promise<Chat>;
  deleteChat(chatId: string): Promise<void>;
  sendMessage(chatId: string, prompt: string, options?: MessageOptions): Promise<MessageResult>;
  streamMessage(chatId: string, prompt: string, onEvent: (event: StreamEvent) => void): Promise<void>;
  importConversation(chatId: string, content: string | Uint8Array, format?: string): Promise<ConversationImportResult>;
  usage(): Promise<UsageSummary>;
  setCompactionModel(provider: string, model: string): Promise<CompactionModel>;
  resetCompactionModel(): Promise<CompactionModel>;
  listPrompts(): Promise<PromptSummary[]>;
  getPrompt(key: string): Promise<Prompt>;
  createPrompt(key: string, prompt: string, label?: string): Promise<Prompt>;
  updatePrompt(key: string, prompt: string, label?: string): Promise<Prompt>;
  deletePrompt(key: string): Promise<void>;
  checkUpdate(): Promise<UpdateInfo>;
  update(onProgress?: (progress: UpdateProgress) => void): Promise<UpdateResult>;
}
```

The read-only `backend`, `command` and `baseUrl` getters expose the active
transport.

### Streaming

`streamMessage` consumes the `bee.stream` v1 NDJSON protocol from either backend.
Every event is delivered as `{ type, data }`, where `data` is the complete
protocol object (`data.type` is also present):

```ts
await bee.streamMessage(chat.id, "Explain the failing test.", (event) => {
  switch (event.type) {
    case "message_delta":
      process.stdout.write(String(event.data.text ?? ""));
      break;
    case "tool_start":
      console.error("tool:", event.data.tool);
      break;
    case "done":
      console.error("\ndone:", event.data.usage);
      break;
  }
});
```

`sendMessage` is the non-streaming convenience form. It waits for the turn and
returns the concatenated assistant text plus every observed event:

```ts
const result = await bee.sendMessage(chat.id, "Hello");
console.log(result.chat_id, result.text, result.events.length);
```

### Updates

`checkUpdate` delegates to the selected backend (`bee-cli --check-update --json`
or `GET /v1/update`). An update is available when the frontend version or the
agent version differs from the published one:

```ts
const info = await bee.checkUpdate();
if (info.available) {
  console.log(`${info.current_version} -> ${info.latest_version}`);
  console.log(`download: ${info.download_url}`);
}

const result = await bee.update((progress) => {
  console.log(progress.phase, progress.received, progress.total);
});
// { updated: true, restart_required: false, version: "0.9.0" }
```

### Prompts

Prompt keys are unique identifiers: 1-50 characters using letters, digits, `-`
or `_`, starting with a letter or digit. Keys are case-sensitive and never
contain spaces. `listPrompts` returns summaries without prompt bodies;
`getPrompt`, `createPrompt` and `updatePrompt` return the full body, and
`deletePrompt` returns no value.

```ts
const prompts = await bee.listPrompts();
const current = await bee.getPrompt(prompts[0].key);

const created = await bee.createPrompt("review", "Review this diff.", "Review");
const updated = await bee.updatePrompt("review", "Review the staged diff.");
await bee.deletePrompt("review");
```

`createPrompt` and `updatePrompt` omit the `label` field (and the CLI
`--prompt-label` flag) when it is empty. Updating an existing prompt keeps its
protection flag and label when `label` is omitted or empty, and creating a
prompt never creates a protected one.

Protected prompts (`is_protected: true`) remain readable through the CLI, the
API and this SDK, but create, update and delete requests for them are rejected
(API `403`, CLI error). Only the GUI can edit or reset protected prompts.
Built-in prompts cannot be deleted, and a missing prompt is an error for
`getPrompt`, `updatePrompt` and `deletePrompt` — never an implicit create.

## Types

All payload properties use the cross-SDK snake_case contract. Method parameters
are idiomatic TypeScript camelCase.

```ts
interface VersionInfo {
  frontend: "bee" | "bee-cli" | "bee-api";
  version: string;
  agent_version: string;
  backend: "cli" | "api";
}

interface Workspace {
  id: string;
  name: string;
  directories: string[];
}

interface Chat {
  id: string;
  workspace_id: string;
  title: string;
}

interface MessageOptions {
  provider?: string;
  model?: string;
  yes?: boolean; // approve dangerous tools, CLI --yes
  images?: string[]; // image paths, CLI --image
}

interface MessageResult {
  chat_id: string;
  text: string;
  events: StreamEvent[];
}

interface ConversationImportResult {
  chat_id: string;
  format: string;
  imported: number;
  skipped: number;
}

interface CompactionModel {
  provider: string;
  model: string;
}

interface UsageModel {
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
}

interface UsageDay {
  date: string;
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  models: Record<string, UsageModel>;
}

interface UsageSummary {
  tokens: number;
  cost: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  models: string[];
  days: UsageDay[];
}

interface StreamEvent {
  type: string;
  data: StreamEventData; // complete bee.stream v1 object
}

interface UpdateInfo {
  available: boolean;
  frontend: "bee" | "bee-cli" | "bee-api";
  current_version: string;
  latest_version: string;
  current_agent_version: string;
  latest_agent_version: string;
  download_url?: string;
}

interface UpdateProgress {
  phase: "downloading" | "installing";
  received: number;
  total?: number;
}

interface UpdateResult {
  updated: boolean;
  restart_required: boolean;
  version: string;
  message?: string;
}

interface PromptSummary {
  key: string;
  label: string;
  is_protected: boolean;
  builtin: boolean;
  updated_at: string;
}

interface Prompt {
  key: string;
  label: string;
  prompt: string;
  is_protected: boolean;
  builtin: boolean;
  updated_at: string;
}
```

`Workspace`, `Chat` and `VersionInfo` are normalized across backends. CLI mode
maps the fields it has: workspace ids fall back to the workspace name, and
`Chat.workspace_id` uses the workspace reference returned by the CLI.

## Errors

The SDK throws two typed error classes:

```ts
import { BeeApiError, BeeCliError } from "@codingwithbee/sdk";

try {
  await bee.getChat("missing");
} catch (error) {
  if (error instanceof BeeApiError) {
    console.error(error.status, error.code, error.message, error.details);
  }
  if (error instanceof BeeCliError) {
    console.error(error.command, error.exit_code, error.message, error.stderr);
  }
}
```

- `BeeApiError` exposes `status` (HTTP status, `0` for network failures),
  `code`, `message` and optional `details`.
- `BeeCliError` exposes `command` (the full invocation), `exit_code`,
  `message`, optional `code`, `stdout` and `stderr`.

CLI JSON errors (`{"type":"error","code":...,"message":...}`) and API error
payloads (`{"code":...,"message":...,"details":...}`) are normalized into these
classes. A CLI exit code of `-1` means the process could not be started.

## Backend mapping

| SDK operation | CLI (`bee-cli`) | API (`/v1`) |
| --- | --- | --- |
| `version` | `--version` | `GET /v1/version` |
| `listTools` | `--list-tools --json` | `GET /v1/tools` |
| `listWorkspaces` | `--list-workspaces --json` | `GET /v1/workspaces` |
| `createWorkspace` | `--create-workspace DIR0 --name NAME --directory ... --json` | `POST /v1/workspaces` |
| `deleteWorkspace` | `--delete-workspace REF --json` | `DELETE /v1/workspaces/{ref}` |
| `listChats` | `--list-chats --workspace WS --json` | `GET /v1/chats?workspace={ws}` |
| `createChat` | `--create-chat --workspace WS --name TITLE --json` | `POST /v1/chats` |
| `getChat` | `--show-chat ID --json` | `GET /v1/chats/{id}` |
| `deleteChat` | `--delete-chat ID --json` | `DELETE /v1/chats/{id}` |
| `sendMessage` | `--prompt TEXT --chat ID --json` | `POST /v1/chats/{id}/messages` |
| `streamMessage` | `--prompt TEXT --chat ID --json` (NDJSON) | `POST /v1/chats/{id}/messages/stream` (NDJSON) |
| `importConversation` | `--import-conversation <temp file> --chat ... --conversation-format ... --json` | `POST /v1/chats/{id}/import` |
| `usage` | `--usage --json` | `GET /v1/usage` |
| `setCompactionModel` | `--set-compaction-model provider:model --json` | `PUT /v1/settings/compaction-model` |
| `resetCompactionModel` | `--reset-compaction-model --json` | `DELETE /v1/settings/compaction-model` |
| `listPrompts` | `--list-prompts --json` | `GET /v1/prompts` |
| `getPrompt` | `--get-prompt KEY --json` | `GET /v1/prompts/{key}` |
| `createPrompt` | `--create-prompt KEY --prompt-text TEXT [--prompt-label LABEL] --json` | `POST /v1/prompts` |
| `updatePrompt` | `--update-prompt KEY --prompt-text TEXT [--prompt-label LABEL] --json` | `PUT /v1/prompts/{key}` |
| `deletePrompt` | `--delete-prompt KEY --json` | `DELETE /v1/prompts/{key}` |
| `checkUpdate` | `--check-update --json` | `GET /v1/update` |
| `update` | `--update --json` | `POST /v1/update` |

`sendMessage` and `streamMessage` add `--provider`, `--model`, `--yes` and
repeatable `--image` flags in CLI mode. In API mode they map to `provider`,
`model`, `auto_approve` and `images` in the request body.

Prompt mutations omit `--prompt-label` (CLI) and `label` (API body) when the
label is empty. API `POST /v1/prompts` responds with `201` and a direct prompt
object, `PUT /v1/prompts/{key}` with `200` and a direct prompt object, and
`DELETE /v1/prompts/{key}` with `204` and no body. Prompt keys are URL-encoded
in API paths.

## Development

```console
$ npm install
$ npm run typecheck   # TypeScript strict, no emit
$ npm test            # build + node:test (fake CLI and local HTTP server)
$ npm run build       # dist/ with .js, .d.ts and source maps
$ npm run check       # typecheck + tests
```

The test suite uses only Node built-ins (`node:test`, `node:http`,
`node:child_process`) and covers both backends, JSON/NDJSON parsing, exact
CLI/API parameters, update flows and both error classes.

## License

Apache-2.0
