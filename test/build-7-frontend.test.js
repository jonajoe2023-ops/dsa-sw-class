import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/http/app.js";
import {
  ApiError,
  createBooking,
  listBookings,
  listEvents,
  listOrganizerEvents,
  login,
  signup,
} from "../public/js/api.js";
import {
  clearSession,
  getSession,
  getToken,
  saveSession,
} from "../public/js/session.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function withFetch(fetchImpl, run) {
  const originalFetch = globalThis.fetch;
  clearSession();
  globalThis.fetch = fetchImpl;
  try {
    await run();
  } finally {
    clearSession();
    globalThis.fetch = originalFetch;
  }
}

test("frontend auth client stores the token and sends it only on protected requests", async () => {
  const requests = [];
  await withFetch(async (url, options) => {
    requests.push({ url, options });
    if (url === "/api/auth/signup") {
      return jsonResponse({
        user: { id: "attendee-1", email: "attendee@example.com", role: "attendee" },
        token: "signed-token",
      }, 201);
    }
    return jsonResponse({
      id: "booking-1",
      reference: "TICKET-1",
      userId: "attendee-1",
      status: "pending",
    }, 201);
  }, async () => {
    const result = await signup({
      email: "attendee@example.com",
      password: "correct-horse",
      role: "attendee",
    });
    assert.equal(result.user.role, "attendee");
    assert.equal(getToken(), "signed-token");
    assert.equal(getSession().user.id, "attendee-1");

    await createBooking({ tierId: "tier-1", quantity: 1 });
    assert.equal(requests[0].url, "/api/auth/signup");
    assert.equal(requests[0].options.headers.authorization, undefined);
    assert.equal(requests[0].options.method, "POST");
    assert.equal(requests[1].options.headers.authorization, "Bearer signed-token");
    assert.deepEqual(JSON.parse(requests[1].options.body), {
      tierId: "tier-1",
      quantity: 1,
    });
  });
});

test("frontend login errors preserve API error codes and never send a stored token", async () => {
  await withFetch(async (_url, options) => {
    assert.equal(options.headers.authorization, undefined);
    return jsonResponse({
      error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
    }, 401);
  }, async () => {
    saveSession({
      token: "existing-token",
      user: { id: "attendee-1", email: "attendee@example.com", role: "attendee" },
    });
    await assert.rejects(
      login({ email: "unknown@example.com", password: "wrong-password" }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 401);
        assert.equal(error.code, "INVALID_CREDENTIALS");
        return true;
      },
    );
  });
});

test("frontend successful login stores the authenticated session", async () => {
  let loginRequest;
  await withFetch(async (url, options) => {
    loginRequest = { url, options };
    return jsonResponse({
      user: { id: "organizer-1", email: "organizer@example.com", role: "organizer" },
      token: "organizer-token",
    });
  }, async () => {
    const result = await login({
      email: "organizer@example.com",
      password: "correct-password",
    });
    assert.equal(loginRequest.url, "/api/auth/login");
    assert.equal(loginRequest.options.headers.authorization, undefined);
    assert.equal(getToken(), "organizer-token");
    assert.equal(getSession().user.role, "organizer");
    assert.equal(result.user.id, "organizer-1");
  });
});

test("frontend event and private-list methods use their expected API paths and authorization", async () => {
  const requests = [];
  await withFetch(async (url, options) => {
    requests.push({ url, options });
    return jsonResponse(
      url.startsWith("/api/events?") || url === "/api/organizer/events"
        ? { events: [] }
        : { bookings: [] },
    );
  }, async () => {
    await listEvents({ q: "jazz night", city: "Abuja", maxPriceCents: 500000 }, "price");
    saveSession({
      token: "attendee-token",
      user: { id: "attendee-1", email: "attendee@example.com", role: "attendee" },
    });
    await listBookings();
    await listOrganizerEvents();

    assert.match(requests[0].url, /^\/api\/events\?/);
    const query = new URLSearchParams(requests[0].url.split("?")[1]);
    assert.equal(query.get("q"), "jazz night");
    assert.equal(query.get("city"), "Abuja");
    assert.equal(query.get("maxPriceCents"), "500000");
    assert.equal(query.get("sort"), "price");
    assert.equal(requests[0].options.headers.authorization, undefined);
    assert.equal(requests[1].url, "/api/bookings");
    assert.equal(requests[2].url, "/api/organizer/events");
    assert.equal(requests[1].options.headers.authorization, "Bearer attendee-token");
    assert.equal(requests[2].options.headers.authorization, "Bearer attendee-token");
  });
});

test("frontend clears an expired session after an authenticated API returns 401", async () => {
  await withFetch(async () => jsonResponse({
    error: { code: "UNAUTHENTICATED", message: "Authentication is required" },
  }, 401), async () => {
    saveSession({
      token: "expired-token",
      user: { id: "attendee-1", email: "attendee@example.com", role: "attendee" },
    });
    await assert.rejects(createBooking({ tierId: "tier-1", quantity: 1 }), {
      code: "UNAUTHENTICATED",
      status: 401,
    });
    assert.equal(getToken(), null);
    assert.equal(getSession(), null);
  });
});

test("Build 7 pages and page modules are served with navigation and accessible forms", async () => {
  const server = createApp({ tokenSecret: "frontend-test-secret-long-enough" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    for (const [path, expected] of [
      ["/login.html", /signup-form/],
      ["/tickets.html", /booking-results/],
      ["/organizer.html", /event-form/],
    ]) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 200);
      assert.match(await response.text(), expected);
    }

    for (const pageModule of [
      "login.js",
      "tickets.js",
      "organizer.js",
      "navigation.js",
      "session.js",
    ]) {
      const response = await fetch(`${baseUrl}/js/${pageModule.startsWith("login") || pageModule.startsWith("tickets") || pageModule.startsWith("organizer") ? "pages/" : ""}${pageModule}`);
      assert.equal(response.status, 200, pageModule);
      const source = await response.text();
      assert.doesNotMatch(source, /\bfetch\s*\(/, pageModule);
      assert.doesNotMatch(source, /innerHTML/, pageModule);
    }

    const apiResponse = await fetch(`${baseUrl}/js/api.js`);
    assert.equal(apiResponse.status, 200);
    assert.match(await apiResponse.text(), /globalThis\.fetch/);
  } finally {
    server.close();
    await once(server, "close");
  }
});
