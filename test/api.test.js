import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import { createApp } from "../src/http/app.js";
import { createApiRouter } from "../src/http/routes.js";
import { createMemoryRepository } from "../src/repositories/memory.js";

const TEST_SECRET = "test-only-token-secret-with-enough-length";
const identityTokens = new Map();

async function withServer(server, run) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  try {
    identityTokens.clear();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function send(url, { method = "GET", userId, xUserId, token, body, rawBody } = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const headers = {};
    if (userId !== undefined) {
      const identityToken = identityTokens.get(userId);
      if (!identityToken) {
        reject(new Error(`Test identity ${userId} has not been registered`));
        return;
      }
      headers.authorization = `Bearer ${identityToken}`;
    } else if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    if (xUserId !== undefined) headers["x-user-id"] = xUserId;
    if (body !== undefined || rawBody !== undefined) {
      headers["content-type"] = "application/json";
    }

    const outgoing = request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method,
        headers,
      },
      (incoming) => {
        const chunks = [];
        incoming.on("data", (chunk) => chunks.push(chunk));
        incoming.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let responseBody = text;
          if (text !== "") {
            try {
              responseBody = JSON.parse(text);
            } catch {
              responseBody = text;
            }
          } else {
            responseBody = null;
          }
          resolve({
            status: incoming.statusCode,
            body: responseBody,
          });
        });
      },
    );
    outgoing.on("error", reject);
    if (rawBody !== undefined) outgoing.write(rawBody);
    else if (body !== undefined) outgoing.write(JSON.stringify(body));
    outgoing.end();
  });
}

async function registerIdentity(baseUrl, name, role) {
  const result = await send(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    body: {
      email: `${name}@example.com`,
      password: "valid-test-password",
      role,
    },
  });
  assert.equal(result.status, 201);
  identityTokens.set(name, result.body.token);
  return result.body;
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  assert.equal(typeof result.body.error.message, "string");
  assert.equal(result.body.error.code, code);
  assert.deepEqual(Object.keys(result.body.error).sort(), ["code", "message"]);
}

test("event and tier endpoints validate input, ownership, publishing and discovery", async () => {
  const repository = createMemoryRepository();
  const server = createApp({
    router: createApiRouter({ repository, tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    await registerIdentity(baseUrl, "organizer-1", "organizer");
    await registerIdentity(baseUrl, "organizer-2", "organizer");
    await registerIdentity(baseUrl, "attendee-role-check", "attendee");
    const unauthenticated = await send(`${baseUrl}/api/events`, {
      method: "POST",
      body: {
        title: "Meetup",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2026-12-05T17:00:00Z",
      },
    });
    assertError(unauthenticated, 401, "UNAUTHENTICATED");
    assertError(
      await send(`${baseUrl}/api/events`, {
        method: "POST",
        userId: "attendee-role-check",
        body: {
          title: "Attendee Event",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2026-12-05",
        },
      }),
      403,
      "FORBIDDEN",
    );

    for (const invalidInput of [
      { title: "", city: "Lagos", venue: "Hall", startsAt: "2026-12-05" },
      { title: "Meetup", city: " ", venue: "Hall", startsAt: "2026-12-05" },
      { title: "Meetup", city: "Lagos", venue: "Hall", startsAt: "2026-02-30" },
    ]) {
      assertError(
        await send(`${baseUrl}/api/events`, {
          method: "POST",
          userId: "organizer-1",
          body: invalidInput,
        }),
        400,
        "VALIDATION",
      );
    }
    assert.equal((await repository.listEvents()).length, 0);

    const created = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "organizer-1",
      body: {
        title: "Lagos Tech Meetup",
        city: "Lagos",
        venue: "Landmark Centre",
        startsAt: "2026-12-05T17:00:00Z",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "draft");
    assert.equal(created.body.startsAt, "2026-12-05T17:00:00Z");
    assert.equal(created.body.tiers.length, 0);
    const eventId = created.body.id;
    assert.deepEqual((await send(`${baseUrl}/api/events`)).body.events, []);

    for (const [path, body] of [
      [
        `/api/events/${eventId}/tiers`,
        { name: "Attendee Tier", priceCents: 500000, capacity: 10 },
      ],
      [`/api/events/${eventId}/publish`],
      [`/api/events/${eventId}/unpublish`],
    ]) {
      assertError(
        await send(`${baseUrl}${path}`, {
          method: "POST",
          userId: "attendee-role-check",
          ...(body === undefined ? {} : { body }),
        }),
        403,
        "FORBIDDEN",
      );
    }

    assertError(
      await send(`${baseUrl}/api/events/${eventId}/tiers`, {
        method: "POST",
        userId: "organizer-2",
        body: { name: "General", priceCents: 500000, capacity: 100 },
      }),
      403,
      "FORBIDDEN",
    );
    assertError(
      await send(`${baseUrl}/api/events/missing/tiers`, {
        method: "POST",
        userId: "organizer-1",
        body: { name: "General", priceCents: 500000, capacity: 100 },
      }),
      404,
      "NOT_FOUND",
    );
    assertError(
      await send(`${baseUrl}/api/events/${eventId}/tiers`, {
        method: "POST",
        userId: "organizer-1",
        body: { name: "General", priceCents: 19.99, capacity: 100 },
      }),
      400,
      "VALIDATION",
    );
    assertError(
      await send(`${baseUrl}/api/events/${eventId}/tiers`, {
        method: "POST",
        userId: "organizer-1",
        body: { name: "General", priceCents: 500000, capacity: 0 },
      }),
      400,
      "VALIDATION",
    );
    assertError(
      await send(`${baseUrl}/api/events/${eventId}/publish`, {
        method: "POST",
        userId: "organizer-1",
      }),
      409,
      "INVALID_STATE",
    );

    const tierResult = await send(`${baseUrl}/api/events/${eventId}/tiers`, {
      method: "POST",
      userId: "organizer-1",
      body: { name: "General", priceCents: 500000, capacity: 100 },
    });
    assert.equal(tierResult.status, 201);
    assert.deepEqual(
      {
        priceCents: tierResult.body.priceCents,
        capacity: tierResult.body.capacity,
        sold: tierResult.body.sold,
        seatsLeft: tierResult.body.seatsLeft,
      },
      { priceCents: 500000, capacity: 100, sold: 0, seatsLeft: 100 },
    );

    const secondEvent = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "organizer-1",
      body: {
        title: "Abuja Jazz Night",
        city: "Abuja",
        venue: "Jazz Hall",
        startsAt: "2026-12-06T19:00:00Z",
      },
    });
    const secondTier = await send(
      `${baseUrl}/api/events/${secondEvent.body.id}/tiers`,
      {
        method: "POST",
        userId: "organizer-1",
        body: { name: "Balcony", priceCents: 300000, capacity: 2 },
      },
    );
    assert.equal(secondTier.status, 201);
    await send(`${baseUrl}/api/events/${secondEvent.body.id}/publish`, {
      method: "POST",
      userId: "organizer-1",
    });

    const sameDateEvent = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "organizer-1",
      body: {
        title: "Alpha Tech Meetup",
        city: "Lagos",
        venue: "Early Hall",
        startsAt: "2026-12-05T17:00:00Z",
      },
    });
    const sameDateTier = await send(
      `${baseUrl}/api/events/${sameDateEvent.body.id}/tiers`,
      {
        method: "POST",
        userId: "organizer-1",
        body: { name: "General", priceCents: 600001, capacity: 1 },
      },
    );
    assert.equal(sameDateTier.status, 201);
    await send(`${baseUrl}/api/events/${sameDateEvent.body.id}/publish`, {
      method: "POST",
      userId: "organizer-1",
    });

    const published = await send(`${baseUrl}/api/events/${eventId}/publish`, {
      method: "POST",
      userId: "organizer-1",
    });
    assert.equal(published.status, 200);
    assert.equal(published.body.status, "published");

    const search = await send(
      `${baseUrl}/api/events?q=MEETUP&city=lagos&to=2026-12-05&maxPriceCents=500000&sort=price`,
    );
    assert.equal(search.status, 200);
    assert.deepEqual(search.body.events.map((event) => event.id), [eventId]);
    assert.equal(search.body.events[0].tiers[0].seatsLeft, 100);

    const titleSearch = await send(`${baseUrl}/api/events?q=JAZZ`);
    assert.deepEqual(
      titleSearch.body.events.map((event) => event.title),
      ["Abuja Jazz Night"],
    );
    const citySearch = await send(`${baseUrl}/api/events?city=lagos`);
    assert.deepEqual(citySearch.body.events.map((event) => event.id), [
      sameDateEvent.body.id,
      eventId,
    ]);
    const priceSearch = await send(
      `${baseUrl}/api/events?maxPriceCents=500000&sort=price`,
    );
    assert.deepEqual(
      priceSearch.body.events.map((event) => event.id),
      [secondEvent.body.id, eventId],
    );
    const dateSearch = await send(`${baseUrl}/api/events?to=2026-12-05`);
    assert.deepEqual(dateSearch.body.events.map((event) => event.id), [
      sameDateEvent.body.id,
      eventId,
    ]);
    assert.deepEqual(
      (await send(`${baseUrl}/api/events?sort=date`)).body.events.map(
        (event) => event.id,
      ),
      [sameDateEvent.body.id, eventId, secondEvent.body.id],
    );
    assert.deepEqual(
      (await send(`${baseUrl}/api/events?onlyAvailable=true`)).body.events.map(
        (event) => event.id,
      ),
      [sameDateEvent.body.id, eventId, secondEvent.body.id],
    );

    const eventView = await send(`${baseUrl}/api/events/${eventId}`);
    assert.equal(eventView.status, 200);
    assert.equal(eventView.body.tiers[0].id, tierResult.body.id);
    assert.equal(eventView.body.tiers[0].seatsLeft, 100);

    const unpublished = await send(
      `${baseUrl}/api/events/${eventId}/unpublish`,
      { method: "POST", userId: "organizer-1" },
    );
    assert.equal(unpublished.status, 200);
    assert.equal(unpublished.body.status, "draft");
    assert.equal(
      (await send(`${baseUrl}/api/events?q=Meetup`)).body.events.some(
        (listedEvent) => listedEvent.id === eventId,
      ),
      false,
    );
    assert.equal((await send(`${baseUrl}/api/events/${eventId}`)).body.tiers.length, 1);
    assert.equal(
      (
        await send(`${baseUrl}/api/events/${eventId}/publish`, {
          method: "POST",
          userId: "organizer-1",
        })
      ).body.status,
      "published",
    );

    for (const query of [
      "?from=2026-02-30",
      "?maxPriceCents=1.5",
      "?sort=random",
      "?onlyAvailable=yes",
    ]) {
      const invalid = await send(`${baseUrl}/api/events${query}`);
      assertError(invalid, 400, "VALIDATION");
    }
  });
});

test("event preview metadata is validated and returned by public and organizer APIs", async () => {
  const server = createApp({
    router: createApiRouter({
      repository: createMemoryRepository(),
      tokenSecret: TEST_SECRET,
    }),
  });

  await withServer(server, async (baseUrl) => {
    await registerIdentity(baseUrl, "event-metadata-organizer", "organizer");
    const invalid = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "event-metadata-organizer",
      body: {
        title: "Invalid Image",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2026-12-05T17:00:00Z",
        coverImageUrl: "http://images.example.com/event.jpg",
      },
    });
    assertError(invalid, 400, "VALIDATION");

    const created = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "event-metadata-organizer",
      body: {
        title: "Lagos Design Forum",
        city: "Lagos",
        venue: "Civic Centre",
        startsAt: "2026-12-05T17:00:00Z",
        description: "A full day of talks and workshops for local designers.",
        category: "Design",
        coverImageUrl: "https://images.example.com/design-forum.jpg",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.description, "A full day of talks and workshops for local designers.");
    assert.equal(created.body.category, "Design");
    assert.equal(created.body.coverImageUrl, "https://images.example.com/design-forum.jpg");

    const eventId = created.body.id;
    await send(`${baseUrl}/api/events/${eventId}/tiers`, {
      method: "POST",
      userId: "event-metadata-organizer",
      body: { name: "General", priceCents: 500000, capacity: 5 },
    });
    await send(`${baseUrl}/api/events/${eventId}/publish`, {
      method: "POST",
      userId: "event-metadata-organizer",
    });

    const listing = await send(`${baseUrl}/api/events`);
    const listedEvent = listing.body.events.find((event) => event.id === eventId);
    assert.equal(listedEvent.description, created.body.description);
    assert.equal(listedEvent.category, "Design");
    assert.equal(listedEvent.coverImageUrl, created.body.coverImageUrl);
    assert.equal(listedEvent.tiers[0].seatsLeft, 5);

    const updated = await send(`${baseUrl}/api/events/${eventId}`, {
      method: "PUT",
      userId: "event-metadata-organizer",
      body: {
        title: "Lagos Design Forum",
        city: "Lagos",
        venue: "Civic Centre",
        startsAt: "2026-12-05T17:00:00Z",
        description: "Updated programme details.",
        category: "Creative",
        coverImageUrl: "",
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.description, "Updated programme details.");
    assert.equal(updated.body.category, "Creative");
    assert.equal(updated.body.coverImageUrl, "");
    assert.equal((await send(`${baseUrl}/api/events/${eventId}`)).body.coverImageUrl, "");
  });
});

test("booking endpoints enforce capacity, quantity, ownership and cancellation rules", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    await registerIdentity(baseUrl, "organizer", "organizer");
    await registerIdentity(baseUrl, "attendee", "attendee");
    await registerIdentity(baseUrl, "another-attendee", "attendee");
    const event = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "organizer",
      body: {
        title: "Concert",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2026-12-05",
      },
    });
    const tier = await send(`${baseUrl}/api/events/${event.body.id}/tiers`, {
      method: "POST",
      userId: "organizer",
      body: { name: "General", priceCents: 500000, capacity: 3 },
    });
    const overflowTier = await send(
      `${baseUrl}/api/events/${event.body.id}/tiers`,
      {
        method: "POST",
        userId: "organizer",
        body: {
          name: "Premium",
          priceCents: Number.MAX_SAFE_INTEGER,
          capacity: 2,
        },
      },
    );
    await send(`${baseUrl}/api/events/${event.body.id}/publish`, {
      method: "POST",
      userId: "organizer",
    });

    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        body: { tierId: tier.body.id, quantity: 1 },
      }),
      401,
      "UNAUTHENTICATED",
    );
    for (const quantity of [0, -1, 1.5, 11]) {
      assertError(
        await send(`${baseUrl}/api/bookings`, {
          method: "POST",
          userId: "attendee",
          body: { tierId: tier.body.id, quantity },
        }),
        400,
        "VALIDATION",
      );
    }
    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        userId: "attendee",
        body: { tierId: "missing-tier", quantity: 1 },
      }),
      404,
      "NOT_FOUND",
    );
    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        userId: "attendee",
        body: { tierId: overflowTier.body.id, quantity: 2 },
      }),
      400,
      "VALIDATION",
    );
    assert.equal(
      (await send(`${baseUrl}/api/events/${event.body.id}`)).body.tiers.find(
        (item) => item.id === overflowTier.body.id,
      ).seatsLeft,
      2,
    );

    const booking = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "attendee",
      body: { tierId: tier.body.id, quantity: 2 },
    });
    assert.equal(booking.status, 201);
    assert.equal(booking.body.status, "pending");
    assert.equal(booking.body.quantity, 2);
    assert.equal(booking.body.amountCents, 1000000);

    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        userId: "another-attendee",
        body: { tierId: tier.body.id, quantity: 2 },
      }),
      409,
      "SOLD_OUT",
    );
    assert.equal(
      (await send(`${baseUrl}/api/events/${event.body.id}`)).body.tiers[0].seatsLeft,
      1,
    );
    assert.deepEqual(
      (await send(`${baseUrl}/api/events?onlyAvailable=true`)).body.events.map(
        (item) => item.id,
      ),
      [event.body.id],
    );
    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}`, {
        userId: "another-attendee",
      }),
      403,
      "FORBIDDEN",
    );
    assert.deepEqual(
      (await send(`${baseUrl}/api/bookings/${booking.body.reference}`, {
        userId: "attendee",
      })).body,
      booking.body,
    );

    const cancelled = await send(
      `${baseUrl}/api/bookings/${booking.body.reference}/cancel`,
      { method: "POST", userId: "attendee" },
    );
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal(
      (await send(`${baseUrl}/api/events/${event.body.id}`)).body.tiers[0].seatsLeft,
      3,
    );
    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}/pay`, {
        method: "POST",
        userId: "attendee",
        body: { paymentToken: "tok_success" },
      }),
      409,
      "INVALID_TRANSITION",
    );

    const remaining = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "attendee",
      body: { tierId: tier.body.id, quantity: 3 },
    });
    assert.equal(remaining.status, 201);
    for (let index = 0; index < 2; index += 1) {
      const premiumBooking = await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        userId: "attendee",
        body: { tierId: overflowTier.body.id, quantity: 1 },
      });
      assert.equal(premiumBooking.status, 201);
    }
    assert.deepEqual(
      (await send(`${baseUrl}/api/events?onlyAvailable=true`)).body.events,
      [],
    );
    assert.equal(
      (
        await send(`${baseUrl}/api/bookings/${remaining.body.reference}/cancel`, {
          method: "POST",
          userId: "attendee",
        })
      ).body.status,
      "cancelled",
    );
  });
});

test("mock payment decline is retryable and successful payment is charged once", async () => {
  let chargeCount = 0;
  const chargedValues = [];
  const repository = createMemoryRepository();
  const paymentGateway = {
    async charge(paymentToken) {
      chargeCount += 1;
      chargedValues.push(paymentToken);
      return { status: paymentToken === "tok_declined" ? "declined" : "success" };
    },
  };
  const router = createApiRouter({
    repository,
    paymentGateway,
    tokenSecret: TEST_SECRET,
  });
  const server = createApp({ router });

  await withServer(server, async (baseUrl) => {
    await registerIdentity(baseUrl, "organizer", "organizer");
    await registerIdentity(baseUrl, "attendee", "attendee");
    await registerIdentity(baseUrl, "other-attendee", "attendee");
    const event = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "organizer",
      body: {
        title: "Concert",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2020-12-05",
      },
    });
    const tier = await send(`${baseUrl}/api/events/${event.body.id}/tiers`, {
      method: "POST",
      userId: "organizer",
      body: { name: "General", priceCents: 1000, capacity: 2 },
    });
    const booking = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "attendee",
      body: { tierId: tier.body.id, quantity: 1 },
    });

    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}/pay`, {
        method: "POST",
        userId: "attendee",
        body: {},
      }),
      400,
      "VALIDATION",
    );
    assert.equal(chargeCount, 0);

    const declined = await send(
      `${baseUrl}/api/bookings/${booking.body.reference}/pay`,
      {
        method: "POST",
        userId: "attendee",
        body: { paymentToken: "tok_declined" },
      },
    );
    assertError(declined, 402, "PAYMENT_DECLINED");
    assert.equal(
      (await send(`${baseUrl}/api/bookings/${booking.body.reference}`, {
        userId: "attendee",
      })).body.status,
      "pending",
    );
    assert.equal(chargeCount, 1);

    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}/pay`, {
        method: "POST",
        userId: "other-attendee",
        body: { paymentToken: "tok_success" },
      }),
      403,
      "FORBIDDEN",
    );
    assert.equal(chargeCount, 1);

    const paid = await send(
      `${baseUrl}/api/bookings/${booking.body.reference}/pay`,
      {
        method: "POST",
        userId: "attendee",
        body: { paymentToken: "tok_success" },
      },
    );
    assert.equal(paid.status, 200);
    assert.equal(paid.body.status, "paid");
    assert.equal(paid.body.reference, booking.body.reference);
    assert.equal(chargeCount, 2);
    assert.deepEqual(chargedValues, ["tok_declined", "tok_success"]);

    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}/pay`, {
        method: "POST",
        userId: "attendee",
        body: { paymentToken: "tok_success" },
      }),
      409,
      "INVALID_TRANSITION",
    );
    assert.equal(chargeCount, 2);
    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}/cancel`, {
        method: "POST",
        userId: "attendee",
      }),
      409,
      "EVENT_STARTED",
    );
  });
});

test("event and booking routes require verified Bearer identity, not x-user-id", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    const organizer = await registerIdentity(baseUrl, "auth-organizer", "organizer");
    await registerIdentity(baseUrl, "auth-impostor", "organizer");
    const attendee = await registerIdentity(baseUrl, "auth-attendee", "attendee");
    const otherAttendee = await registerIdentity(
      baseUrl,
      "auth-other-attendee",
      "attendee",
    );

    const eventInput = {
      title: "Bearer Protected Event",
      city: "Lagos",
      venue: "Hall",
      startsAt: "2026-12-05",
    };
    assertError(
      await send(`${baseUrl}/api/events`, {
        method: "POST",
        xUserId: organizer.user.id,
        body: eventInput,
      }),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(`${baseUrl}/api/events`, {
        method: "POST",
        token: "invalid-token",
        xUserId: organizer.user.id,
        body: eventInput,
      }),
      401,
      "UNAUTHENTICATED",
    );

    const created = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "auth-organizer",
      body: eventInput,
    });
    assert.equal(created.status, 201);
    assertError(
      await send(`${baseUrl}/api/events/${created.body.id}/tiers`, {
        method: "POST",
        userId: "auth-impostor",
        xUserId: organizer.user.id,
        body: { name: "General", priceCents: 500000, capacity: 2 },
      }),
      403,
      "FORBIDDEN",
    );

    const tier = await send(`${baseUrl}/api/events/${created.body.id}/tiers`, {
      method: "POST",
      userId: "auth-organizer",
      body: { name: "General", priceCents: 500000, capacity: 2 },
    });
    await send(`${baseUrl}/api/events/${created.body.id}/publish`, {
      method: "POST",
      userId: "auth-organizer",
    });

    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        xUserId: attendee.user.id,
        body: { tierId: tier.body.id, quantity: 1 },
      }),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(`${baseUrl}/api/bookings`, {
        method: "POST",
        token: "invalid-token",
        xUserId: attendee.user.id,
        body: { tierId: tier.body.id, quantity: 1 },
      }),
      401,
      "UNAUTHENTICATED",
    );

    const booking = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "auth-attendee",
      body: { tierId: tier.body.id, quantity: 1 },
    });
    assert.equal(booking.status, 201);
    assert.equal(
      (
        await send(`${baseUrl}/api/bookings/${booking.body.reference}`, {
          token: identityTokens.get("auth-attendee"),
          xUserId: otherAttendee.user.id,
        })
      ).body.userId,
      attendee.user.id,
    );
    assertError(
      await send(`${baseUrl}/api/bookings/${booking.body.reference}`, {
        token: identityTokens.get("auth-other-attendee"),
        xUserId: attendee.user.id,
      }),
      403,
      "FORBIDDEN",
    );
  });
});

test("organizers can edit their own event details but not another organizer's", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    const organizer = await registerIdentity(baseUrl, "edit-event-owner", "organizer");
    const otherOrganizer = await registerIdentity(
      baseUrl,
      "edit-event-other-owner",
      "organizer",
    );
    await registerIdentity(baseUrl, "edit-event-attendee", "attendee");

    const created = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "edit-event-owner",
      body: {
        title: "Original Event",
        city: "Lagos",
        venue: "Original Hall",
        startsAt: "2026-12-05T17:00:00Z",
      },
    });
    const tier = await send(`${baseUrl}/api/events/${created.body.id}/tiers`, {
      method: "POST",
      userId: "edit-event-owner",
      body: { name: "General", priceCents: 500000, capacity: 10 },
    });
    await send(`${baseUrl}/api/events/${created.body.id}/publish`, {
      method: "POST",
      userId: "edit-event-owner",
    });

    const updated = await send(`${baseUrl}/api/events/${created.body.id}`, {
      method: "PUT",
      userId: "edit-event-owner",
      body: {
        title: "Updated Event",
        city: "Abuja",
        venue: "Updated Hall",
        startsAt: "2027-01-15T19:00:00Z",
      },
    });
    assert.equal(updated.status, 200);
    assert.deepEqual(
      {
        title: updated.body.title,
        city: updated.body.city,
        venue: updated.body.venue,
        startsAt: updated.body.startsAt,
        status: updated.body.status,
        tierId: updated.body.tiers[0].id,
      },
      {
        title: "Updated Event",
        city: "Abuja",
        venue: "Updated Hall",
        startsAt: "2027-01-15T19:00:00Z",
        status: "published",
        tierId: tier.body.id,
      },
    );

    assertError(
      await send(`${baseUrl}/api/events/${created.body.id}`, {
        method: "PUT",
        userId: "edit-event-other-owner",
        xUserId: organizer.user.id,
        body: {
          title: "Impersonated edit",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2027-01-15",
        },
      }),
      403,
      "FORBIDDEN",
    );
    assertError(
      await send(`${baseUrl}/api/events/${created.body.id}`, {
        method: "PUT",
        userId: "edit-event-attendee",
        body: {
          title: "Attendee edit",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2027-01-15",
        },
      }),
      403,
      "FORBIDDEN",
    );
    assertError(
      await send(`${baseUrl}/api/events/${created.body.id}`, {
        method: "PUT",
        xUserId: organizer.user.id,
        body: {
          title: "Header-only edit",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2027-01-15",
        },
      }),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(`${baseUrl}/api/events/${created.body.id}`, {
        method: "PUT",
        userId: "edit-event-owner",
        body: {
          title: "Invalid edit",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2026-02-30",
        },
      }),
      400,
      "VALIDATION",
    );
    assert.equal(
      (
        await send(`${baseUrl}/api/events/${created.body.id}`, {
          userId: "edit-event-owner",
        })
      ).body.title,
      "Updated Event",
    );
  });
});

test("attendees can list only their own bookings", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    await registerIdentity(baseUrl, "list-bookings-organizer", "organizer");
    const attendee = await registerIdentity(
      baseUrl,
      "list-bookings-attendee",
      "attendee",
    );
    const otherAttendee = await registerIdentity(
      baseUrl,
      "list-bookings-other-attendee",
      "attendee",
    );
    await registerIdentity(baseUrl, "list-bookings-empty-attendee", "attendee");

    const event = await send(`${baseUrl}/api/events`, {
      method: "POST",
      userId: "list-bookings-organizer",
      body: {
        title: "Booking List Event",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2026-12-05",
      },
    });
    const tier = await send(`${baseUrl}/api/events/${event.body.id}/tiers`, {
      method: "POST",
      userId: "list-bookings-organizer",
      body: { name: "General", priceCents: 500000, capacity: 5 },
    });
    await send(`${baseUrl}/api/events/${event.body.id}/publish`, {
      method: "POST",
      userId: "list-bookings-organizer",
    });

    const ownBooking = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "list-bookings-attendee",
      body: { tierId: tier.body.id, quantity: 1 },
    });
    const anotherBooking = await send(`${baseUrl}/api/bookings`, {
      method: "POST",
      userId: "list-bookings-other-attendee",
      body: { tierId: tier.body.id, quantity: 1 },
    });

    assert.equal(ownBooking.status, 201);
    assert.equal(anotherBooking.status, 201);
    assert.deepEqual(
      (await send(`${baseUrl}/api/bookings`, { userId: "list-bookings-attendee" }))
        .body,
      { bookings: [ownBooking.body] },
    );
    assert.deepEqual(
      (
        await send(`${baseUrl}/api/bookings`, {
          userId: "list-bookings-empty-attendee",
        })
      ).body,
      { bookings: [] },
    );
    assert.deepEqual(
      (
        await send(`${baseUrl}/api/bookings`, {
          userId: "list-bookings-attendee",
          xUserId: otherAttendee.user.id,
        })
      ).body,
      { bookings: [ownBooking.body] },
    );
    assert.equal(
      (
        await send(`${baseUrl}/api/bookings`, {
          userId: "list-bookings-attendee",
        })
      ).body.bookings.some(
        (booking) => booking.reference === anotherBooking.body.reference,
      ),
      false,
    );

    assertError(
      await send(`${baseUrl}/api/bookings`, {
        xUserId: attendee.user.id,
      }),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(`${baseUrl}/api/bookings`, {
        userId: "list-bookings-organizer",
      }),
      403,
      "FORBIDDEN",
    );
  });
});

test("organizers can list only their own events, including drafts", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    const firstOrganizer = await registerIdentity(
      baseUrl,
      "list-events-organizer",
      "organizer",
    );
    const secondOrganizer = await registerIdentity(
      baseUrl,
      "list-events-other-organizer",
      "organizer",
    );
    await registerIdentity(baseUrl, "list-events-attendee", "attendee");
    await registerIdentity(baseUrl, "list-events-empty-organizer", "organizer");

    async function createEvent(userId, title) {
      return send(`${baseUrl}/api/events`, {
        method: "POST",
        userId,
        body: {
          title,
          city: "Lagos",
          venue: "Hall",
          startsAt: "2026-12-05",
        },
      });
    }

    const draftEvent = await createEvent("list-events-organizer", "Owned draft");
    const publishedEvent = await createEvent(
      "list-events-organizer",
      "Owned published",
    );
    await send(`${baseUrl}/api/events/${publishedEvent.body.id}/tiers`, {
      method: "POST",
      userId: "list-events-organizer",
      body: { name: "General", priceCents: 500000, capacity: 5 },
    });
    const published = await send(
      `${baseUrl}/api/events/${publishedEvent.body.id}/publish`,
      { method: "POST", userId: "list-events-organizer" },
    );
    const unpublishedEvent = await createEvent(
      "list-events-organizer",
      "Owned unpublished",
    );
    await send(`${baseUrl}/api/events/${unpublishedEvent.body.id}/tiers`, {
      method: "POST",
      userId: "list-events-organizer",
      body: { name: "General", priceCents: 500000, capacity: 5 },
    });
    await send(`${baseUrl}/api/events/${unpublishedEvent.body.id}/publish`, {
      method: "POST",
      userId: "list-events-organizer",
    });
    const unpublished = await send(
      `${baseUrl}/api/events/${unpublishedEvent.body.id}/unpublish`,
      { method: "POST", userId: "list-events-organizer" },
    );
    const otherEvent = await createEvent(
      "list-events-other-organizer",
      "Another organizer event",
    );

    const ownEvents = await send(`${baseUrl}/api/organizer/events`, {
      userId: "list-events-organizer",
    });
    assert.equal(ownEvents.status, 200);
    assert.deepEqual(
      ownEvents.body.events.map((event) => event.id),
      [draftEvent.body.id, publishedEvent.body.id, unpublishedEvent.body.id],
    );
    assert.deepEqual(
      ownEvents.body.events.map((event) => event.status),
      ["draft", "published", "draft"],
    );
    assert.deepEqual(
      (
        await send(`${baseUrl}/api/organizer/events`, {
          userId: "list-events-empty-organizer",
        })
      ).body,
      { events: [] },
    );
    assert.deepEqual(
      (
        await send(`${baseUrl}/api/organizer/events`, {
          userId: "list-events-organizer",
          xUserId: secondOrganizer.user.id,
        })
      ).body.events.map((event) => event.id),
      [draftEvent.body.id, publishedEvent.body.id, unpublishedEvent.body.id],
    );
    assert.equal(
      ownEvents.body.events.some((event) => event.id === otherEvent.body.id),
      false,
    );
    assert.equal(
      ownEvents.body.events.find((event) => event.id === publishedEvent.body.id)
        .status,
      published.body.status,
    );
    assert.equal(
      ownEvents.body.events.find((event) => event.id === unpublishedEvent.body.id)
        .status,
      unpublished.body.status,
    );

    assertError(
      await send(`${baseUrl}/api/organizer/events`, {
        xUserId: firstOrganizer.user.id,
      }),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(`${baseUrl}/api/organizer/events`, {
        userId: "list-events-attendee",
      }),
      403,
      "FORBIDDEN",
    );
  });
});

test("health, OpenAPI and API documentation endpoints are available", async () => {
  const server = createApp({
    router: createApiRouter({ tokenSecret: TEST_SECRET }),
  });

  await withServer(server, async (baseUrl) => {
    const health = await send(`${baseUrl}/health`);
    assert.deepEqual(health.body, { status: "ok" });

    const openapi = await send(`${baseUrl}/openapi.json`);
    assert.equal(openapi.status, 200);
    assert.equal(openapi.body.openapi, "3.1.0");
    assert.equal(openapi.body.info.title, "EVENTLINE API");
    assert.ok(openapi.body.components.schemas.EventInput.properties.description);
    assert.ok(openapi.body.components.schemas.EventInput.properties.category);
    assert.ok(openapi.body.components.schemas.EventInput.properties.coverImageUrl);
    assert.ok(openapi.body.components.schemas.Event.properties.coverImageUrl);
    assert.ok(openapi.body.paths["/api/events"].post);
    assert.ok(openapi.body.paths["/api/events/{id}"].put);
    assert.ok(openapi.body.paths["/api/bookings/{reference}/pay"].post);
    assert.ok(openapi.body.paths["/api/bookings"].get);
    assert.ok(openapi.body.paths["/api/organizer/events"].get);
    assert.deepEqual(openapi.body.paths["/api/bookings"].get.security, [
      { BearerAuth: [] },
    ]);
    assert.deepEqual(
      openapi.body.paths["/api/bookings"].get.responses["200"].content[
        "application/json"
      ].schema,
      { $ref: "#/components/schemas/BookingListResult" },
    );
    assert.deepEqual(
      openapi.body.paths["/api/organizer/events"].get.responses["200"].content[
        "application/json"
      ].schema,
      { $ref: "#/components/schemas/OrganizerEventListResult" },
    );
    assert.deepEqual(openapi.body.paths["/api/events"].post.security, [
      { BearerAuth: [] },
    ]);
    assert.deepEqual(openapi.body.components.securitySchemes.BearerAuth, {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
    });
    assert.equal(
      openapi.body.paths["/api/auth/signup"].post.responses["409"].description,
      "EMAIL_TAKEN",
    );
    assert.equal(
      openapi.body.paths["/api/auth/login"].post.responses["401"].description,
      "INVALID_CREDENTIALS",
    );
    assert.equal(
      JSON.stringify(openapi.body).includes("x-user-id"),
      false,
    );

    const docs = await send(`${baseUrl}/docs`);
    assert.equal(docs.status, 200);
    assert.match(docs.body, /EVENTLINE API/);

    const missingRoute = await send(`${baseUrl}/api/missing`);
    assertError(missingRoute, 404, "NOT_FOUND");
    const invalidJson = await send(`${baseUrl}/api/events`, {
      method: "POST",
      rawBody: "{",
    });
    assertError(invalidJson, 400, "INVALID_JSON");
    assert.doesNotMatch(JSON.stringify(invalidJson.body), /SyntaxError|stack/i);
  });
});
