import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { newId, newReference } from "../src/domain/ids.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { openDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { DomainError } from "../src/domain/errors.js";

const ATTEMPTS = 50;
const temporaryDirectory = await mkdtemp(
  resolve(tmpdir(), "ticketing-oversell-"),
);
const unsafePath = resolve(temporaryDirectory, "unsafe.db");
const fixedPath = resolve(temporaryDirectory, "fixed.db");
let fixedRepository;
let unsafeDatabase = null;

async function createOneSeatEvent(databasePath) {
  const repository = createSqliteRepository(databasePath);
  const service = createEventService(repository);
  const event = await service.create(
    {
      title: "Last Seat Race",
      city: "Lagos",
      venue: "Test Arena",
      startsAt: "2026-12-05T17:00:00Z",
    },
    "race-organizer",
  );
  const tier = await service.addTier(
    event.id,
    { name: "Last Seat", priceCents: 500000, capacity: 1 },
    "race-organizer",
  );
  await service.publish(event.id, "race-organizer");
  return { repository, event, tier };
}

try {
  const unsafe = await createOneSeatEvent(unsafePath);
  const snapshots = await Promise.all(
    Array.from({ length: ATTEMPTS }, () =>
      unsafe.repository.findTierById(unsafe.tier.id),
    ),
  );
  await unsafe.repository.close();

  unsafeDatabase = openDatabase(unsafePath);
  const insertBooking = unsafeDatabase.prepare(`
    INSERT INTO bookings (
      id, reference, user_id, event_id, tier_id, quantity, amount_cents, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ensureUser = unsafeDatabase.prepare(
    "INSERT OR IGNORE INTO users (id) VALUES (?)",
  );
  const unsafeSoldWrite = unsafeDatabase.prepare(
    "UPDATE ticket_tiers SET sold = ? WHERE id = ?",
  );

  for (let index = 0; index < snapshots.length; index += 1) {
    const { event, tier } = snapshots[index];
    const attendeeId = `unsafe-attendee-${index}`;
    ensureUser.run(attendeeId);
    insertBooking.run(
      newId(),
      newReference(),
      attendeeId,
      event.id,
      tier.id,
      1,
      tier.priceKobo,
      "pending",
    );
    unsafeSoldWrite.run(tier.sold + 1, tier.id);
  }

  const unsafeBookingCount = Number(
    unsafeDatabase.prepare("SELECT COUNT(*) AS count FROM bookings").get().count,
  );
  const unsafeSold = Number(
    unsafeDatabase
      .prepare("SELECT sold FROM ticket_tiers WHERE id = ?")
      .get(unsafe.tier.id).sold,
  );
  unsafeDatabase.close();
  unsafeDatabase = null;
  console.log(
    `Before atomic fix: ${unsafeBookingCount} bookings accepted for 1 seat; sold stored as ${unsafeSold} because each stale snapshot overwrote it.`,
  );

  const fixed = await createOneSeatEvent(fixedPath);
  fixedRepository = fixed.repository;
  const bookingService = createBookingService(fixed.repository, {
    async charge() {
      return { status: "success" };
    },
  });
  const outcomes = await Promise.allSettled(
    Array.from({ length: ATTEMPTS }, (_, index) =>
      bookingService.book(
        { tierId: fixed.tier.id, quantity: 1 },
        `fixed-attendee-${index}`,
      ),
    ),
  );
  const succeeded = outcomes.filter(
    (outcome) => outcome.status === "fulfilled",
  ).length;
  const soldOut = outcomes.filter(
    (outcome) =>
      outcome.status === "rejected" &&
      outcome.reason instanceof DomainError &&
      outcome.reason.code === "SOLD_OUT",
  ).length;
  const unexpected = outcomes.filter(
    (outcome) =>
      outcome.status === "rejected" &&
      !(outcome.reason instanceof DomainError &&
        outcome.reason.code === "SOLD_OUT"),
  );
  if (unexpected.length > 0) {
    throw unexpected[0].reason;
  }

  const finalTier = await fixed.repository.findTierById(fixed.tier.id);
  const finalBookings = await fixed.repository.listBookings();
  if (succeeded !== 1 || soldOut !== 49 || finalTier.tier.sold !== 1 || finalBookings.length !== 1) {
    throw new Error(
      `Atomic booking verification failed: ${succeeded} succeeded, ${soldOut} sold out, ${finalBookings.length} bookings, ${finalTier.tier.sold} sold.`,
    );
  }
  console.log(
    `After atomic fix: ${succeeded} booking succeeded, ${soldOut} got SOLD_OUT, and ${finalTier.tier.sold} of 1 seats sold.`,
  );
} finally {
  if (unsafeDatabase !== null) {
    unsafeDatabase.close();
  }
  if (fixedRepository !== undefined) {
    await fixedRepository.close();
  }
  await rm(unsafePath, { force: true });
  await rm(fixedPath, { force: true });
  await rmdir(temporaryDirectory);
}
