import { WaitlistQueue } from "../domain/waitlistQueue.js";
import { openDatabase } from "../db/connection.js";

function eventFromRow(row, tiers) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    date: row.starts_at,
    status: row.status,
    tiers: new Map(
      tiers.map((tier) => [
        tier.id,
        {
          id: tier.id,
          name: tier.name,
          priceKobo: tier.price_cents,
          capacity: tier.capacity,
          sold: tier.sold,
          waitlist: new WaitlistQueue(),
          get seatsLeft() {
            return this.capacity - this.sold;
          },
        },
      ]),
    ),
  };
}

function bookingFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    ticketCount: row.quantity,
    totalPriceKobo: row.amount_cents,
    status: row.status,
    cancelled: row.status === "cancelled",
  };
}

export function createSqliteRepository(databasePath) {
  const database = openDatabase(databasePath);

  const statements = {
    userById: database.prepare("SELECT * FROM users WHERE id = ?"),
    userByEmail: database.prepare("SELECT * FROM users WHERE email = ?"),
    saveUser: database.prepare(`
      INSERT INTO users (
        id, name, email, role, password_salt, password_hash
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        email = excluded.email,
        role = excluded.role,
        password_salt = excluded.password_salt,
        password_hash = excluded.password_hash
    `),
    ensureUser: database.prepare(
      "INSERT OR IGNORE INTO users (id) VALUES (?)",
    ),
    eventById: database.prepare("SELECT * FROM events WHERE id = ?"),
    allEvents: database.prepare("SELECT * FROM events ORDER BY rowid"),
    tiersByEvent: database.prepare(
      "SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid",
    ),
    tierById: database.prepare("SELECT * FROM ticket_tiers WHERE id = ?"),
    eventByTier: database.prepare(
      "SELECT event_id FROM ticket_tiers WHERE id = ?",
    ),
    saveEvent: database.prepare(`
      INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        organizer_id = excluded.organizer_id,
        title = excluded.title,
        city = excluded.city,
        venue = excluded.venue,
        starts_at = excluded.starts_at,
        status = excluded.status
    `),
    saveTier: database.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        event_id = excluded.event_id,
        name = excluded.name,
        price_cents = excluded.price_cents,
        capacity = excluded.capacity,
        sold = excluded.sold
    `),
    bookingsByReference: database.prepare(
      "SELECT * FROM bookings WHERE reference = ?",
    ),
    allBookings: database.prepare("SELECT * FROM bookings ORDER BY rowid"),
    saveBooking: database.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, event_id, tier_id, quantity, amount_cents, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(reference) DO UPDATE SET
        user_id = excluded.user_id,
        event_id = excluded.event_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        amount_cents = excluded.amount_cents,
        status = excluded.status
    `),
    reserveSeats: database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE id = ? AND sold + ? <= capacity
    `),
    releaseSeats: database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold - ?
      WHERE id = ? AND sold >= ?
    `),
  };

  function loadEvent(eventId) {
    const row = statements.eventById.get(eventId);
    if (!row) {
      return null;
    }
    return eventFromRow(row, statements.tiersByEvent.all(eventId));
  }

  function authUserFromRow(row) {
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      passwordSalt: row.password_salt,
      passwordHash: row.password_hash,
    };
  }

  return {
    async findUserById(userId) {
      return authUserFromRow(statements.userById.get(userId));
    },

    async findUserByEmail(email) {
      return authUserFromRow(statements.userByEmail.get(email));
    },

    async saveUser(user) {
      try {
        statements.saveUser.run(
          user.id,
          user.name ?? null,
          user.email,
          user.role,
          user.passwordSalt,
          user.passwordHash,
        );
      } catch (error) {
        if (error?.message?.includes("UNIQUE constraint failed")) {
          const duplicate = new Error("Email already registered");
          duplicate.code = "EMAIL_TAKEN";
          throw duplicate;
        }
        throw error;
      }
      return user;
    },

    async findEventById(eventId) {
      return loadEvent(eventId);
    },

    async listEvents() {
      return statements.allEvents.all().map((row) =>
        eventFromRow(row, statements.tiersByEvent.all(row.id)),
      );
    },

    async saveEvent(event) {
      statements.ensureUser.run(event.organizerId);
      statements.saveEvent.run(
        event.id,
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.status,
      );
      for (const tier of event.tiers.values()) {
        await this.saveTier(event.id, tier);
      }
      return event;
    },

    async saveTier(eventId, tier) {
      statements.saveTier.run(
        tier.id,
        eventId,
        tier.name,
        tier.priceKobo,
        tier.capacity,
        tier.sold,
      );
      return tier;
    },

    async findTierById(tierId) {
      const eventRow = statements.eventByTier.get(tierId);
      if (!eventRow) {
        return null;
      }
      const event = loadEvent(eventRow.event_id);
      const tier = event?.tiers.get(tierId);
      return tier ? { event, tier } : null;
    },

    async findBookingByReference(reference) {
      const row = statements.bookingsByReference.get(reference);
      return row ? bookingFromRow(row) : null;
    },

    async listBookings() {
      return statements.allBookings.all().map(bookingFromRow);
    },

    async saveBooking(booking) {
      statements.ensureUser.run(booking.userId);
      statements.saveBooking.run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.eventId,
        booking.tierId,
        booking.ticketCount,
        booking.totalPriceKobo,
        booking.status,
      );
      return booking;
    },

    async reserveSeats(tierId, quantity) {
      return Number(
        statements.reserveSeats.run(quantity, tierId, quantity).changes,
      );
    },

    async releaseSeats(tierId, quantity) {
      return Number(
        statements.releaseSeats.run(quantity, tierId, quantity).changes,
      );
    },

    async close() {
      database.close();
    },
  };
}
