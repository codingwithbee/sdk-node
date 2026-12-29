import assert from "node:assert/strict";
import test from "node:test";

import {
  Client,
  DEFAULT_API_URL,
  BeeApiError,
  BeeCliError,
} from "../dist/index.js";

test("new Client defaults to the CLI backend", () => {
  const client = new Client();
  assert.equal(client.backend, "cli");
  assert.equal(client.command, "bee-cli");
  assert.equal(client.baseUrl, undefined);
});

test("useCli and useApi are chainable and switch transports", () => {
  const client = new Client();
  const same = client.useApi("http://127.0.0.1:9999");
  assert.equal(same, client);
  assert.equal(client.backend, "api");
  assert.equal(client.baseUrl, "http://127.0.0.1:9999");
  assert.equal(client.command, undefined);

  client.useCli("/opt/bee/bin/bee-cli");
  assert.equal(client.backend, "cli");
  assert.equal(client.command, "/opt/bee/bin/bee-cli");
  assert.equal(client.baseUrl, undefined);
});

test("useApi and useCli use their documented defaults", () => {
  const client = new Client();
  client.useApi();
  assert.equal(client.baseUrl, DEFAULT_API_URL);
  client.useCli();
  assert.equal(client.command, "bee-cli");
});

test("invalid constructor arguments fail before any request", () => {
  assert.throws(() => new Client().useCli(""), TypeError);
  assert.throws(() => new Client().useApi(""), TypeError);
  assert.throws(() => new Client().useApi("not a url"), TypeError);
});

test("createWorkspace validates its arguments", () => {
  const client = new Client();
  assert.throws(() => client.createWorkspace("", ["/tmp/demo"]), TypeError);
  assert.throws(() => client.createWorkspace("demo", []), TypeError);
  assert.throws(() => client.createWorkspace("demo", [""]), TypeError);
  assert.throws(
    () => client.createWorkspace("demo", /** @type {any} */ ([undefined])),
    TypeError,
  );
});

test("chat operations require a chat id or workspace", () => {
  const client = new Client();
  assert.throws(() => client.listChats(""), TypeError);
  assert.throws(() => client.createChat(""), TypeError);
  assert.throws(() => client.getChat(""), TypeError);
  assert.throws(() => client.deleteChat(""), TypeError);
  assert.throws(() => client.sendMessage("", "hello"), TypeError);
  assert.throws(() => client.streamMessage("", "hello", () => {}), TypeError);
});

test("streamMessage and update validate callbacks", () => {
  const client = new Client();
  assert.throws(
    () => client.streamMessage("chat-1", "hello", /** @type {any} */ ("nope")),
    TypeError,
  );
  assert.throws(() => client.update(/** @type {any} */ ("nope")), TypeError);
});

test("prompt operations require a key", () => {
  const client = new Client();
  assert.throws(() => client.getPrompt(""), TypeError);
  assert.throws(() => client.createPrompt("", "Hello"), TypeError);
  assert.throws(() => client.updatePrompt("", "Hello"), TypeError);
  assert.throws(() => client.deletePrompt(""), TypeError);
});

test("error classes expose the documented fields", () => {
  const apiError = new BeeApiError(404, "chat_not_found", "Chat not found", {
    chat: "missing",
  });
  assert.ok(apiError instanceof Error);
  assert.equal(apiError.name, "BeeApiError");
  assert.equal(apiError.status, 404);
  assert.equal(apiError.code, "chat_not_found");
  assert.equal(apiError.message, "Chat not found");
  assert.deepEqual(apiError.details, { chat: "missing" });

  const cliError = new BeeCliError("bee-cli --list-tools --json", 3, "boom", {
    code: "fake_failure",
    stderr: "err",
  });
  assert.ok(cliError instanceof Error);
  assert.equal(cliError.name, "BeeCliError");
  assert.equal(cliError.command, "bee-cli --list-tools --json");
  assert.equal(cliError.exit_code, 3);
  assert.equal(cliError.code, "fake_failure");
  assert.equal(cliError.stderr, "err");
  assert.equal(cliError.message, "boom");
});
