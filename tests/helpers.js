import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Absolute path to the fake `bee-gui` executable. */
export const FAKE_CLI = fileURLToPath(
  new URL("./fixtures/fake-bee-cli.mjs", import.meta.url),
);

/** Create an isolated invocation log path. */
export function invocationLog() {
  return join(tmpdir(), `bee-sdk-${process.pid}-${randomUUID()}.log`);
}

/** Read the argv arrays recorded by the fake CLI. */
export function readInvocations(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

/** Remove an invocation log. */
export function cleanupLog(path) {
  try {
    rmSync(path, { force: true });
  } catch {
    // Best effort.
  }
}

/** Write a JSON response. */
export function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

/** Write an NDJSON response. */
export function sendNdjson(response, records) {
  response.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
  for (const record of records) {
    response.write(`${JSON.stringify(record)}\n`);
  }
  response.end();
}

/**
 * Start a local HTTP server whose behavior is provided by `handler`.
 *
 * The handler receives `(request, response)` where `request` contains
 * `method`, `path`, `query`, `headers`, `rawBody`, `body` and `url`.
 */
export async function startServer(handler) {
  const requests = [];
  const server = createServer(async (incoming, response) => {
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    let body;
    if (rawBody.trim() !== "") {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = undefined;
      }
    }
    const request = {
      method: incoming.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      headers: incoming.headers,
      rawBody,
      body,
      url,
    };
    requests.push(request);
    try {
      await handler(request, response);
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 500, {
          code: "test_handler_error",
          message: error instanceof Error ? error.message : String(error),
        });
      } else {
        response.destroy(error instanceof Error ? error : undefined);
      }
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Could not determine the test server address.");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
