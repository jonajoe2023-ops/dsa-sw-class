import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import {
  BOOKING_STATES,
  assertTransition,
  canTransition,
} from "../src/domain/bookingStateMachine.js";
import { DomainError } from "../src/domain/errors.js";
import { createApp } from "../src/http/app.js";
import { createRouter } from "../src/http/router.js";
import { getConfig } from "../src/config.js";
import { resolve } from "node:path";

const allowedTransitions = [
  ["pending", "paid"],
  ["pending", "cancelled"],
  ["paid", "checked_in"],
  ["paid", "refunded"],
  ["paid", "cancelled"],
];
const TEST_SECRET = "test-only-token-secret-with-enough-length";

test("booking state machine permits every documented transition", () => {
  assert.deepEqual(BOOKING_STATES, [
    "pending",
    "paid",
    "cancelled",
    "refunded",
    "checked_in",
  ]);

  for (const [from, to] of allowedTransitions) {
    assert.equal(canTransition(from, to), true);
    assert.doesNotThrow(() => assertTransition(from, to));
  }
});

test("booking state machine rejects every undocumented transition", () => {
  for (const from of BOOKING_STATES) {
    for (const to of BOOKING_STATES) {
      const allowed = allowedTransitions.some(
        ([allowedFrom, allowedTo]) => allowedFrom === from && allowedTo === to,
      );
      assert.equal(canTransition(from, to), allowed, `${from} -> ${to}`);

      if (!allowed) {
        assert.throws(
          () => assertTransition(from, to),
          (error) =>
            error instanceof DomainError &&
            error.code === "INVALID_TRANSITION",
        );
      }
    }
  }

  assert.equal(canTransition("unknown", "paid"), false);
  assert.throws(
    () => assertTransition("unknown", "paid"),
    (error) =>
      error instanceof DomainError && error.code === "INVALID_TRANSITION",
  );
});

test("router matches method and path parameters", () => {
  const handler = () => {};
  const router = createRouter();
  router.add("GET", "/api/events/:eventId/bookings/:reference", handler);

  assert.deepEqual(
    router.match("get", "/api/events/event-1/bookings/ref%201"),
    { handler, params: { eventId: "event-1", reference: "ref 1" } },
  );
  assert.equal(router.match("POST", "/api/events/event-1/bookings/ref"), null);
  assert.equal(router.match("GET", "/api/events/event-1"), null);
});

test("router rejects malformed or duplicate route parameters", () => {
  const router = createRouter();
  assert.throws(() => router.add("GET", "health", () => {}), TypeError);
  assert.throws(
    () => router.add("GET", "/items/:id/:id", () => {}),
    TypeError,
  );
});

async function withServer(server, run) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function makeRequest(url, { method = "GET", headers, body } = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const requestOptions = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port,
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers,
    };
    const outgoing = request(requestOptions, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        resolve({
          statusCode: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    outgoing.on("error", reject);
    if (body !== undefined) {
      outgoing.write(body);
    }
    outgoing.end();
  });
}

test("real HTTP GET /health returns the required JSON response", async () => {
  const server = createApp({ tokenSecret: TEST_SECRET });

  await withServer(server, async (baseUrl) => {
    const response = await makeRequest(`${baseUrl}/health`);
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["content-type"], /application\/json/);
    assert.deepEqual(JSON.parse(response.body), { status: "ok" });
  });
});

test("server serves public files and blocks traversal outside public", async () => {
  const server = createApp({ tokenSecret: TEST_SECRET });

  await withServer(server, async (baseUrl) => {
    const page = await makeRequest(`${baseUrl}/`);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /Event Ticketing Platform/);

    const traversal = await makeRequest(
      `${baseUrl}/%2e%2e%5cREADME.md`,
    );
    assert.equal(traversal.statusCode, 404);
    assert.deepEqual(JSON.parse(traversal.body), {
      error: { code: "NOT_FOUND", message: "Resource not found" },
    });
    assert.doesNotMatch(traversal.body, /Course Capstone/);
  });
});

test("unknown API routes return JSON 404 and malformed JSON returns JSON 400", async () => {
  const router = createRouter();
  router.add("POST", "/api/events", () => ({ created: true }));
  const server = createApp({ router });

  await withServer(server, async (baseUrl) => {
    const missing = await makeRequest(`${baseUrl}/api/missing`);
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(JSON.parse(missing.body), {
      error: { code: "NOT_FOUND", message: "API route not found" },
    });

    const invalidJson = await makeRequest(`${baseUrl}/api/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    assert.equal(invalidJson.statusCode, 400);
    assert.deepEqual(JSON.parse(invalidJson.body), {
      error: {
        code: "INVALID_JSON",
        message: "Request body must contain valid JSON",
      },
    });
    assert.doesNotMatch(invalidJson.body, /stack|SyntaxError/);
  });
});

test("server returns the same JSON error shape without exposing stack traces", async () => {
  const router = createRouter();
  router.add("GET", "/api/failure", () => {
    throw new Error("unexpected failure");
  });
  const server = createApp({ router });

  await withServer(server, async (baseUrl) => {
    const response = await makeRequest(`${baseUrl}/api/failure`);
    assert.equal(response.statusCode, 500);
    assert.deepEqual(JSON.parse(response.body), {
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
    });
    assert.doesNotMatch(response.body, /unexpected failure|stack|Error/);
  });
});

test("configuration defaults to port 3000 and validates PORT", () => {
  assert.deepEqual(getConfig({}), {
    port: 3000,
    databasePath: resolve("data/ticketing.db"),
    tokenSecret: null,
  });
  assert.deepEqual(getConfig({ PORT: "4100", DATABASE_PATH: "test.db" }), {
    port: 4100,
    databasePath: resolve("test.db"),
    tokenSecret: null,
  });
  assert.throws(() => getConfig({ PORT: "invalid" }), /PORT must be an integer/);
  assert.throws(() => getConfig({ PORT: "" }), /PORT must be an integer/);
  assert.throws(() => getConfig({ DATABASE_PATH: "" }), /DATABASE_PATH/);
});
