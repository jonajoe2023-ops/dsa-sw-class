import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { createApp } from "../src/http/app.js";
import {
  ApiError,
  acceptWaitlistOffer,
  cancelBooking,
  createBooking,
  joinWaitlist,
  listBookings,
  listEvents,
  listOrganizerEvents,
  listWaitlistOffers,
  login,
  previewCancellation,
  signup,
} from "../public/js/api.js";
import {
  clearSession,
  getSession,
  getToken,
  saveSession,
} from "../public/js/session.js";
import { formatCountdown } from "../public/js/pages/tickets.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("theme defaults to dark and persists the selected theme across page loads", async () => {
  const source = await readFile(new URL("../public/js/theme.js", import.meta.url), "utf8");
  const values = new Map();

  function loadThemePage() {
    const listeners = {};
    const buttonAttributes = {};
    const button = {
      textContent: "",
      setAttribute(name, value) {
        buttonAttributes[name] = value;
      },
    };
    const document = {
      documentElement: { dataset: {} },
      addEventListener(name, callback) {
        listeners[name] = callback;
      },
      querySelectorAll() {
        return [button];
      },
    };
    const localStorage = {
      getItem(key) {
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        values.set(key, value);
      },
    };

    runInNewContext(source, { document, localStorage });
    return { document, listeners, button, buttonAttributes };
  }

  const firstVisit = loadThemePage();
  assert.equal(firstVisit.document.documentElement.dataset.theme, "dark");
  firstVisit.listeners.DOMContentLoaded();
  assert.equal(firstVisit.button.textContent, "Dark mode");
  assert.equal(firstVisit.buttonAttributes["aria-pressed"], "true");

  firstVisit.listeners.click({ target: { closest: () => firstVisit.button } });
  assert.equal(firstVisit.document.documentElement.dataset.theme, "light");
  assert.equal(values.get("allure-events-theme"), "light");
  assert.equal(firstVisit.button.textContent, "Light mode");

  const returnVisit = loadThemePage();
  assert.equal(returnVisit.document.documentElement.dataset.theme, "light");
  returnVisit.listeners.DOMContentLoaded();
  assert.equal(returnVisit.button.textContent, "Light mode");
  returnVisit.listeners.click({ target: { closest: () => returnVisit.button } });
  assert.equal(returnVisit.document.documentElement.dataset.theme, "dark");
  assert.equal(values.get("allure-events-theme"), "dark");
});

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

test("Build 8 booking-cancel and waitlist API methods send authenticated requests", async () => {
  const requests = [];
  await withFetch(async (url, options) => {
    requests.push({ url, options });
    if (url === "/api/waitlist") {
      return jsonResponse({ id: "entry-1", status: "queued" }, 201);
    }
    if (url.endsWith("/accept")) {
      return jsonResponse({ reference: "BOOKING-1", status: "pending" }, 201);
    }
    if (url.endsWith("/refund-preview")) {
      return jsonResponse({ refundAmountCents: 500 });
    }
    if (url.endsWith("/cancel")) {
      return jsonResponse({ status: "refunded", refundAmountCents: 500 });
    }
    if (url === "/api/waitlist/offers") return jsonResponse({ offers: [] });
    return jsonResponse({});
  }, async () => {
    saveSession({
      token: "build8-attendee-token",
      user: { id: "attendee-1", email: "attendee@example.com", role: "attendee" },
    });

    await previewCancellation("BOOKING/1");
    await cancelBooking("BOOKING/1");
    await joinWaitlist({ tierId: "tier-1", quantity: 2 });
    await listWaitlistOffers();
    await acceptWaitlistOffer("OFFER/1");

    assert.deepEqual(
      requests.map(({ url, options }) => [url, options.method ?? "GET"]),
      [
        ["/api/bookings/BOOKING%2F1/refund-preview", "GET"],
        ["/api/bookings/BOOKING%2F1/cancel", "POST"],
        ["/api/waitlist", "POST"],
        ["/api/waitlist/offers", "GET"],
        ["/api/waitlist/offers/OFFER%2F1/accept", "POST"],
      ],
    );
    for (const request of requests) {
      assert.equal(
        request.options.headers.authorization,
        "Bearer build8-attendee-token",
      );
    }
    assert.deepEqual(JSON.parse(requests[2].options.body), {
      tierId: "tier-1",
      quantity: 2,
    });
  });
});

test("waitlist countdown formats remaining time and clamps expired offers", () => {
  assert.equal(formatCountdown(10 * 60 * 1000), "10:00");
  assert.equal(formatCountdown(61_000), "1:01");
  assert.equal(formatCountdown(500), "0:01");
  assert.equal(formatCountdown(-1), "0:00");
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
      ["/", /home-hero/],
      ["/event.html", /checkout-panel/],
      ["/login.html", /signup-form/],
      ["/tickets.html", /booking-results/],
      ["/organizer.html", /event-form/],
      ["/docs.html", /data-theme-toggle/],
    ]) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 200);
      const source = await response.text();
      assert.match(source, expected);
      assert.match(source, /<script src="\/js\/theme\.js"><\/script>/);
      if (path === "/organizer.html") {
        assert.match(source, /name="description"/);
        assert.match(source, /name="category"/);
        assert.match(source, /name="coverImageUrl"/);
      }
      if (path === "/" || path === "/event.html") {
        assert.match(source, /data-reveal/);
      }
    }

    for (const pageModule of [
      "login.js",
      "tickets.js",
      "event.js",
      "organizer.js",
      "navigation.js",
      "reveal.js",
      "theme.js",
      "session.js",
    ]) {
      const response = await fetch(`${baseUrl}/js/${["login.js", "tickets.js", "event.js", "organizer.js"].includes(pageModule) ? "pages/" : ""}${pageModule}`);
      assert.equal(response.status, 200, pageModule);
      const source = await response.text();
      assert.doesNotMatch(source, /\bfetch\s*\(/, pageModule);
      assert.doesNotMatch(source, /innerHTML/, pageModule);
      if (pageModule === "navigation.js") {
        assert.match(source, /data-theme-toggle/);
      }
    }

    const apiResponse = await fetch(`${baseUrl}/js/api.js`);
    assert.equal(apiResponse.status, 200);
    assert.match(await apiResponse.text(), /globalThis\.fetch/);
  } finally {
    server.close();
    await once(server, "close");
  }
});
