import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createManualClock } from "../src/lib/clock.js";
import { calculateRefund } from "../src/domain/refundPolicy.js";
import { createMaintenanceJob } from "../src/jobs/maintenance.js";
import { createMockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOLD_MS = 15 * 60 * 1000;
const INITIAL_TIME = "2026-06-01T12:00:00.000Z";

function expectCode(code) {
  return (error) => error?.code === code;
}

async function createBookingEnvironment({
  repository = createMemoryRepository(),
  clock = createManualClock(INITIAL_TIME),
  startsInMs = 10 * DAY_MS,
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  const events = createEventService(repository);
  const event = await events.create(
    {
      title: "Build 8 Event",
      city: "Lagos",
      venue: "Hall",
      startsAt: new Date(clock.now().getTime() + startsInMs).toISOString(),
    },
    "organizer",
  );
  const tier = await events.addTier(
    event.id,
    { name: "General", priceCents: 1001, capacity: 3 },
    "organizer",
  );
  const bookings = createBookingService(repository, paymentGateway, { clock });
  return { repository, clock, event, tier, bookings, paymentGateway };
}

test("refund policy honors every documented boundary and floors whole cents", () => {
  const now = new Date(INITIAL_TIME);
  const cases = [
    [7 * DAY_MS, 1001],
    [7 * DAY_MS - 60 * 60 * 1000, 500],
    [2 * DAY_MS, 500],
    [2 * DAY_MS - 60 * 60 * 1000, 0],
  ];

  for (const [timeUntilStart, expected] of cases) {
    assert.equal(
      calculateRefund({
        amountCents: 1001,
        startsAt: new Date(now.getTime() + timeUntilStart),
        now,
      }),
      expected,
    );
  }
  assert.throws(
    () =>
      calculateRefund({
        amountCents: 1001,
        startsAt: now,
        now,
      }),
    expectCode("EVENT_STARTED"),
  );
});

test("paid cancellation refunds once and releases its seats atomically", async () => {
  const refunds = new Map();
  let gatewayCalls = 0;
  const paymentGateway = {
    async charge() {
      return { status: "success" };
    },
    async refund(reference, amountCents) {
      gatewayCalls += 1;
      if (!refunds.has(reference)) {
        refunds.set(reference, amountCents);
      }
      return { status: "success" };
    },
  };
  const environment = await createBookingEnvironment({
    startsInMs: 3 * DAY_MS,
    paymentGateway,
  });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  await environment.bookings.pay(
    booking.reference,
    { paymentToken: "tok_success" },
    "attendee",
  );
  const secondBookingService = createBookingService(
    environment.repository,
    paymentGateway,
    { clock: environment.clock },
  );

  const results = await Promise.allSettled([
    environment.bookings.cancel(booking.reference, "attendee"),
    secondBookingService.cancel(booking.reference, "attendee"),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(refunds.size, 1);
  assert.equal(refunds.get(booking.reference), 500);
  assert.equal(gatewayCalls, 1);

  const tier = (await environment.repository.findTierById(environment.tier.id)).tier;
  const savedBooking = await environment.repository.findBookingByReference(
    booking.reference,
  );
  assert.equal(tier.sold, 0);
  assert.equal(savedBooking.status, "refunded");
  assert.equal(savedBooking.refundAmountCents, 500);
});

test("full and zero-refund paid cancellations still release seats once", async () => {
  for (const [startsInMs, expectedRefund, expectedStatus] of [
    [10 * DAY_MS, 1001, "refunded"],
    [DAY_MS, 0, "cancelled"],
  ]) {
    const environment = await createBookingEnvironment({ startsInMs });
    const booking = await environment.bookings.book(
      { tierId: environment.tier.id, quantity: 1 },
      "attendee",
    );
    await environment.bookings.pay(
      booking.reference,
      { paymentToken: "tok_success" },
      "attendee",
    );

    const cancelled = await environment.bookings.cancel(
      booking.reference,
      "attendee",
    );
    assert.equal(cancelled.status, expectedStatus);
    assert.equal(cancelled.refundAmountCents, expectedRefund);
    assert.equal(
      (await environment.repository.findTierById(environment.tier.id)).tier.sold,
      0,
    );
  }
});

test("an event that has started cannot be cancelled for a refund", async () => {
  const environment = await createBookingEnvironment({ startsInMs: DAY_MS });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  await environment.bookings.pay(
    booking.reference,
    { paymentToken: "tok_success" },
    "attendee",
  );
  environment.clock.set(
    new Date(INITIAL_TIME).getTime() + DAY_MS + 1,
  );

  await assert.rejects(
    environment.bookings.cancel(booking.reference, "attendee"),
    expectCode("EVENT_STARTED"),
  );
  const tier = (await environment.repository.findTierById(environment.tier.id)).tier;
  assert.equal(tier.sold, 1);
});

test("maintenance expires unpaid bookings once and expired bookings cannot be paid", async () => {
  const environment = await createBookingEnvironment({ startsInMs: 30 * DAY_MS });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  const maintenance = createMaintenanceJob(environment.repository, {
    clock: environment.clock,
    holdDurationMs: HOLD_MS,
  });
  environment.clock.advance(HOLD_MS);

  const firstRun = await maintenance.run();
  const secondRun = await maintenance.run();
  assert.equal(firstRun.expiredCount, 1);
  assert.equal(secondRun.expiredCount, 0);
  assert.equal(
    (await environment.repository.findBookingByReference(booking.reference)).status,
    "cancelled",
  );
  assert.equal(
    (await environment.repository.findTierById(environment.tier.id)).tier.sold,
    0,
  );
  await assert.rejects(
    environment.bookings.pay(
      booking.reference,
      { paymentToken: "tok_success" },
      "attendee",
    ),
    expectCode("BOOKING_EXPIRED"),
  );
});

test("maintenance does not expire paid bookings", async () => {
  const environment = await createBookingEnvironment({ startsInMs: 30 * DAY_MS });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  await environment.bookings.pay(
    booking.reference,
    { paymentToken: "tok_success" },
    "attendee",
  );
  environment.clock.advance(HOLD_MS + 1);

  const result = await createMaintenanceJob(environment.repository, {
    clock: environment.clock,
    holdDurationMs: HOLD_MS,
  }).run();

  assert.equal(result.expiredCount, 0);
  assert.equal(
    (await environment.repository.findBookingByReference(booking.reference)).status,
    "paid",
  );
  assert.equal(
    (await environment.repository.findTierById(environment.tier.id)).tier.sold,
    1,
  );
});

test("expiry skips a booking while its payment attempt is in progress", async () => {
  let resolveCharge;
  const paymentGateway = {
    charge() {
      return new Promise((resolve) => {
        resolveCharge = resolve;
      });
    },
  };
  const environment = await createBookingEnvironment({
    startsInMs: 30 * DAY_MS,
    paymentGateway,
  });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  const payment = environment.bookings.pay(
    booking.reference,
    { paymentToken: "tok_success" },
    "attendee",
  );

  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (
      (await environment.repository.findBookingByReference(booking.reference))
        .paymentInProgress
    ) {
      break;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(
    (await environment.repository.findBookingByReference(booking.reference))
      .paymentInProgress,
    true,
  );
  environment.clock.advance(HOLD_MS - 1);
  const maintenance = await createMaintenanceJob(environment.repository, {
    clock: environment.clock,
    holdDurationMs: HOLD_MS,
  }).run();
  assert.equal(maintenance.expiredCount, 0);

  resolveCharge({ status: "success" });
  assert.equal((await payment).status, "paid");
});

test("expiry reclaims a stale payment claim once the booking hold has elapsed", async () => {
  const environment = await createBookingEnvironment({ startsInMs: 30 * DAY_MS });
  const booking = await environment.bookings.book(
    { tierId: environment.tier.id, quantity: 1 },
    "attendee",
  );
  await environment.repository.claimBookingForPayment(booking.reference);
  environment.clock.advance(HOLD_MS + 1);

  const result = await createMaintenanceJob(environment.repository, {
    clock: environment.clock,
    holdDurationMs: HOLD_MS,
  }).run();

  assert.equal(result.expiredCount, 1);
  const expired = await environment.repository.findBookingByReference(
    booking.reference,
  );
  assert.equal(expired.status, "cancelled");
  assert.equal(expired.paymentInProgress, false);
  assert.equal(
    (await environment.repository.findTierById(environment.tier.id)).tier.sold,
    0,
  );
});

test("SQLite migration preserves legacy bookings and adds expiry metadata", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-build8-migration-"));
  const databasePath = resolve(directory, "ticketing.db");
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, role TEXT);
    CREATE TABLE events (
      id TEXT PRIMARY KEY, organizer_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, city TEXT NOT NULL, venue TEXT NOT NULL,
      starts_at TEXT NOT NULL, status TEXT NOT NULL
    );
    CREATE TABLE ticket_tiers (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
      name TEXT NOT NULL, price_cents INTEGER NOT NULL,
      capacity INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE bookings (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      event_id TEXT NOT NULL REFERENCES events(id),
      tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
      quantity INTEGER NOT NULL, amount_cents INTEGER NOT NULL, status TEXT NOT NULL
    );
    INSERT INTO users (id, name, email, role) VALUES
      ('organizer', 'Organizer', 'organizer@example.com', 'organizer'),
      ('attendee', 'Attendee', 'attendee@example.com', 'attendee');
    INSERT INTO events VALUES
      ('event', 'organizer', 'Legacy event', 'Lagos', 'Hall',
       '2027-01-01T12:00:00Z', 'PUBLISHED');
    INSERT INTO ticket_tiers VALUES
      ('tier', 'event', 'General', 1000, 3, 1);
    INSERT INTO bookings VALUES
      ('booking', 'LEGACY-REF', 'attendee', 'event', 'tier', 1, 1000, 'pending');
  `);
  legacyDatabase.close();

  try {
    const repository = createSqliteRepository(databasePath);
    try {
      const event = await repository.findEventById("event");
      const booking = await repository.findBookingByReference("LEGACY-REF");
      assert.equal(event.title, "Legacy event");
      assert.equal(event.tiers.get("tier").sold, 1);
      assert.equal(booking.status, "pending");
      assert.equal(Number.isNaN(new Date(booking.createdAt).getTime()), false);
      assert.equal(booking.expiredAt, null);
      assert.equal(booking.refundAmountCents, 0);
      assert.equal(booking.paymentInProgress, false);
      assert.equal(booking.refundClaimed, false);
    } finally {
      await repository.close();
    }
  } finally {
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
});
