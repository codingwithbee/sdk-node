import assert from "node:assert/strict";
import test from "node:test";

import { Client, BeeCliError } from "../dist/index.js";
import {
  FAKE_CLI,
  cleanupLog,
  invocationLog,
  readInvocations,
} from "./helpers.js";

function setup(t, env = {}) {
  const log = invocationLog();
  const previous = new Map();
  for (const [key, value] of Object.entries({ FAKE_CLI_LOG: log, ...env })) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  const client = new Client().useCli(FAKE_CLI);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    cleanupLog(log);
  });
  return { client, log };
}

test("CLI version parses the human output", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.version(), {
    frontend: "bee-cli",
    version: "0.5.0",
    agent_version: "0.2.0",
    backend: "cli",
  });
  assert.deepEqual(readInvocations(log), [["--version"]]);
});

test("CLI version also accepts JSON output", async (t) => {
  const { client } = setup(t, { FAKE_CLI_VERSION_JSON: "1" });
  assert.deepEqual(await client.version(), {
    frontend: "bee-cli",
    version: "0.5.1",
    agent_version: "0.2.1",
    backend: "cli",
  });
});

test("CLI version rejects malformed output", async (t) => {
  const { client } = setup(t, { FAKE_CLI_MALFORMED_VERSION: "1" });
  await assert.rejects(client.version(), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.match(error.message, /Could not parse the version output/);
    assert.equal(error.exit_code, 0);
    return true;
  });
});

test("CLI listTools parses JSON and passes --json", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.listTools(), ["git", "read_file", "shell"]);
  assert.deepEqual(readInvocations(log), [["--list-tools", "--json"]]);
});

test("CLI listTools falls back to plain newline output", async (t) => {
  const { client } = setup(t, { FAKE_CLI_PLAIN_TOOLS: "1" });
  assert.deepEqual(await client.listTools(), ["git", "read_file", "shell"]);
});

test("CLI listWorkspaces maps names to ids when the CLI has no ids", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.listWorkspaces(), [
    {
      id: "demo",
      name: "demo",
      directories: ["/tmp/demo", "/tmp/demo-extra"],
    },
    { id: "other", name: "other", directories: ["/tmp/other"] },
  ]);
  assert.deepEqual(readInvocations(log), [["--list-workspaces", "--json"]]);
});

test("CLI createWorkspace passes every directory and maps the result", async (t) => {
  const { client, log } = setup(t);
  const workspace = await client.createWorkspace("Demo", [
    "/tmp/a",
    "/tmp/b",
    "/tmp/c",
  ]);
  assert.deepEqual(workspace, {
    id: "Demo",
    name: "Demo",
    directories: ["/tmp/a", "/tmp/b", "/tmp/c"],
  });
  assert.deepEqual(readInvocations(log), [
    [
      "--create-workspace",
      "/tmp/a",
      "--name",
      "Demo",
      "--directory",
      "/tmp/b",
      "--directory",
      "/tmp/c",
      "--json",
    ],
  ]);
});

test("CLI deleteWorkspace passes the reference", async (t) => {
  const { client, log } = setup(t);
  assert.equal(await client.deleteWorkspace("demo"), undefined);
  assert.deepEqual(readInvocations(log), [
    ["--delete-workspace", "demo", "--json"],
  ]);
});

test("CLI listChats maps chats and the workspace fallback", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.listChats("demo"), [
    { id: "chat-1", workspace_id: "demo", title: "First chat" },
    { id: "chat-2", workspace_id: "demo", title: "Second chat" },
  ]);
  assert.deepEqual(readInvocations(log), [
    ["--list-chats", "--workspace", "demo", "--json"],
  ]);
});

test("CLI createChat passes the title and maps the workspace path", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.createChat("demo", "Planning"), {
    id: "chat-new",
    workspace_id: "/tmp/demo",
    title: "Planning",
  });
  assert.deepEqual(readInvocations(log), [
    ["--create-chat", "--workspace", "demo", "--name", "Planning", "--json"],
  ]);
});

test("CLI createChat uses the default title", async (t) => {
  const { client, log } = setup(t);
  const chat = await client.createChat("demo");
  assert.equal(chat.id, "chat-new");
  assert.equal(chat.title, "New chat");
  assert.deepEqual(readInvocations(log), [
    ["--create-chat", "--workspace", "demo", "--name", "", "--json"],
  ]);
});

test("CLI getChat unwraps the conversation object", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.getChat("chat-9"), {
    id: "chat-9",
    workspace_id: "/tmp/demo",
    title: "Shown chat",
  });
  assert.deepEqual(readInvocations(log), [
    ["--show-chat", "chat-9", "--json"],
  ]);
});

test("CLI deleteChat passes the id", async (t) => {
  const { client, log } = setup(t);
  assert.equal(await client.deleteChat("chat-9"), undefined);
  assert.deepEqual(readInvocations(log), [
    ["--delete-chat", "chat-9", "--json"],
  ]);
});

test("CLI sendMessage aggregates text, events and every option", async (t) => {
  const { client, log } = setup(t);
  const result = await client.sendMessage("chat-1", "Explain", {
    provider: "anthropic",
    model: "claude-sonnet",
    yes: true,
    images: ["/tmp/a.png", "/tmp/b.png"],
  });
  assert.equal(result.chat_id, "chat-1");
  assert.equal(result.text, "Hello world");
  assert.deepEqual(
    result.events.map((event) => event.type),
    [
      "message_delta",
      "message_delta",
      "tool_start",
      "tool_result",
      "usage",
      "done",
    ],
  );
  assert.equal(result.events[0].data.type, "message_delta");
  assert.equal(result.events[0].data.text, "Hello");
  assert.deepEqual(result.events[5].data.usage, {
    input_tokens: 3,
    output_tokens: 2,
    cached_input_tokens: 0,
  });
  assert.deepEqual(readInvocations(log), [
    [
      "--prompt",
      "Explain",
      "--chat",
      "chat-1",
      "--provider",
      "anthropic",
      "--model",
      "claude-sonnet",
      "--yes",
      "--image",
      "/tmp/a.png",
      "--image",
      "/tmp/b.png",
      "--json",
    ],
  ]);
});

test("CLI streamMessage emits every event in order", async (t) => {
  const { client, log } = setup(t);
  const events = [];
  await client.streamMessage("chat-1", "Stream please", (event) => {
    events.push(event);
  });
  assert.deepEqual(
    events.map((event) => event.type),
    [
      "message_delta",
      "message_delta",
      "tool_start",
      "tool_result",
      "usage",
      "done",
    ],
  );
  assert.equal(events[0].data.workspace, "/tmp/demo");
  assert.equal(events.at(-1)?.data.ok, true);
  assert.deepEqual(readInvocations(log), [
    ["--prompt", "Stream please", "--chat", "chat-1", "--json"],
  ]);
});

test("CLI errors become BeeCliError with the exit code and code", async (t) => {
  const { client } = setup(t, { FAKE_CLI_FAIL: "1" });
  await assert.rejects(client.listTools(), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.equal(error.exit_code, 3);
    assert.equal(error.code, "fake_failure");
    assert.match(error.message, /fake CLI failure/);
    assert.match(error.command, /--list-tools/);
    return true;
  });
});

test("CLI stream errors reject after delivering prior events", async (t) => {
  const { client } = setup(t, { FAKE_CLI_STREAM_ERROR: "1" });
  const events = [];
  await assert.rejects(
    client.streamMessage("chat-1", "fail", (event) => events.push(event)),
    (error) => {
      assert.ok(error instanceof BeeCliError);
      assert.equal(error.exit_code, 1);
      assert.equal(error.code, "stream_failure");
      return true;
    },
  );
  assert.deepEqual(
    events.map((event) => event.type),
    ["message_delta", "error"],
  );
});

test("CLI checkUpdate normalizes availability and download URL", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.checkUpdate(), {
    available: true,
    frontend: "bee-cli",
    current_version: "0.5.0",
    latest_version: "0.6.0",
    current_agent_version: "0.2.0",
    latest_agent_version: "0.2.0",
    download_url: "https://example.test/dist/linux/CLI/bee-cli",
  });
  assert.deepEqual(readInvocations(log), [
    ["--check-update", "--json"],
  ]);
});

test("CLI checkUpdate reports an agent-only difference", async (t) => {
  const { client } = setup(t, {
    FAKE_CLI_AGENT_UPDATE: "1",
    FAKE_CLI_UPDATE_AVAILABLE: "false",
  });
  const info = await client.checkUpdate();
  assert.equal(info.available, true);
  assert.equal(info.current_version, "0.5.0");
  assert.equal(info.latest_version, "0.6.0");
  assert.equal(info.latest_agent_version, "0.3.0");
});

test("CLI checkUpdate reports no update when versions match", async (t) => {
  const { client } = setup(t, { FAKE_CLI_UPDATE_CURRENT: "1" });
  const info = await client.checkUpdate();
  assert.equal(info.available, false);
  assert.equal(info.latest_version, info.current_version);
});

test("CLI update streams progress and returns the result", async (t) => {
  const { client, log } = setup(t);
  const progress = [];
  const result = await client.update((entry) => progress.push(entry));
  assert.deepEqual(progress, [
    { phase: "downloading", received: 50, total: 100 },
    { phase: "installing", received: 1, total: 1 },
  ]);
  assert.deepEqual(result, {
    updated: true,
    restart_required: false,
    version: "0.6.0",
    message: "",
  });
  assert.deepEqual(readInvocations(log), [["--update", "--json"]]);
});

test("CLI update surfaces process failures", async (t) => {
  const { client } = setup(t, { FAKE_CLI_UPDATE_STREAM_ERROR: "1" });
  await assert.rejects(client.update(), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.equal(error.exit_code, 1);
    assert.equal(error.code, "update_failure");
    return true;
  });
});

test("CLI update rejects a stream without a final result", async (t) => {
  const { client } = setup(t, { FAKE_CLI_UPDATE_NO_RESULT: "1" });
  await assert.rejects(client.update(), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.match(error.message, /did not return an update result/);
    return true;
  });
});

test("CLI usage maps the JSON summary", async (t) => {
  const { client, log } = setup(t);
  const usage = await client.usage();
  assert.equal(usage.tokens, 150);
  assert.equal(usage.input_tokens, 100);
  assert.equal(usage.output_tokens, 50);
  assert.equal(usage.cached_input_tokens, 2);
  assert.equal(usage.days[0].models["fake/fake-model"].input_tokens, 100);
  assert.deepEqual(readInvocations(log), [["--usage", "--json"]]);
});

test("CLI import writes a temporary file and cleans it up", async (t) => {
  const { client, log } = setup(t);
  const result = await client.importConversation("chat-1", "hello", "generic");
  assert.deepEqual(result, {
    chat_id: "chat-1",
    format: "generic",
    imported: 2,
    skipped: 0,
  });
  const [args] = readInvocations(log);
  assert.equal(args[0], "--import-conversation");
  assert.equal(args[2], "--chat");
  assert.equal(args[3], "chat-1");
  assert.equal(args[4], "--conversation-format");
  assert.equal(args[5], "generic");
  assert.equal(args[6], "--json");
});

test("CLI compaction model set and reset", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.setCompactionModel("deepseek", "deepseek-flash"), {
    provider: "deepseek",
    model: "deepseek-flash",
  });
  assert.deepEqual(readInvocations(log), [
    ["--set-compaction-model", "deepseek:deepseek-flash", "--json"],
  ]);
  assert.deepEqual(await client.resetCompactionModel(), { provider: "", model: "" });
  assert.deepEqual(readInvocations(log), [
    ["--set-compaction-model", "deepseek:deepseek-flash", "--json"],
    ["--reset-compaction-model", "--json"],
  ]);
});

test("CLI listPrompts parses summaries and passes --json", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.listPrompts(), [
    {
      key: "system",
      label: "System",
      is_protected: true,
      builtin: true,
      updated_at: "2026-12-18T10:00:00.000Z",
    },
    {
      key: "custom",
      label: "Custom",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T11:00:00.000Z",
    },
  ]);
  assert.deepEqual(readInvocations(log), [["--list-prompts", "--json"]]);
});

test("CLI getPrompt parses the full prompt", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.getPrompt("system"), {
    key: "system",
    label: "System",
    prompt: "You are Bee.",
    is_protected: true,
    builtin: true,
    updated_at: "2026-12-18T12:00:00.000Z",
  });
  assert.deepEqual(readInvocations(log), [
    ["--get-prompt", "system", "--json"],
  ]);
});

test("CLI createPrompt passes key, text and optional label", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.createPrompt("custom", "Hello", "Mine"), {
    key: "custom",
    label: "Mine",
    prompt: "Hello",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T13:00:00.000Z",
  });
  assert.deepEqual(readInvocations(log), [
    [
      "--create-prompt",
      "custom",
      "--prompt-text",
      "Hello",
      "--prompt-label",
      "Mine",
      "--json",
    ],
  ]);
});

test("CLI createPrompt omits an empty label", async (t) => {
  const { client, log } = setup(t);
  const prompt = await client.createPrompt("custom", "Hello");
  assert.equal(prompt.label, "");
  assert.deepEqual(readInvocations(log), [
    ["--create-prompt", "custom", "--prompt-text", "Hello", "--json"],
  ]);
});

test("CLI updatePrompt passes key, text and optional label", async (t) => {
  const { client, log } = setup(t);
  assert.deepEqual(await client.updatePrompt("custom", "Updated", "New label"), {
    key: "custom",
    label: "New label",
    prompt: "Updated",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T14:00:00.000Z",
  });
  assert.deepEqual(readInvocations(log), [
    [
      "--update-prompt",
      "custom",
      "--prompt-text",
      "Updated",
      "--prompt-label",
      "New label",
      "--json",
    ],
  ]);
});

test("CLI updatePrompt omits an empty label", async (t) => {
  const { client, log } = setup(t);
  await client.updatePrompt("custom", "Updated");
  assert.deepEqual(readInvocations(log), [
    ["--update-prompt", "custom", "--prompt-text", "Updated", "--json"],
  ]);
});

test("CLI deletePrompt passes the key and returns no value", async (t) => {
  const { client, log } = setup(t);
  assert.equal(await client.deletePrompt("custom"), undefined);
  assert.deepEqual(readInvocations(log), [
    ["--delete-prompt", "custom", "--json"],
  ]);
});

test("CLI protected prompts stay readable but mutations fail", async (t) => {
  const { client } = setup(t, { FAKE_CLI_PROMPT_PROTECTED: "1" });
  await assert.rejects(client.updatePrompt("system", "Hijacked"), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.equal(error.exit_code, 1);
    assert.equal(error.code, "prompt_protected");
    assert.match(error.message, /Prompt is protected: system/);
    assert.match(error.command, /--update-prompt/);
    return true;
  });
  const prompt = await client.getPrompt("system");
  assert.equal(prompt.is_protected, true);
  assert.equal(prompt.prompt, "You are Bee.");
});

test("CLI listPrompts rejects a missing prompts array", async (t) => {
  const { client } = setup(t, { FAKE_CLI_BAD_PROMPTS: "1" });
  await assert.rejects(client.listPrompts(), (error) => {
    assert.ok(error instanceof BeeCliError);
    assert.match(error.message, /expected prompts array/);
    return true;
  });
});
