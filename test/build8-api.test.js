import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createManualClock } from "../src/lib/clock.js";
import { createMaintenanceJob } from "../src/jobs/maintenance.js";
import { createApp } from "../src/http/app.js";
import { createApiRouter } from "../src/http/routes.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createSeatService } from "../src/services/seatService.js";

const TEST_SECRET = "build8-api-test-secret-with-enough-length";
const HOLD_MS = 15 * 60 * 1000;

async function withServer(run) {
  const repository = createMemoryRepository();
  const clock = createManualClock("2026-06-01T12:00:00.000Z");
  const seatService = createSeatService(repository, { clock });
  const server = createApp({
    router: createApiRouter({
      repository,
      tokenSecret: TEST_SECRET,
      clock,
      seatService,
    }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`, {
      repository,
      clock,
      seatService,
    });
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function requestJson(baseUrl, path, { method = "GET", token, xUserId, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (xUserId) headers["x-user-id"] = xUserId;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function signup(baseUrl, name, role = "attendee") {
  const result = await requestJson(baseUrl, "/api/auth/signup", {
    method: "POST",
    body: {
      email: `${name}@example.com`,
      password: "valid-test-password",
      role,
    },
  });
  assert.equal(result.status, 201);
  return result.body;
}

test("Build 8 booking and waitlist routes enforce Bearer ownership and role rules", async () => {
  await withServer(async (baseUrl, { repository, clock, seatService }) => {
    const organizer = await signup(baseUrl, "organizer", "organizer");
    const attendeeA = await signup(baseUrl, "attendee-a");
    const attendeeB = await signup(baseUrl, "attendee-b");
    const attendeeC = await signup(baseUrl, "attendee-c");
    const openApi = await requestJson(baseUrl, "/openapi.json");
    assert.equal(openApi.status, 200);
    assert.ok(openApi.body.paths["/api/waitlist/offers/{offerId}/accept"]);
    assert.ok(openApi.body.paths["/api/bookings/{reference}/refund-preview"]);

    const unauthorized = await requestJson(baseUrl, "/api/waitlist", {
      method: "POST",
      xUserId: attendeeA.user.id,
      body: { tierId: "private-tier", quantity: 1 },
    });
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.body.error.code, "UNAUTHENTICATED");

    const startsAt = new Date(clock.now().getTime() + 3 * 24 * 60 * 60 * 1000)
      .toISOString();
    const refundEvent = await requestJson(baseUrl, "/api/events", {
      method: "POST",
      token: organizer.token,
      body: {
        title: "Refund Event",
        city: "Lagos",
        venue: "Hall",
        startsAt,
      },
    });
    assert.equal(refundEvent.status, 201);
    const refundTier = await requestJson(
      baseUrl,
      `/api/events/${refundEvent.body.id}/tiers`,
      {
        method: "POST",
        token: organizer.token,
        body: { name: "General", priceCents: 1001, capacity: 2 },
      },
    );
    const paidBooking = await requestJson(baseUrl, "/api/bookings", {
      method: "POST",
      token: attendeeA.token,
      body: { tierId: refundTier.body.id, quantity: 1 },
    });
    assert.equal(paidBooking.status, 201);
    await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/pay`,
      {
        method: "POST",
        token: attendeeA.token,
        body: { paymentToken: "tok_success" },
      },
    );

    const privatePreview = await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/refund-preview`,
      { token: attendeeB.token },
    );
    assert.equal(privatePreview.status, 403);
    assert.equal(privatePreview.body.error.code, "FORBIDDEN");
    const unauthenticatedPreview = await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/refund-preview`,
      { xUserId: attendeeA.user.id },
    );
    assert.equal(unauthenticatedPreview.status, 401);
    assert.equal(unauthenticatedPreview.body.error.code, "UNAUTHENTICATED");
    const preview = await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/refund-preview`,
      { token: attendeeA.token },
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.body.refundAmountCents, 500);
    const cancelled = await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/cancel`,
      { method: "POST", token: attendeeA.token },
    );
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "refunded");
    assert.equal(cancelled.body.refundAmountCents, 500);
    const duplicateCancel = await requestJson(
      baseUrl,
      `/api/bookings/${paidBooking.body.reference}/cancel`,
      { method: "POST", token: attendeeA.token },
    );
    assert.equal(duplicateCancel.status, 409);
    assert.equal(duplicateCancel.body.error.code, "INVALID_STATE");

    const waitlistEvent = await requestJson(baseUrl, "/api/events", {
      method: "POST",
      token: organizer.token,
      body: {
        title: "Waitlist Event",
        city: "Lagos",
        venue: "Hall",
        startsAt,
      },
    });
    const waitlistTier = await requestJson(
      baseUrl,
      `/api/events/${waitlistEvent.body.id}/tiers`,
      {
        method: "POST",
        token: organizer.token,
        body: { name: "Single Seat", priceCents: 1000, capacity: 1 },
      },
    );
    const soldBooking = await requestJson(baseUrl, "/api/bookings", {
      method: "POST",
      token: attendeeA.token,
      body: { tierId: waitlistTier.body.id, quantity: 1 },
    });
    const wrongRole = await requestJson(baseUrl, "/api/waitlist", {
      method: "POST",
      token: organizer.token,
      body: { tierId: waitlistTier.body.id, quantity: 1 },
    });
    assert.equal(wrongRole.status, 403);
    assert.equal(wrongRole.body.error.code, "FORBIDDEN");
    const joined = await requestJson(baseUrl, "/api/waitlist", {
      method: "POST",
      token: attendeeB.token,
      body: { tierId: waitlistTier.body.id, quantity: 1 },
    });
    assert.equal(joined.status, 201);
    const duplicateJoin = await requestJson(baseUrl, "/api/waitlist", {
      method: "POST",
      token: attendeeB.token,
      body: { tierId: waitlistTier.body.id, quantity: 1 },
    });
    assert.equal(duplicateJoin.status, 409);
    assert.equal(duplicateJoin.body.error.code, "ALREADY_ON_WAITLIST");
    const secondJoin = await requestJson(baseUrl, "/api/waitlist", {
      method: "POST",
      token: attendeeC.token,
      body: { tierId: waitlistTier.body.id, quantity: 1 },
    });
    assert.equal(secondJoin.status, 201);

    const noOfferYet = await requestJson(baseUrl, "/api/waitlist/offers", {
      token: attendeeB.token,
    });
    assert.deepEqual(noOfferYet.body.offers, []);
    const freed = await requestJson(
      baseUrl,
      `/api/bookings/${soldBooking.body.reference}/cancel`,
      { method: "POST", token: attendeeA.token },
    );
    assert.equal(freed.status, 200);
    const offers = await requestJson(baseUrl, "/api/waitlist/offers", {
      token: attendeeB.token,
    });
    assert.equal(offers.status, 200);
    assert.equal(offers.body.offers.length, 1);
    const offer = offers.body.offers[0];
    assert.equal(
      new Date(offer.expiresAt).getTime() - clock.now().getTime(),
      10 * 60 * 1000,
    );
    const otherAttendeeAccept = await requestJson(
      baseUrl,
      `/api/waitlist/offers/${offer.id}/accept`,
      { method: "POST", token: attendeeC.token },
    );
    assert.equal(otherAttendeeAccept.status, 403);
    assert.equal(otherAttendeeAccept.body.error.code, "FORBIDDEN");

    assert.equal(
      (await repository.findTierById(waitlistTier.body.id)).tier.sold,
      1,
    );
    clock.advance(10 * 60 * 1000);
    const offerMaintenance = createMaintenanceJob(repository, {
      clock,
      seatService,
    });
    await offerMaintenance.run();
    const expiredOffer = await requestJson(
      baseUrl,
      `/api/waitlist/offers/${offer.id}/accept`,
      { method: "POST", token: attendeeB.token },
    );
    assert.equal(expiredOffer.status, 409);
    assert.equal(expiredOffer.body.error.code, "OFFER_EXPIRED");
    const passedOffer = await requestJson(baseUrl, "/api/waitlist/offers", {
      token: attendeeC.token,
    });
    assert.equal(passedOffer.body.offers.length, 1);
    assert.notEqual(passedOffer.body.offers[0].id, offer.id);

    const accepted = await requestJson(
      baseUrl,
      `/api/waitlist/offers/${passedOffer.body.offers[0].id}/accept`,
      { method: "POST", token: attendeeC.token },
    );
    assert.equal(accepted.status, 201);
    assert.equal(accepted.body.status, "pending");
    assert.equal(accepted.body.quantity, 1);
    assert.equal(accepted.body.userId, attendeeC.user.id);
    assert.equal(
      (await repository.findTierById(waitlistTier.body.id)).tier.sold,
      1,
    );

    const expiryBooking = await requestJson(baseUrl, "/api/bookings", {
      method: "POST",
      token: attendeeC.token,
      body: { tierId: refundTier.body.id, quantity: 1 },
    });
    assert.equal(expiryBooking.status, 201);
    clock.advance(HOLD_MS);
    await createMaintenanceJob(repository, { clock, seatService }).run();
    const expiredPayment = await requestJson(
      baseUrl,
      `/api/bookings/${expiryBooking.body.reference}/pay`,
      {
        method: "POST",
        token: attendeeC.token,
        body: { paymentToken: "tok_success" },
      },
    );
    assert.equal(expiredPayment.status, 409);
    assert.equal(expiredPayment.body.error.code, "BOOKING_EXPIRED");

    const noOffersUnauthenticated = await requestJson(
      baseUrl,
      "/api/waitlist/offers",
      { xUserId: attendeeB.user.id },
    );
    assert.equal(noOffersUnauthenticated.status, 401);
    assert.equal(noOffersUnauthenticated.body.error.code, "UNAUTHENTICATED");
  });
});
