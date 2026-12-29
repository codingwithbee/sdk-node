#!/usr/bin/env node
// Deterministic fake Bee CLI used by the SDK test-suite.
import { appendFileSync, readFileSync } from "node:fs";

const argv = process.argv.slice(2);
const log = process.env.FAKE_CLI_LOG;
if (log) appendFileSync(log, `${JSON.stringify(argv)}\n`);

const has = (flag) => argv.includes(flag);
const option = (flag) => {
  const index = argv.indexOf(flag);
  return index < 0 ? undefined : argv[index + 1];
};
const multi = (flag) => {
  const values = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === flag && argv[index + 1] !== undefined) {
      values.push(argv[index + 1]);
    }
  }
  return values;
};
const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

if (process.env.FAKE_CLI_FAIL === "1") {
  emit({ type: "error", code: "fake_failure", message: "fake CLI failure" });
  process.exit(3);
}

if (has("--version")) {
  if (process.env.FAKE_CLI_VERSION_JSON === "1") {
    emit({ type: "version", version: "0.5.1", agent_version: "0.2.1" });
  } else if (process.env.FAKE_CLI_MALFORMED_VERSION === "1") {
    process.stdout.write("bee-cli unknown build\n");
  } else {
    process.stdout.write("bee-cli 0.5.0 (agent 0.2.0)\n");
  }
  process.exit(0);
}

if (has("--list-tools")) {
  if (process.env.FAKE_CLI_PLAIN_TOOLS === "1") {
    process.stdout.write("git\nread_file\nshell\n");
  } else {
    emit({ type: "tools", tools: ["git", "read_file", "shell"] });
  }
  process.exit(0);
}

if (has("--list-workspaces")) {
  emit({
    type: "workspaces",
    workspaces: [
      {
        name: "demo",
        path: "/tmp/demo",
        directories: ["/tmp/demo", "/tmp/demo-extra"],
        icon: "folder",
      },
      {
        name: "other",
        path: "/tmp/other",
        directories: ["/tmp/other"],
        icon: "folder",
      },
    ],
  });
  process.exit(0);
}

if (has("--create-workspace")) {
  const primary = option("--create-workspace");
  const directories = [primary, ...multi("--directory")];
  emit({
    type: "workspace_created",
    name: option("--name"),
    path: primary,
    directories,
    icon: "folder",
  });
  process.exit(0);
}

if (has("--delete-workspace")) {
  emit({
    type: "workspace_deleted",
    name: option("--delete-workspace"),
    path: `/tmp/${option("--delete-workspace")}`,
  });
  process.exit(0);
}

if (has("--list-chats")) {
  const workspace = option("--workspace");
  emit({
    type: "chats",
    workspace,
    path: `/tmp/${workspace}`,
    chats: [
      {
        id: "chat-1",
        title: "First chat",
        updated_at: "2026-12-05T10:00:00.000Z",
        provider: "openai",
        model: "gpt-5",
      },
      {
        id: "chat-2",
        title: "Second chat",
        updated_at: "2026-12-05T11:00:00.000Z",
        provider: "openai",
        model: "gpt-5",
      },
    ],
  });
  process.exit(0);
}

if (has("--create-chat")) {
  const workspace = option("--workspace");
  emit({
    type: "chat_created",
    id: "chat-new",
    workspace: `/tmp/${workspace}`,
    title: option("--name") || "New chat",
  });
  process.exit(0);
}

if (has("--show-chat")) {
  const id = option("--show-chat");
  emit({
    type: "chat",
    conversation: {
      id,
      project: "/tmp/demo",
      title: "Shown chat",
      created_at: "2026-12-05T09:00:00.000Z",
      updated_at: "2026-12-05T10:00:00.000Z",
      last_provider: "openai",
      last_model: "gpt-5",
      site_id: "",
    },
    messages: [],
    stats: {},
    errors: [],
  });
  process.exit(0);
}

if (has("--delete-chat")) {
  emit({ type: "chat_deleted", id: option("--delete-chat") });
  process.exit(0);
}

if (has("--usage")) {
  emit({
    type: "usage",
    tokens: 150,
    cost: 0.01,
    input_tokens: 100,
    output_tokens: 50,
    cached_input_tokens: 2,
    models: ["fake/fake-model"],
    days: [{
      date: "2026-12-18",
      tokens: 150,
      cost: 0.01,
      input_tokens: 100,
      output_tokens: 50,
      cached_input_tokens: 2,
      models: {
        "fake/fake-model": {
          tokens: 150,
          cost: 0.01,
          input_tokens: 100,
          output_tokens: 50,
          cached_input_tokens: 2,
        },
      },
    }],
  });
  process.exit(0);
}

if (has("--import-conversation")) {
  const path = option("--import-conversation");
  let content = "";
  try {
    content = readFileSync(path, "utf8");
  } catch {
    emit({ type: "error", code: "file_missing", message: "import file missing" });
    process.exit(1);
  }
  emit({
    type: "conversation_imported",
    chat_id: option("--chat"),
    format: option("--conversation-format") || "auto",
    imported: content.length > 0 ? 2 : 0,
    skipped: 0,
  });
  process.exit(0);
}

if (has("--set-compaction-model")) {
  const [provider, model] = (option("--set-compaction-model") || ":").split(":");
  emit({
    type: "compaction_model_updated",
    provider: provider || "",
    model: model || "",
  });
  process.exit(0);
}

if (has("--reset-compaction-model")) {
  emit({ type: "compaction_model_reset", provider: "", model: "" });
  process.exit(0);
}

if (has("--list-prompts")) {
  if (process.env.FAKE_CLI_BAD_PROMPTS === "1") {
    emit({ type: "prompts", prompts: "nope" });
    process.exit(0);
  }
  emit({
    type: "prompts",
    prompts: [
      {
        key: "system",
        label: "System",
        prompt: "hidden system body",
        is_protected: true,
        builtin: true,
        updated_at: "2026-12-18T10:00:00.000Z",
      },
      {
        key: "custom",
        label: "Custom",
        prompt: "hidden custom body",
        is_protected: false,
        builtin: false,
        updated_at: "2026-12-18T11:00:00.000Z",
      },
    ],
  });
  process.exit(0);
}

if (has("--get-prompt")) {
  const key = option("--get-prompt");
  emit({
    type: "prompt",
    key,
    label: key === "system" ? "System" : "Custom",
    prompt: key === "system" ? "You are Bee." : "Custom body",
    is_protected: key === "system",
    builtin: key === "system",
    updated_at: "2026-12-18T12:00:00.000Z",
  });
  process.exit(0);
}

if (
  process.env.FAKE_CLI_PROMPT_PROTECTED === "1" &&
  (has("--create-prompt") || has("--update-prompt") || has("--delete-prompt"))
) {
  const key =
    option("--create-prompt") ??
    option("--update-prompt") ??
    option("--delete-prompt");
  emit({
    type: "error",
    code: "prompt_protected",
    message: `Prompt is protected: ${key}`,
  });
  process.exit(1);
}

if (has("--create-prompt")) {
  emit({
    type: "prompt",
    key: option("--create-prompt"),
    label: option("--prompt-label") ?? "",
    prompt: option("--prompt-text") ?? "",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T13:00:00.000Z",
  });
  process.exit(0);
}

if (has("--update-prompt")) {
  emit({
    type: "prompt",
    key: option("--update-prompt"),
    label: option("--prompt-label") ?? "",
    prompt: option("--prompt-text") ?? "",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T14:00:00.000Z",
  });
  process.exit(0);
}

if (has("--delete-prompt")) {
  emit({ type: "prompt_deleted", key: option("--delete-prompt") });
  process.exit(0);
}

if (has("--prompt")) {
  const chat = option("--chat");
  const provider = option("--provider") || "openai";
  const model = option("--model") || "gpt-5";
  const images = multi("--image");
  let sequence = 0;
  const envelope = (type, extra = {}) => ({
    protocol: "bee.stream",
    version: 1,
    type,
    sequence: sequence++,
    conversation: chat,
    workspace: "/tmp/demo",
    timestamp: "2026-12-05T12:00:00.000Z",
    provider,
    model,
    ...extra,
  });
  emit(envelope("message_delta", { kind: "assistant", role: "assistant", is_tool: false, text: "Hello" }));
  if (process.env.FAKE_CLI_STREAM_ERROR === "1") {
    emit({ type: "error", code: "stream_failure", message: "stream failed" });
    process.exit(1);
  }
  emit(envelope("message_delta", { kind: "assistant", role: "assistant", is_tool: false, text: " world" }));
  emit(
    envelope("tool_start", {
      kind: "tool",
      role: "tool",
      is_tool: true,
      tool: { id: "tool-1", name: "read_file", arguments: "{}" },
    }),
  );
  emit(
    envelope("tool_result", {
      kind: "tool",
      role: "tool",
      is_tool: true,
      tool: { id: "tool-1", name: "read_file", display: "README.md", output: "ok", error: false },
    }),
  );
  emit(
    envelope("usage", {
      kind: "usage",
      is_tool: false,
      usage: {
        input_tokens: 3,
        output_tokens: 2,
        cached_input_tokens: 0,
        cost_usd: 0.0001,
        estimated: false,
        cost_known: true,
      },
    }),
  );
  emit(envelope("done", {
    kind: "done",
    is_tool: false,
    ok: true,
    cancelled: false,
    chat,
    workspace: "/tmp/demo",
    model,
    provider,
    image_count: images.length,
    usage: { input_tokens: 3, output_tokens: 2, cached_input_tokens: 0 },
    cost: { usd: 0.0001, known: true, estimated: false },
    cost_usd: 0.0001,
    cost_known: true,
    cost_estimated: false,
  }));
  process.exit(0);
}

if (has("--check-update")) {
  const agentUpdate = process.env.FAKE_CLI_AGENT_UPDATE === "1";
  const current = process.env.FAKE_CLI_UPDATE_CURRENT === "1";
  const override = process.env.FAKE_CLI_UPDATE_AVAILABLE;
  const computed = current && !agentUpdate ? false : !current || agentUpdate;
  emit({
    type: "update_check",
    available:
      override === "true" ? true : override === "false" ? false : computed,
    frontend: "bee-cli",
    name: "CLI",
    current_version: "0.5.0",
    latest_version: current ? "0.5.0" : "0.6.0",
    current_agent_version: "0.2.0",
    latest_agent_version: agentUpdate ? "0.3.0" : "0.2.0",
    download_url: "https://example.test/dist/linux/CLI/bee-cli",
  });
  process.exit(0);
}

if (has("--update")) {
  if (process.env.FAKE_CLI_UPDATE_STREAM_ERROR === "1") {
    emit({ type: "update_progress", phase: "downloading", received: 5, total: 10 });
    emit({ type: "error", code: "update_failure", message: "update failed" });
    process.exit(1);
  }
  emit({ type: "update_progress", phase: "downloading", received: 50, total: 100 });
  emit({ type: "update_progress", phase: "installing", received: 1, total: 1 });
  if (process.env.FAKE_CLI_UPDATE_NO_RESULT !== "1") {
    emit({
      type: "update",
      updated: true,
      restart_required: false,
      version: "0.6.0",
      message: "",
    });
  }
  process.exit(0);
}

emit({ type: "error", code: "usage", message: `unsupported fake CLI args: ${argv.join(" ")}` });
process.exit(64);
