import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/http/app.js";
import {
  createMockApi,
  filterMockEvents,
  sortMockEvents,
} from "../public/js/mockApi.js";
import { mockEvents } from "../public/js/mockData.js";
import { formatPrice, parseNairaToKobo } from "../public/js/ui.js";

const TEST_SECRET = "test-only-token-secret-with-enough-length";

function assertCode(error, code) {
  assert.equal(error.code, code);
  return true;
}

test("Build 6 prices display whole kobo values in naira and parse filter amounts", () => {
  assert.equal(formatPrice(250000), "₦2,500");
  assert.equal(formatPrice(250050), "₦2,500.5");
  assert.equal(parseNairaToKobo("2500"), 250000);
  assert.equal(parseNairaToKobo("2500.50"), 250050);
  assert.throws(() => parseNairaToKobo("2.555"), TypeError);
});

test("Build 6 S05 search, city, inclusive dates, price and availability filters work", () => {
  const original = structuredClone(mockEvents);
  const noTiers = {
    id: "no-tiers",
    title: "No tickets yet",
    city: "Lagos",
    venue: "Hall",
    startsAt: "2027-01-21T17:00:00Z",
    status: "published",
    tiers: [],
  };

  assert.deepEqual(
    filterMockEvents(mockEvents, { q: "JAZZ" }).map((event) => event.id),
    ["abuja-jazz-night"],
  );
  assert.deepEqual(
    filterMockEvents(mockEvents, { q: "GARDEN CITY" }).map((event) => event.id),
    ["port-harcourt-food-festival"],
  );
  assert.deepEqual(
    filterMockEvents(mockEvents, { city: "lagos" }).map((event) => event.id),
    ["lagos-tech-meetup", "lagos-design-summit"],
  );
  assert.deepEqual(
    filterMockEvents(mockEvents, {
      from: "2027-01-21",
      to: "2027-01-21",
    }).map((event) => event.id),
    ["lagos-tech-meetup"],
  );
  assert.deepEqual(
    filterMockEvents([...mockEvents, noTiers], { maxPriceCents: 250000 }).map((event) => event.id),
    ["lagos-tech-meetup", "port-harcourt-food-festival"],
  );
  assert.deepEqual(
    filterMockEvents(mockEvents, { onlyAvailable: true }).map((event) => event.id),
    ["lagos-tech-meetup", "lagos-design-summit", "port-harcourt-food-festival"],
  );
  assert.deepEqual(mockEvents, original);
});

test("Build 6 S05 sorting is stable, returns a new list and handles empty results", () => {
  const events = [
    { ...mockEvents[0], id: "z", title: "Same", startsAt: "2027-01-21T17:00:00Z" },
    { ...mockEvents[0], id: "a", title: "Same", startsAt: "2027-01-21T17:00:00Z" },
    { ...mockEvents[0], id: "early", title: "Later title", startsAt: "2027-01-01T00:00:00Z" },
  ];
  const original = events.slice();
  const sorted = sortMockEvents(events, "date");

  assert.notEqual(sorted, events);
  assert.deepEqual(sorted.map((event) => event.id), ["early", "a", "z"]);
  assert.deepEqual(events, original);
  assert.deepEqual(sortMockEvents([], "price"), []);
  assert.deepEqual(sortMockEvents(mockEvents, "price").map((event) => event.id), [
    "port-harcourt-food-festival",
    "lagos-tech-meetup",
    "abuja-jazz-night",
    "lagos-design-summit",
  ]);
  assert.deepEqual(sortMockEvents(mockEvents, "availability").map((event) => event.id), [
    "port-harcourt-food-festival",
    "lagos-design-summit",
    "lagos-tech-meetup",
    "abuja-jazz-night",
  ]);
});

test("Build 6 S05 rejects invalid dates, price filters and sort options", () => {
  for (const from of ["2026-99-99", "2026-02-30T12:00:00Z", "2026-12-01T25:00:00Z"]) {
    assert.throws(
      () => filterMockEvents(mockEvents, { from }),
      (error) => assertCode(error, "VALIDATION"),
    );
  }
  assert.throws(
    () => filterMockEvents(mockEvents, { maxPriceCents: 1.5 }),
    (error) => assertCode(error, "VALIDATION"),
  );
  assert.throws(
    () => sortMockEvents(mockEvents, "unknown"),
    (error) => assertCode(error, "VALIDATION"),
  );
});

test("Build 6 S06 creates pending bookings, enforces quantity and seat limits", async () => {
  const api = createMockApi();
  const booking = await api.createBooking({ tierId: "lagos-general", quantity: 2 });
  assert.equal(booking.status, "pending");
  assert.equal(booking.quantity, 2);
  assert.equal(booking.amountCents, 500000);
  assert.equal((await api.getEvent("lagos-tech-meetup")).tiers[0].seatsLeft, 53);

  for (const quantity of [0, -1, 1.5, 11]) {
    await assert.rejects(
      api.createBooking({ tierId: "lagos-general", quantity }),
      (error) => assertCode(error, "VALIDATION"),
    );
  }
  await assert.rejects(
    api.createBooking({ tierId: "lagos-general", quantity: 56 }),
    (error) => assertCode(error, "VALIDATION"),
  );
  await assert.rejects(
    api.createBooking({ tierId: "abuja-balcony", quantity: 1 }),
    (error) => assertCode(error, "SOLD_OUT"),
  );
  assert.equal((await api.getEvent("lagos-tech-meetup")).tiers[0].seatsLeft, 53);
});

test("Build 6 S06 rejects a booking beyond the remaining seats without changing inventory", async () => {
  const oneSeatEvent = {
    ...mockEvents[0],
    id: "one-seat-event",
    tiers: [{
      ...mockEvents[0].tiers[0],
      id: "one-seat-tier",
      capacity: 3,
      sold: 2,
      seatsLeft: 1,
    }],
  };
  const api = createMockApi({ events: [oneSeatEvent] });
  const booking = await api.createBooking({ tierId: "one-seat-tier", quantity: 1 });
  assert.equal(booking.quantity, 1);
  await assert.rejects(
    api.createBooking({ tierId: "one-seat-tier", quantity: 2 }),
    (error) => assertCode(error, "SOLD_OUT"),
  );
  assert.equal((await api.getEvent("one-seat-event")).tiers[0].seatsLeft, 0);
});

test("Build 6 S06 cannot book a sold-out tier and respects the ten-ticket cap", async () => {
  const api = createMockApi();
  const soldOutEvent = await api.getEvent("abuja-jazz-night");
  const soldOutTier = soldOutEvent.tiers[0];
  assert.equal(soldOutTier.seatsLeft, 0);
  await assert.rejects(
    api.createBooking({ tierId: soldOutTier.id, quantity: 1 }),
    (error) => assertCode(error, "SOLD_OUT"),
  );

  const booking = await api.createBooking({ tierId: "lagos-general", quantity: 10 });
  assert.equal(booking.quantity, 10);
  assert.equal((await api.getEvent("lagos-tech-meetup")).tiers[0].seatsLeft, 45);
});

test("Build 6 S07 declined payment is retryable; paid and cancelled bookings cannot be paid", async () => {
  const api = createMockApi();
  const retryable = await api.createBooking({ tierId: "lagos-general", quantity: 1 });
  await assert.rejects(
    api.pay(retryable.reference, { paymentToken: "tok_declined" }),
    (error) => assertCode(error, "PAYMENT_DECLINED"),
  );
  assert.equal((await api.pay(retryable.reference, { paymentToken: "tok_success" })).status, "paid");
  await assert.rejects(
    api.pay(retryable.reference, { paymentToken: "tok_success" }),
    (error) => assertCode(error, "INVALID_TRANSITION"),
  );

  const cancelled = await api.createBooking({ tierId: "lagos-general", quantity: 1 });
  assert.equal((await api.cancelBooking(cancelled.reference)).status, "cancelled");
  await assert.rejects(
    api.pay(cancelled.reference, { paymentToken: "tok_success" }),
    (error) => assertCode(error, "INVALID_TRANSITION"),
  );
});

test("Build 6 checkout hold countdown expires at the boundary and releases seats", async () => {
  let time = Date.UTC(2027, 0, 1);
  const api = createMockApi({ now: () => time, holdDurationMs: 5000 });
  const booking = await api.createBooking({ tierId: "lagos-general", quantity: 2 });
  assert.equal(Date.parse(booking.holdExpiresAt), time + 5000);
  assert.equal((await api.getEvent("lagos-tech-meetup")).tiers[0].seatsLeft, 53);

  time += 4999;
  assert.equal((await api.expireBooking(booking.reference)).status, "pending");
  time += 1;
  const expired = await api.expireBooking(booking.reference);
  assert.equal(expired.status, "cancelled");
  assert.equal(expired.holdExpired, true);
  assert.equal((await api.getEvent("lagos-tech-meetup")).tiers[0].seatsLeft, 55);
  await assert.rejects(
    api.pay(booking.reference, { paymentToken: "tok_success" }),
    (error) => assertCode(error, "INVALID_TRANSITION"),
  );
});

test("Build 6 pages and browser modules are served as static files", async () => {
  const server = createApp({ tokenSecret: TEST_SECRET });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    const homeHtml = await home.text();
    assert.match(homeHtml, /home-hero/);
    assert.match(homeHtml, /alt="A crowd enjoying a live music performance/);
    assert.match(homeHtml, /data-src="https:\/\/images\.unsplash\.com\//);
    assert.match(homeHtml, /href="#events">Explore events/);
    assert.match(homeHtml, /id="events"/);
    assert.match(homeHtml, /id="search-form"/);

    const eventPage = await fetch(`${baseUrl}/event.html`);
    assert.equal(eventPage.status, 200);
    assert.match(await eventPage.text(), /checkout-panel/);

    for (const pageModule of ["home.js", "event.js"]) {
      const module = await fetch(`${baseUrl}/js/pages/${pageModule}`);
      assert.equal(module.status, 200);
      assert.match(module.headers.get("content-type"), /javascript/);
      const pageSource = await module.text();
      assert.doesNotMatch(pageSource, /\bfetch\s*\(/);
      assert.doesNotMatch(pageSource, /innerHTML/);
      if (pageModule === "home.js") {
        assert.match(pageSource, /event-card-media/);
        assert.match(pageSource, /has-image-fallback/);
        assert.match(pageSource, /event\.coverImageUrl/);
        assert.match(pageSource, /alt: `\$\{event\.title\} event cover image`/);
        assert.doesNotMatch(pageSource, /photoForEvent|EVENT_PHOTOS/);
        assert.match(pageSource, /heroImage\.src = heroImage\.dataset\.src/);
      }
    }

    const styles = await fetch(`${baseUrl}/css/styles.css`);
    assert.equal(styles.status, 200);
    assert.match(styles.headers.get("content-type"), /text\/css/);
    assert.match(await styles.text(), /\.home-event-grid/);
  } finally {
    server.close();
    await once(server, "close");
  }
});
