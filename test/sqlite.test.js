import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/db/connection.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createApp } from "../src/http/app.js";
import { createApiRouter } from "../src/http/routes.js";
import { createAuthService } from "../src/services/authService.js";

const TEST_SECRET = "test-only-token-secret-with-enough-length";
async function withTemporaryDatabase(run) {
  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-sqlite-test-"));
  const databasePath = resolve(directory, "ticketing.db");
  try {
    await run(databasePath);
  } finally {
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
}

test("SQLite schema enforces foreign keys, unique references and capacity checks", () => {
  const database = openDatabase(":memory:");
  try {
    database.prepare("INSERT INTO users (id) VALUES (?)").run("organizer");
    database.prepare("INSERT INTO users (id) VALUES (?)").run("attendee");
    database
      .prepare(`
        INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run("event-1", "organizer", "Concert", "Lagos", "Hall", "2026-12-05", "DRAFT");
    assert.throws(
      () =>
        database
          .prepare(`
            INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run("event-invalid", "missing-user", "Concert", "Lagos", "Hall", "2026-12-05", "DRAFT"),
      /FOREIGN KEY constraint failed/,
    );

    database
      .prepare(`
        INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run("tier-1", "event-1", "General", 500000, 1, 0);
    assert.throws(
      () =>
        database
          .prepare("UPDATE ticket_tiers SET sold = ? WHERE id = ?")
          .run(2, "tier-1"),
      /CHECK constraint failed/,
    );

    const insertBooking = database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, event_id, tier_id, quantity, amount_cents, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertBooking.run(
      "booking-1",
      "REF-1",
      "attendee",
      "event-1",
      "tier-1",
      1,
      500000,
      "pending",
    );
    assert.throws(
      () =>
        insertBooking.run(
          "booking-2",
          "REF-1",
          "attendee",
          "event-1",
          "tier-1",
          1,
          500000,
          "pending",
        ),
      /UNIQUE constraint failed/,
    );
  } finally {
    database.close();
  }
});

test("SQLite data and booking inventory survive closing and reopening the database", async () => {
  await withTemporaryDatabase(async (databasePath) => {
    let repository = createSqliteRepository(databasePath);
    const eventService = createEventService(repository);
    const event = await eventService.create(
      {
        title: "Persistent Meetup",
        city: "Lagos",
        venue: "Hall",
        startsAt: "2026-12-05T17:00:00Z",
        description: "A persistent event description.",
        category: "Technology",
        coverImageUrl: "https://images.example.com/meetup.jpg",
      },
      "organizer",
    );
    const tier = await eventService.addTier(
      event.id,
      { name: "General", priceCents: 500000, capacity: 4 },
      "organizer",
    );
    await eventService.publish(event.id, "organizer");
    const bookingService = createBookingService(repository, {
      async charge() {
        return { status: "success" };
      },
    });
    const booking = await bookingService.book(
      { tierId: tier.id, quantity: 2 },
      "attendee",
    );
    await eventService.update(
      event.id,
      {
        title: "Updated Persistent Meetup",
        city: "Abuja",
        venue: "Updated Hall",
        startsAt: "2027-01-15T17:00:00Z",
      },
      "organizer",
    );
    await repository.close();

    repository = createSqliteRepository(databasePath);
    try {
      const restoredEvent = await repository.findEventById(event.id);
      const restoredTier = restoredEvent.tiers.get(tier.id);
      const restoredBooking = await repository.findBookingByReference(
        booking.reference,
      );

      assert.equal(restoredEvent.status, "PUBLISHED");
      assert.equal(restoredEvent.title, "Updated Persistent Meetup");
      assert.equal(restoredEvent.city, "Abuja");
      assert.equal(restoredEvent.venue, "Updated Hall");
      assert.equal(restoredEvent.date, "2027-01-15T17:00:00Z");
      assert.equal(restoredEvent.description, "A persistent event description.");
      assert.equal(restoredEvent.category, "Technology");
      assert.equal(restoredEvent.coverImageUrl, "https://images.example.com/meetup.jpg");
      assert.equal(restoredTier.sold, 2);
      assert.equal(restoredTier.seatsLeft, 2);
      assert.equal(restoredBooking.status, "pending");
      assert.equal(restoredBooking.totalPriceKobo, 1000000);
    } finally {
      await repository.close();
    }
  });
});

test("SQLite migration adds event preview fields without losing legacy event data", async () => {
  await withTemporaryDatabase(async (databasePath) => {
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT,
        email TEXT UNIQUE,
        role TEXT,
        password_salt TEXT,
        password_hash TEXT
      );
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        organizer_id TEXT NOT NULL REFERENCES users(id),
        title TEXT NOT NULL,
        city TEXT NOT NULL,
        venue TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        status TEXT NOT NULL
      );
      INSERT INTO users (id, name, email, role)
      VALUES ('legacy-organizer', 'Legacy Organizer', 'legacy@example.com', 'organizer');
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (
        'legacy-event',
        'legacy-organizer',
        'Legacy Event',
        'Lagos',
        'Old Hall',
        '2026-12-05T17:00:00Z',
        'PUBLISHED'
      );
    `);
    legacy.close();

    const migrated = openDatabase(databasePath);
    try {
      const event = migrated
        .prepare("SELECT * FROM events WHERE id = ?")
        .get("legacy-event");
      assert.equal(event.title, "Legacy Event");
      assert.equal(event.city, "Lagos");
      assert.equal(event.venue, "Old Hall");
      assert.equal(event.status, "PUBLISHED");
      assert.equal(event.description, "");
      assert.equal(event.category, "");
      assert.equal(event.cover_image_url, "");
    } finally {
      migrated.close();
    }
  });
});

test("API event data remains available after the HTTP server and repository restart", async () => {
  await withTemporaryDatabase(async (databasePath) => {
    let repository = createSqliteRepository(databasePath);
    const organizer = await createAuthService(repository, TEST_SECRET).signup({
      email: "persistent-organizer@example.com",
      password: "persistent-test-password",
      role: "organizer",
    });
    let server = createApp({
      router: createApiRouter({ repository, tokenSecret: TEST_SECRET }),
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const firstAddress = server.address();
    const createdResponse = await fetch(
      `http://127.0.0.1:${firstAddress.port}/api/events`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${organizer.token}`,
        },
        body: JSON.stringify({
          title: "Server Restart Meetup",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2026-12-05T17:00:00Z",
        }),
      },
    );
    assert.equal(createdResponse.status, 201);
    const createdEvent = await createdResponse.json();
    await new Promise((resolveClose, rejectClose) =>
      server.close((error) => error ? rejectClose(error) : resolveClose()),
    );
    await repository.close();

    repository = createSqliteRepository(databasePath);
    server = createApp({
      router: createApiRouter({ repository, tokenSecret: TEST_SECRET }),
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const secondAddress = server.address();
    try {
      const restoredResponse = await fetch(
        `http://127.0.0.1:${secondAddress.port}/api/events/${createdEvent.id}`,
      );
      assert.equal(restoredResponse.status, 200);
      const restoredEvent = await restoredResponse.json();
      assert.equal(restoredEvent.id, createdEvent.id);
      assert.equal(restoredEvent.title, "Server Restart Meetup");
      assert.equal(restoredEvent.status, "draft");
    } finally {
      await new Promise((resolveClose, rejectClose) =>
        server.close((error) => error ? rejectClose(error) : resolveClose()),
      );
      await repository.close();
    }
  });
});

test("SQLite reserveSeats and releaseSeats return changed-row counts", async () => {
  await withTemporaryDatabase(async (databasePath) => {
    const repository = createSqliteRepository(databasePath);
    try {
      const eventService = createEventService(repository);
      const event = await eventService.create(
        {
          title: "Capacity Test",
          city: "Lagos",
          venue: "Hall",
          startsAt: "2026-12-05",
        },
        "organizer",
      );
      const tier = await eventService.addTier(
        event.id,
        { name: "One Seat", priceCents: 100, capacity: 1 },
        "organizer",
      );

      assert.equal(await repository.reserveSeats(tier.id, 1), 1);
      assert.equal(await repository.reserveSeats(tier.id, 1), 0);
      assert.equal(await repository.releaseSeats(tier.id, 1), 1);
      assert.equal(await repository.releaseSeats(tier.id, 1), 0);
    } finally {
      await repository.close();
    }
  });
});
