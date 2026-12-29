import assert from "node:assert/strict";
import test from "node:test";

import { Client, BeeApiError } from "../dist/index.js";
import { sendJson, sendNdjson, startServer } from "./helpers.js";

async function setupApi(t, handler) {
  const server = await startServer(handler);
  t.after(() => server.close());
  const client = new Client().useApi(server.url);
  return { client, server };
}

test("API version maps /v1/version", async (t) => {
  const { client, server } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/version");
    sendJson(response, 200, {
      api_version: "0.1.0",
      agent_version: "0.2.0",
      api_path_version: "v1",
      supported_api_versions: ["v1"],
    });
  });
  assert.deepEqual(await client.version(), {
    frontend: "bee-api",
    version: "0.1.0",
    agent_version: "0.2.0",
    backend: "api",
  });
  assert.equal(server.requests.length, 1);
});

test("API version rejects an incomplete payload", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, { api_version: "0.1.0" });
  });
  await assert.rejects(client.version(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.code, "invalid_response");
    return true;
  });
});

test("API listTools maps /v1/tools", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/tools");
    sendJson(response, 200, { tools: ["read_file", "shell"] });
  });
  assert.deepEqual(await client.listTools(), ["read_file", "shell"]);
});

test("API listWorkspaces maps workspace objects", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, {
      workspaces: [
        {
          id: "ws-1",
          name: "Demo",
          path: "/tmp/demo",
          directories: ["/tmp/demo", "/tmp/extra"],
          icon: "folder",
          created_at: "2026-12-05T09:00:00.000Z",
          updated_at: "2026-12-05T10:00:00.000Z",
        },
      ],
    });
  });
  assert.deepEqual(await client.listWorkspaces(), [
    { id: "ws-1", name: "Demo", directories: ["/tmp/demo", "/tmp/extra"] },
  ]);
});

test("API createWorkspace posts {name,path,directories} and maps the response", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/workspaces");
    assert.equal(request.headers["content-type"], "application/json");
    assert.deepEqual(request.body, {
      name: "Demo",
      path: "/tmp/a",
      directories: ["/tmp/b"],
    });
    sendJson(response, 201, {
      id: "ws-2",
      name: "Demo",
      path: "/tmp/a",
      directories: ["/tmp/a", "/tmp/b"],
      icon: "folder",
      created_at: "2026-12-05T10:00:00.000Z",
      updated_at: "2026-12-05T10:00:00.000Z",
    });
  });
  assert.deepEqual(await client.createWorkspace("Demo", ["/tmp/a", "/tmp/b"]), {
    id: "ws-2",
    name: "Demo",
    directories: ["/tmp/a", "/tmp/b"],
  });
});

test("API deleteWorkspace DELETEs the encoded id", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "DELETE");
    assert.equal(request.path, "/v1/workspaces/demo%20name");
    response.writeHead(204);
    response.end();
  });
  assert.equal(await client.deleteWorkspace("demo name"), undefined);
});

test("API listChats uses the workspace query route", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/chats");
    assert.equal(request.query.get("workspace"), "demo");
    sendJson(response, 200, {
      workspace: { id: "ws-1", name: "demo", path: "/tmp/demo", directories: [] },
      workspace_id: "ws-1",
      path: "/tmp/demo",
      chats: [
        { id: "chat-1", workspace_id: "ws-1", title: "First" },
        { id: "chat-2", title: "Second" },
      ],
    });
  });
  assert.deepEqual(await client.listChats("demo"), [
    { id: "chat-1", workspace_id: "ws-1", title: "First" },
    { id: "chat-2", workspace_id: "ws-1", title: "Second" },
  ]);
});

test("API createChat posts workspace and title", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/chats");
    assert.deepEqual(request.body, {
      workspace: "ws-1",
      title: "Planning",
    });
    sendJson(response, 201, {
      id: "chat-3",
      workspace_id: "ws-1",
      title: "Planning",
    });
  });
  assert.deepEqual(await client.createChat("ws-1", "Planning"), {
    id: "chat-3",
    workspace_id: "ws-1",
    title: "Planning",
  });
});

test("API createChat omits an empty title", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.deepEqual(request.body, { workspace: "ws-1" });
    sendJson(response, 201, {
      id: "chat-4",
      workspace_id: "ws-1",
      title: "New chat",
    });
  });
  const chat = await client.createChat("ws-1");
  assert.equal(chat.title, "New chat");
});

test("API getChat unwraps a ChatDetail response", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/chats/chat%2F1");
    sendJson(response, 200, {
      conversation: {
        id: "chat/1",
        workspace_id: "ws-1",
        title: "Detailed",
      },
      workspace: { id: "ws-1", name: "demo", path: "/tmp/demo", directories: [] },
      messages: [],
      stats: {},
      errors: [],
      context_window: 1000,
      provider: "openai",
      model: "gpt-5",
    });
  });
  assert.deepEqual(await client.getChat("chat/1"), {
    id: "chat/1",
    workspace_id: "ws-1",
    title: "Detailed",
  });
});

test("API deleteChat DELETEs the encoded id", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "DELETE");
    assert.equal(request.path, "/v1/chats/chat%2F1");
    response.writeHead(204);
    response.end();
  });
  assert.equal(await client.deleteChat("chat/1"), undefined);
});

test("API sendMessage maps options and the response", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/chats/chat-1/messages");
    assert.deepEqual(request.body, {
      text: "Explain",
      images: ["/tmp/a.png"],
      provider: "anthropic",
      model: "claude",
      auto_approve: true,
    });
    sendJson(response, 200, {
      chat: "chat-1",
      provider: "anthropic",
      model: "claude",
      ok: true,
      cancelled: false,
      text: "The answer",
      error: "",
      image_count: 1,
      usage: {
        input_tokens: 3,
        output_tokens: 2,
        cached_input_tokens: 0,
        cost_usd: 0.0001,
        cost_known: true,
        cost_estimated: false,
      },
      cost: { usd: 0.0001, known: true, estimated: false },
    });
  });
  assert.deepEqual(
    await client.sendMessage("chat-1", "Explain", {
      provider: "anthropic",
      model: "claude",
      yes: true,
      images: ["/tmp/a.png"],
    }),
    { chat_id: "chat-1", text: "The answer", events: [] },
  );
});

test("API streamMessage consumes NDJSON bee.stream events", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/chats/chat-1/messages/stream");
    assert.match(request.headers.accept, /application\/x-ndjson/);
    assert.deepEqual(request.body, { text: "Stream" });
    sendNdjson(response, [
      {
        protocol: "bee.stream",
        version: 1,
        type: "message_delta",
        sequence: 0,
        conversation: "chat-1",
        workspace: "/tmp/demo",
        timestamp: "2026-12-05T12:00:00.000Z",
        provider: "openai",
        model: "gpt-5",
        text: "Hi",
      },
      {
        protocol: "bee.stream",
        version: 1,
        type: "done",
        sequence: 1,
        conversation: "chat-1",
        workspace: "/tmp/demo",
        timestamp: "2026-12-05T12:00:01.000Z",
        provider: "openai",
        model: "gpt-5",
        ok: true,
      },
    ]);
  });
  const events = [];
  await client.streamMessage("chat-1", "Stream", (event) => events.push(event));
  assert.deepEqual(
    events.map((event) => event.type),
    ["message_delta", "done"],
  );
  assert.equal(events[0].data.text, "Hi");
  assert.equal(events[1].data.ok, true);
});

test("API stream errors become BeeApiError", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 422, {
      code: "send_failed",
      message: "The run failed.",
      details: { chat: "chat-1" },
    });
  });
  await assert.rejects(
    client.streamMessage("chat-1", "nope", () => {}),
    (error) => {
      assert.ok(error instanceof BeeApiError);
      assert.equal(error.status, 422);
      assert.equal(error.code, "send_failed");
      assert.equal(error.message, "The run failed.");
      assert.deepEqual(error.details, { chat: "chat-1" });
      return true;
    },
  );
});

test("API errors expose status, code and message", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 404, {
      code: "chat_not_found",
      message: "Chat not found: missing",
      details: { chat: "missing" },
    });
  });
  await assert.rejects(client.getChat("missing"), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.status, 404);
    assert.equal(error.code, "chat_not_found");
    assert.equal(error.message, "Chat not found: missing");
    assert.deepEqual(error.details, { chat: "missing" });
    return true;
  });
});

test("API network failures use status 0 and network_error", async () => {
  const client = new Client().useApi("http://127.0.0.1:1");
  await assert.rejects(client.version(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.status, 0);
    assert.equal(error.code, "network_error");
    assert.match(error.message, /Could not reach/);
    return true;
  });
});

test("API checkUpdate maps /v1/update and computes availability", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/update");
    sendJson(response, 200, {
      available: false,
      frontend: "bee-api",
      name: "API",
      current_version: "0.1.0",
      latest_version: "0.2.0",
      current_agent_version: "0.2.0",
      latest_agent_version: "0.2.0",
      download_url: "https://example.test/bee-api",
    });
  });
  assert.deepEqual(await client.checkUpdate(), {
    available: true,
    frontend: "bee-api",
    current_version: "0.1.0",
    latest_version: "0.2.0",
    current_agent_version: "0.2.0",
    latest_agent_version: "0.2.0",
    download_url: "https://example.test/bee-api",
  });
});

test("API checkUpdate reports no update when versions match", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, {
      available: false,
      frontend: "bee-api",
      current_version: "0.1.0",
      latest_version: "0.1.0",
      current_agent_version: "0.2.0",
      latest_agent_version: "0.2.0",
    });
  });
  const info = await client.checkUpdate();
  assert.equal(info.available, false);
  assert.equal(info.download_url, undefined);
});

test("API update posts to /v1/update and maps JSON", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/update");
    sendJson(response, 200, {
      updated: true,
      restart_required: true,
      version: "0.2.0",
      message: "",
    });
  });
  assert.deepEqual(await client.update(), {
    updated: true,
    restart_required: true,
    version: "0.2.0",
    message: "",
  });
});

test("API update consumes NDJSON progress", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendNdjson(response, [
      {
        type: "update_progress",
        phase: "downloading",
        received: 10,
        total: 20,
      },
      {
        type: "update_progress",
        phase: "installing",
        received: 20,
        total: 20,
      },
      {
        type: "update",
        updated: true,
        restart_required: false,
        version: "0.2.0",
      },
    ]);
  });
  const progress = [];
  const result = await client.update((entry) => progress.push(entry));
  assert.deepEqual(progress, [
    { phase: "downloading", received: 10, total: 20 },
    { phase: "installing", received: 20, total: 20 },
  ]);
  assert.equal(result.updated, true);
  assert.equal(result.version, "0.2.0");
});

test("API update surfaces HTTP errors", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 500, {
      code: "update_failed",
      message: "Could not install the update.",
    });
  });
  await assert.rejects(client.update(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.status, 500);
    assert.equal(error.code, "update_failed");
    return true;
  });
});

test("API malformed success responses are rejected", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end("this is not json");
  });
  await assert.rejects(client.version(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.code, "invalid_json");
    assert.equal(error.status, 200);
    return true;
  });
});

test("API invalid tool payloads are rejected", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, { tools: "nope" });
  });
  await assert.rejects(client.listTools(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.code, "invalid_response");
    assert.match(error.message, /tools array/);
    return true;
  });
});

test("API base URLs tolerate a trailing slash", async (t) => {
  const { server } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, {
      api_version: "0.1.0",
      agent_version: "0.2.0",
    });
  });
  const client = new Client().useApi(`${server.url}/`);
  assert.equal(client.baseUrl, server.url);
  assert.equal((await client.version()).version, "0.1.0");
});

test("API usage maps the shared ledger", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/usage");
    sendJson(response, 200, {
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
  });
  const usage = await client.usage();
  assert.equal(usage.tokens, 150);
  assert.equal(usage.input_tokens, 100);
  assert.equal(usage.output_tokens, 50);
  assert.equal(usage.cached_input_tokens, 2);
  assert.equal(usage.days[0].models["fake/fake-model"].input_tokens, 100);
});

test("API import sends base64 content and parses the result", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/chats/chat-1/import");
    assert.equal(request.body.format, "opencode");
    assert.equal(
      Buffer.from(request.body.content_base64, "base64").toString("utf8"),
      '{"messages":[]}',
    );
    sendJson(response, 200, {
      chat_id: "chat-1",
      format: "opencode",
      imported: 2,
      skipped: 1,
    });
  });
  assert.deepEqual(
    await client.importConversation("chat-1", '{"messages":[]}', "opencode"),
    { chat_id: "chat-1", format: "opencode", imported: 2, skipped: 1 },
  );
});

test("API compaction model PUT and DELETE", async (t) => {
  const { client, server } = await setupApi(t, (request, response) => {
    if (request.method === "PUT") {
      assert.equal(request.path, "/v1/settings/compaction-model");
      assert.deepEqual(request.body, { provider: "deepseek", model: "deepseek-flash" });
      sendJson(response, 200, { compaction_provider: "deepseek", compaction_model: "deepseek-flash" });
      return;
    }
    assert.equal(request.method, "DELETE");
    assert.equal(request.path, "/v1/settings/compaction-model");
    sendJson(response, 200, { compaction_provider: "", compaction_model: "" });
  });
  assert.deepEqual(await client.setCompactionModel("deepseek", "deepseek-flash"), {
    provider: "deepseek",
    model: "deepseek-flash",
  });
  assert.deepEqual(await client.resetCompactionModel(), { provider: "", model: "" });
  assert.equal(server.requests.length, 2);
});

test("API listPrompts maps summaries and drops prompt bodies", async (t) => {
  const { client, server } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/prompts");
    sendJson(response, 200, {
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
          label: "",
          prompt: "hidden custom body",
          is_protected: false,
          builtin: false,
          updated_at: "2026-12-18T11:00:00.000Z",
        },
      ],
    });
  });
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
      label: "",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T11:00:00.000Z",
    },
  ]);
  assert.equal(server.requests.length, 1);
});

test("API getPrompt parses the full prompt", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.path, "/v1/prompts/system");
    sendJson(response, 200, {
      key: "system",
      label: "System",
      prompt: "You are Bee.",
      is_protected: true,
      builtin: true,
      updated_at: "2026-12-18T12:00:00.000Z",
    });
  });
  assert.deepEqual(await client.getPrompt("system"), {
    key: "system",
    label: "System",
    prompt: "You are Bee.",
    is_protected: true,
    builtin: true,
    updated_at: "2026-12-18T12:00:00.000Z",
  });
});

test("API prompt routes encode the key", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.path, "/v1/prompts/team%20review");
    sendJson(response, 200, {
      key: "team review",
      label: "",
      prompt: "Body",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T12:00:00.000Z",
    });
  });
  assert.equal((await client.getPrompt("team review")).prompt, "Body");
});

test("API createPrompt posts key, prompt and label and accepts 201", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/v1/prompts");
    assert.deepEqual(request.body, {
      key: "custom",
      prompt: "Hello",
      label: "Mine",
    });
    sendJson(response, 201, {
      key: "custom",
      label: "Mine",
      prompt: "Hello",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T13:00:00.000Z",
    });
  });
  assert.deepEqual(await client.createPrompt("custom", "Hello", "Mine"), {
    key: "custom",
    label: "Mine",
    prompt: "Hello",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T13:00:00.000Z",
  });
});

test("API createPrompt omits an empty label", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.deepEqual(request.body, { key: "custom", prompt: "Hello" });
    sendJson(response, 201, {
      key: "custom",
      label: "",
      prompt: "Hello",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T13:00:00.000Z",
    });
  });
  assert.equal((await client.createPrompt("custom", "Hello")).label, "");
});

test("API updatePrompt PUTs prompt and label", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "PUT");
    assert.equal(request.path, "/v1/prompts/custom");
    assert.deepEqual(request.body, { prompt: "Updated", label: "New label" });
    sendJson(response, 200, {
      key: "custom",
      label: "New label",
      prompt: "Updated",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T14:00:00.000Z",
    });
  });
  assert.deepEqual(await client.updatePrompt("custom", "Updated", "New label"), {
    key: "custom",
    label: "New label",
    prompt: "Updated",
    is_protected: false,
    builtin: false,
    updated_at: "2026-12-18T14:00:00.000Z",
  });
});

test("API updatePrompt omits an empty label", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "PUT");
    assert.equal(request.path, "/v1/prompts/custom");
    assert.deepEqual(request.body, { prompt: "Updated" });
    sendJson(response, 200, {
      key: "custom",
      label: "Kept label",
      prompt: "Updated",
      is_protected: false,
      builtin: false,
      updated_at: "2026-12-18T14:00:00.000Z",
    });
  });
  assert.equal((await client.updatePrompt("custom", "Updated")).label, "Kept label");
});

test("API deletePrompt DELETEs the encoded key and accepts 204", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "DELETE");
    assert.equal(request.path, "/v1/prompts/custom");
    response.writeHead(204);
    response.end();
  });
  assert.equal(await client.deletePrompt("custom"), undefined);
});

test("API protected prompt errors surface as BeeApiError", async (t) => {
  const { client } = await setupApi(t, (request, response) => {
    assert.equal(request.method, "PUT");
    assert.equal(request.path, "/v1/prompts/system");
    sendJson(response, 403, {
      code: "prompt_protected",
      message: "Prompt is protected: system",
    });
  });
  await assert.rejects(client.updatePrompt("system", "Hijacked"), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.status, 403);
    assert.equal(error.code, "prompt_protected");
    assert.equal(error.message, "Prompt is protected: system");
    return true;
  });
});

test("API listPrompts rejects a missing prompts array", async (t) => {
  const { client } = await setupApi(t, (_request, response) => {
    sendJson(response, 200, { prompts: "nope" });
  });
  await assert.rejects(client.listPrompts(), (error) => {
    assert.ok(error instanceof BeeApiError);
    assert.equal(error.code, "invalid_response");
    assert.match(error.message, /prompts array/);
    return true;
  });
});
