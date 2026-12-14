import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createManualClock } from "../src/lib/clock.js";
import { createMaintenanceJob } from "../src/jobs/maintenance.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createSeatService } from "../src/services/seatService.js";
import { createWaitlistService } from "../src/services/waitlistService.js";

const INITIAL_TIME = "2026-06-01T12:00:00.000Z";
const OFFER_MS = 10 * 60 * 1000;

async function withRepositories(run) {
  const memory = createMemoryRepository();
  await run("memory", memory);

  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-build8-waitlist-"));
  const databasePath = resolve(directory, "ticketing.db");
  const sqlite = createSqliteRepository(databasePath);
  try {
    await run("sqlite", sqlite);
  } finally {
    await sqlite.close();
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
}

async function prepare(repository) {
  const clock = createManualClock(INITIAL_TIME);
  const events = createEventService(repository);
  const event = await events.create(
    {
      title: "Waitlist Event",
      city: "Lagos",
      venue: "Hall",
      startsAt: "2027-01-01T12:00:00.000Z",
    },
    "organizer",
  );
  const tier = await events.addTier(
    event.id,
    { name: "General", priceCents: 1001, capacity: 2 },
    "organizer",
  );
  const seatService = createSeatService(repository, {
    clock,
    offerDurationMs: OFFER_MS,
  });
  const waitlist = createWaitlistService(repository, { clock, seatService });
  return { clock, events, event, tier, seatService, waitlist };
}

function expectCode(code) {
  return (error) => error?.code === code;
}

for (const repositoryName of ["memory", "SQLite"]) {
  test(`${repositoryName} waitlist is sold-out-only and rejects duplicate attendees`, async () => {
    await withRepositories(async (name, repository) => {
      if (name !== repositoryName) return;
      const { event, tier, waitlist } = await prepare(repository);
      await assert.rejects(
        waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-a"),
        expectCode("NOT_SOLD_OUT"),
      );
      await repository.reserveSeats(tier.id, 2);

      const joined = await waitlist.join(
        { tierId: tier.id, quantity: 1 },
        "attendee-a",
      );
      assert.equal(joined.status, "queued");
      await assert.rejects(
        waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-a"),
        expectCode("ALREADY_ON_WAITLIST"),
      );
      assert.equal((await repository.findEventById(event.id)).tiers.get(tier.id).sold, 2);
    });
  });

  test(`${repositoryName} offers seats FIFO, holds them, and passes expired offers on`, async () => {
    await withRepositories(async (name, repository) => {
      if (name !== repositoryName) return;
      const { clock, tier, seatService, waitlist } = await prepare(repository);
      await repository.reserveSeats(tier.id, 2);
      await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-a");
      await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-b");
      await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-c");

      await repository.releaseSeats(tier.id, 1);
      const firstOffer = await seatService.offerNext(tier.id);
      assert.equal(firstOffer.userId, "attendee-a");
      assert.equal(
        new Date(firstOffer.expiresAt).getTime() - clock.now().getTime(),
        OFFER_MS,
      );
      assert.equal(await seatService.offerNext(tier.id), null);
      assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);
      assert.equal((await waitlist.listOffers("attendee-b")).length, 0);

      clock.advance(OFFER_MS);
      const maintenance = createMaintenanceJob(repository, {
        clock,
        holdDurationMs: 15 * 60 * 1000,
        seatService,
      });
      const run = await maintenance.run();
      assert.deepEqual(run.expiredOfferTierIds, [tier.id]);
      assert.equal(run.offers.length, 1);
      assert.equal(run.offers[0].userId, "attendee-b");
      await assert.rejects(
        waitlist.accept(firstOffer.id, "attendee-a"),
        expectCode("OFFER_EXPIRED"),
      );
      assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);
    });
  });

  test(`${repositoryName} offer acceptance creates a pending booking without reserving twice`, async () => {
    await withRepositories(async (name, repository) => {
      if (name !== repositoryName) return;
      const { clock, tier, seatService, waitlist } = await prepare(repository);
      await repository.reserveSeats(tier.id, 2);
      await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-a");
      await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-b");
      await repository.releaseSeats(tier.id, 1);
      const offer = await seatService.offerNext(tier.id);

      const booking = await waitlist.accept(offer.id, "attendee-a");
      assert.equal(booking.status, "pending");
      assert.equal(booking.userId, "attendee-a");
      assert.equal(booking.quantity, 1);
      assert.equal(booking.amountCents, 1001);
      assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);

      const bookings = createBookingService(
        repository,
        {
          async charge() {
            return { status: "success" };
          },
        },
        { clock, onSeatsFreed: seatService.offerNext },
      );
      await bookings.cancel(booking.reference, "attendee-a");
      const nextOffers = await waitlist.listOffers("attendee-b");
      assert.equal(nextOffers.length, 1);
      assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);
    });
  });
}

test("SQLite waitlist entries, active offers, and accepted bookings survive restart", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-build8-persistence-"));
  const databasePath = resolve(directory, "ticketing.db");
  const clock = createManualClock(INITIAL_TIME);
  let repository = createSqliteRepository(databasePath);

  try {
    const { tier, waitlist, seatService } = await prepare(repository);
    await repository.reserveSeats(tier.id, 2);
    await waitlist.join({ tierId: tier.id, quantity: 1 }, "attendee-a");
    await repository.releaseSeats(tier.id, 1);
    const offer = await seatService.offerNext(tier.id);
    await repository.close();

    repository = createSqliteRepository(databasePath);
    const restartedSeatService = createSeatService(repository, { clock });
    const restartedWaitlist = createWaitlistService(repository, {
      clock,
      seatService: restartedSeatService,
    });
    const offers = await restartedWaitlist.listOffers("attendee-a");
    assert.equal(offers.length, 1);
    assert.equal(offers[0].id, offer.id);
    assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);

    const booking = await restartedWaitlist.accept(offer.id, "attendee-a");
    await repository.close();
    repository = createSqliteRepository(databasePath);
    assert.equal(
      (await repository.findBookingByReference(booking.reference)).status,
      "pending",
    );
    assert.equal((await repository.findTierById(tier.id)).tier.sold, 2);
  } finally {
    await repository.close();
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
});
