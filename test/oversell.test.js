import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { DomainError } from "../src/domain/errors.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";

test("50 simultaneous SQLite bookings for the last seat allow exactly one", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-oversell-test-"));
  const databasePath = resolve(directory, "ticketing.db");
  const repository = createSqliteRepository(databasePath);

  try {
    const eventService = createEventService(repository);
    const event = await eventService.create(
      {
        title: "Last Seat",
        city: "Lagos",
        venue: "Arena",
        startsAt: "2026-12-05",
      },
      "organizer",
    );
    const tier = await eventService.addTier(
      event.id,
      { name: "General", priceCents: 500000, capacity: 1 },
      "organizer",
    );
    await eventService.publish(event.id, "organizer");

    const bookingService = createBookingService(repository, {
      async charge() {
        return { status: "success" };
      },
    });
    const outcomes = await Promise.allSettled(
      Array.from({ length: 50 }, (_, index) =>
        bookingService.book(
          { tierId: tier.id, quantity: 1 },
          `attendee-${index}`,
        ),
      ),
    );
    const successes = outcomes.filter(
      (outcome) => outcome.status === "fulfilled",
    );
    const soldOutErrors = outcomes.filter(
      (outcome) =>
        outcome.status === "rejected" &&
        outcome.reason instanceof DomainError &&
        outcome.reason.code === "SOLD_OUT",
    );
    const unexpectedErrors = outcomes.filter(
      (outcome) =>
        outcome.status === "rejected" &&
        !(outcome.reason instanceof DomainError &&
          outcome.reason.code === "SOLD_OUT"),
    );
    const persistedTier = await repository.findTierById(tier.id);
    const persistedBookings = await repository.listBookings();

    assert.deepEqual(unexpectedErrors, []);
    assert.equal(successes.length, 1);
    assert.equal(soldOutErrors.length, 49);
    assert.equal(persistedTier.tier.sold, 1);
    assert.equal(persistedTier.tier.sold <= persistedTier.tier.capacity, true);
    assert.equal(persistedBookings.length, 1);
  } finally {
    await repository.close();
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
});
