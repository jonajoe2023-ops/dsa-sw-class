import { WaitlistQueue } from "../domain/waitlistQueue.js";
import { DomainError } from "../domain/errors.js";
import { openDatabase } from "../db/connection.js";

function inTransaction(database, action) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = action();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function eventFromRow(row, tiers) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    description: row.description ?? "",
    category: row.category ?? "",
    coverImageUrl: row.cover_image_url ?? "",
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
    createdAt: row.created_at,
    expiredAt: row.expired_at,
    refundAmountCents: row.refund_amount_cents,
    paymentInProgress: row.payment_in_progress === 1,
    refundClaimed: row.refund_claimed === 1,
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
      INSERT INTO events (
        id, organizer_id, title, city, venue, description, category,
        cover_image_url, starts_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        organizer_id = excluded.organizer_id,
        title = excluded.title,
        city = excluded.city,
        venue = excluded.venue,
        description = excluded.description,
        category = excluded.category,
        cover_image_url = excluded.cover_image_url,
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
        id, reference, user_id, event_id, tier_id, quantity, amount_cents, status,
        created_at, expired_at, refund_amount_cents
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(reference) DO UPDATE SET
        user_id = excluded.user_id,
        event_id = excluded.event_id,
        tier_id = excluded.tier_id,
        quantity = excluded.quantity,
        amount_cents = excluded.amount_cents,
        status = excluded.status,
        created_at = excluded.created_at,
        expired_at = excluded.expired_at,
        refund_amount_cents = excluded.refund_amount_cents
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
    transitionBookingStatus: database.prepare(`
      UPDATE bookings SET status = ?
      WHERE reference = ? AND status = ?
    `),
    claimBookingForPayment: database.prepare(`
      UPDATE bookings SET payment_in_progress = 1
      WHERE reference = ? AND status = 'pending'
        AND payment_in_progress = 0 AND expired_at IS NULL
    `),
    completeBookingPayment: database.prepare(`
      UPDATE bookings SET status = 'paid', payment_in_progress = 0
      WHERE reference = ? AND status = 'pending' AND payment_in_progress = 1
    `),
    releaseBookingPaymentClaim: database.prepare(`
      UPDATE bookings SET payment_in_progress = 0
      WHERE reference = ? AND status = 'pending' AND payment_in_progress = 1
    `),
    claimBookingRefund: database.prepare(`
      UPDATE bookings
      SET refund_claimed = 1, refund_amount_cents = ?
      WHERE reference = ? AND status = 'paid' AND refund_claimed = 0
        AND payment_in_progress = 0
    `),
    releaseBookingRefundClaim: database.prepare(`
      UPDATE bookings SET refund_claimed = 0, refund_amount_cents = 0
      WHERE reference = ? AND status = 'paid' AND refund_claimed = 1
    `),
    completePaidCancellation: database.prepare(`
      UPDATE bookings SET status = ?, refund_claimed = 0
      WHERE reference = ? AND status = 'paid'
        AND refund_claimed = 1 AND refund_amount_cents = ?
    `),
    transitionBookingAndReleaseSeats: database.prepare(`
      UPDATE bookings
      SET status = ?, expired_at = ?, refund_amount_cents = ?
      WHERE reference = ? AND status = ? AND payment_in_progress = 0
    `),
    bookingByReference: database.prepare(
      "SELECT * FROM bookings WHERE reference = ?",
    ),
    expiredPendingBookings: database.prepare(`
      SELECT reference FROM bookings
      WHERE status = 'pending' AND payment_in_progress = 0
        AND julianday(created_at) <= julianday(?)
      ORDER BY julianday(created_at), rowid
    `),
    releaseExpiredPaymentClaims: database.prepare(`
      UPDATE bookings SET payment_in_progress = 0
      WHERE status = 'pending' AND payment_in_progress = 1
        AND julianday(created_at) <= julianday(?)
    `),
    waitlistTier: database.prepare(`
      SELECT id, event_id, capacity, sold
      FROM ticket_tiers WHERE id = ?
    `),
    waitlistEntryByTierUser: database.prepare(`
      SELECT id FROM waitlist_entries WHERE tier_id = ? AND user_id = ?
    `),
    insertWaitlistEntry: database.prepare(`
      INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, created_at, status)
      VALUES (?, ?, ?, ?, ?, 'queued')
    `),
    queuedWaitlistEntry: database.prepare(`
      SELECT id, user_id, quantity
      FROM waitlist_entries
      WHERE tier_id = ? AND status = 'queued'
      ORDER BY rowid
      LIMIT 1
    `),
    activeWaitlistOfferByTier: database.prepare(`
      SELECT id FROM waitlist_offers WHERE tier_id = ? AND status = 'active'
      LIMIT 1
    `),
    insertWaitlistOffer: database.prepare(`
      INSERT INTO waitlist_offers (
        id, entry_id, tier_id, user_id, quantity, created_at, expires_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
    `),
    updateWaitlistEntryStatus: database.prepare(`
      UPDATE waitlist_entries SET status = ? WHERE id = ? AND status = ?
    `),
    waitlistOffersForUser: database.prepare(`
      SELECT o.*, t.event_id
      FROM waitlist_offers o
      JOIN ticket_tiers t ON t.id = o.tier_id
      WHERE o.user_id = ? AND o.status = 'active'
      ORDER BY julianday(o.expires_at), o.rowid
    `),
    waitlistOfferById: database.prepare(`
      SELECT o.*, t.event_id
      FROM waitlist_offers o
      JOIN ticket_tiers t ON t.id = o.tier_id
      WHERE o.id = ?
    `),
    expiredWaitlistOffers: database.prepare(`
      SELECT id, entry_id, tier_id, quantity
      FROM waitlist_offers
      WHERE status = 'active' AND julianday(expires_at) <= julianday(?)
      ORDER BY julianday(expires_at), rowid
    `),
    transitionWaitlistOffer: database.prepare(`
      UPDATE waitlist_offers SET status = ? WHERE id = ? AND status = 'active'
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
        event.description ?? "",
        event.category ?? "",
        event.coverImageUrl ?? "",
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
      const createdAt = booking.createdAt ?? new Date().toISOString();
      booking.createdAt = createdAt;
      booking.expiredAt ??= null;
      booking.refundAmountCents ??= 0;
      booking.paymentInProgress ??= false;
      booking.refundClaimed ??= false;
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
        createdAt,
        booking.expiredAt,
        booking.refundAmountCents,
      );
      return booking;
    },

    async transitionBookingStatus(reference, expectedStatus, nextStatus) {
      const result = statements.transitionBookingStatus.run(
        nextStatus,
        reference,
        expectedStatus,
      );
      return result.changes === 1
        ? bookingFromRow(statements.bookingByReference.get(reference))
        : null;
    },

    async claimBookingForPayment(reference) {
      const result = statements.claimBookingForPayment.run(reference);
      return result.changes === 1
        ? bookingFromRow(statements.bookingByReference.get(reference))
        : null;
    },

    async completeBookingPayment(reference) {
      const result = statements.completeBookingPayment.run(reference);
      return result.changes === 1
        ? bookingFromRow(statements.bookingByReference.get(reference))
        : null;
    },

    async releaseBookingPaymentClaim(reference) {
      return Number(
        statements.releaseBookingPaymentClaim.run(reference).changes,
      );
    },

    async claimBookingRefund(reference, refundAmountCents) {
      const result = statements.claimBookingRefund.run(
        refundAmountCents,
        reference,
      );
      return result.changes === 1
        ? bookingFromRow(statements.bookingByReference.get(reference))
        : null;
    },

    async releaseBookingRefundClaim(reference) {
      return Number(
        statements.releaseBookingRefundClaim.run(reference).changes,
      );
    },

    async completePaidCancellation(
      reference,
      { nextStatus, refundAmountCents },
    ) {
      return inTransaction(database, () => {
        const transitioned = statements.completePaidCancellation.run(
          nextStatus,
          reference,
          refundAmountCents,
        );
        if (transitioned.changes !== 1) {
          return null;
        }
        const booking = bookingFromRow(
          statements.bookingByReference.get(reference),
        );
        const released = statements.releaseSeats.run(
          booking.ticketCount,
          booking.tierId,
          booking.ticketCount,
        );
        if (released.changes !== 1) {
          throw new Error("Booking inventory is inconsistent");
        }
        return booking;
      });
    },

    async transitionBookingAndReleaseSeats(
      reference,
      {
        expectedStatus,
        nextStatus,
        expiredAt = null,
        refundAmountCents = 0,
      },
    ) {
      return inTransaction(database, () => {
        const result = statements.transitionBookingAndReleaseSeats.run(
          nextStatus,
          expiredAt,
          refundAmountCents,
          reference,
          expectedStatus,
        );
        if (result.changes !== 1) {
          return null;
        }

        const booking = bookingFromRow(
          statements.bookingByReference.get(reference),
        );
        const released = statements.releaseSeats.run(
          booking.ticketCount,
          booking.tierId,
          booking.ticketCount,
        );
        if (released.changes !== 1) {
          throw new Error("Booking inventory is inconsistent");
        }
        return booking;
      });
    },

    async expirePendingBookings(cutoff, expiredAt) {
      return inTransaction(database, () => {
        statements.releaseExpiredPaymentClaims.run(cutoff);
        const references = statements.expiredPendingBookings
          .all(cutoff)
          .map((row) => row.reference);
        const expired = [];
        for (const reference of references) {
          const result = statements.transitionBookingAndReleaseSeats.run(
            "cancelled",
            expiredAt,
            0,
            reference,
            "pending",
          );
          if (result.changes !== 1) {
            continue;
          }
          const booking = bookingFromRow(
            statements.bookingByReference.get(reference),
          );
          const released = statements.releaseSeats.run(
            booking.ticketCount,
            booking.tierId,
            booking.ticketCount,
          );
          if (released.changes !== 1) {
            throw new Error("Booking inventory is inconsistent");
          }
          expired.push(booking);
        }
        return expired;
      });
    },

    async joinWaitlist(entry) {
      return inTransaction(database, () => {
        const tier = statements.waitlistTier.get(entry.tierId);
        if (!tier) {
          throw new DomainError("Ticket tier not found", "NOT_FOUND");
        }
        if (tier.sold < tier.capacity) {
          throw new DomainError("Ticket tier is not sold out", "NOT_SOLD_OUT");
        }
        if (statements.waitlistEntryByTierUser.get(entry.tierId, entry.userId)) {
          throw new DomainError(
            "Attendee is already on this waitlist",
            "ALREADY_ON_WAITLIST",
          );
        }
        statements.ensureUser.run(entry.userId);
        statements.insertWaitlistEntry.run(
          entry.id,
          entry.tierId,
          entry.userId,
          entry.quantity,
          entry.createdAt,
        );
        return { ...entry, status: "queued" };
      });
    },

    async createNextWaitlistOffer(tierId, offer) {
      return inTransaction(database, () => {
        if (statements.activeWaitlistOfferByTier.get(tierId)) {
          return null;
        }
        const tier = statements.waitlistTier.get(tierId);
        if (!tier) {
          return null;
        }
        const entry = statements.queuedWaitlistEntry.get(tierId);
        if (!entry || tier.capacity - tier.sold < entry.quantity) {
          return null;
        }
        const reserved = statements.reserveSeats.run(
          entry.quantity,
          tierId,
          entry.quantity,
        );
        if (reserved.changes !== 1) {
          return null;
        }
        const changed = statements.updateWaitlistEntryStatus.run(
          "offered",
          entry.id,
          "queued",
        );
        if (changed.changes !== 1) {
          throw new Error("Waitlist entry state is inconsistent");
        }
        statements.insertWaitlistOffer.run(
          offer.id,
          entry.id,
          tierId,
          entry.user_id,
          entry.quantity,
          offer.createdAt,
          offer.expiresAt,
        );
        return {
          ...offer,
          entryId: entry.id,
          eventId: tier.event_id,
          tierId,
          userId: entry.user_id,
          quantity: entry.quantity,
          status: "active",
        };
      });
    },

    async listWaitlistOffersForUser(userId) {
      return statements.waitlistOffersForUser.all(userId).map((row) => ({
        id: row.id,
        entryId: row.entry_id,
        eventId: row.event_id,
        tierId: row.tier_id,
        userId: row.user_id,
        quantity: row.quantity,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        status: row.status,
      }));
    },

    async findWaitlistOffer(offerId) {
      const row = statements.waitlistOfferById.get(offerId);
      return row
        ? {
            id: row.id,
            entryId: row.entry_id,
            eventId: row.event_id,
            tierId: row.tier_id,
            userId: row.user_id,
            quantity: row.quantity,
            createdAt: row.created_at,
            expiresAt: row.expires_at,
            status: row.status,
          }
        : null;
    },

    async expireWaitlistOffers(now) {
      return inTransaction(database, () => {
        const expiredOffers = statements.expiredWaitlistOffers.all(now);
        const expiredTierIds = [];
        for (const offer of expiredOffers) {
          const transitioned = statements.transitionWaitlistOffer.run(
            "expired",
            offer.id,
          );
          if (transitioned.changes !== 1) {
            continue;
          }
          const released = statements.releaseSeats.run(
            offer.quantity,
            offer.tier_id,
            offer.quantity,
          );
          if (released.changes !== 1) {
            throw new Error("Waitlist offer inventory is inconsistent");
          }
          const entry = statements.updateWaitlistEntryStatus.run(
            "expired",
            offer.entry_id,
            "offered",
          );
          if (entry.changes !== 1) {
            throw new Error("Waitlist entry state is inconsistent");
          }
          expiredTierIds.push(offer.tier_id);
        }
        return expiredTierIds;
      });
    },

    async acceptWaitlistOffer(offerId, userId, now, booking) {
      return inTransaction(database, () => {
        const offer = statements.waitlistOfferById.get(offerId);
        if (!offer) {
          return null;
        }
        if (offer.user_id !== userId) {
          throw new DomainError(
            "This offer belongs to another attendee",
            "FORBIDDEN",
          );
        }
        if (offer.status !== "active") {
          return { state: offer.status, tierId: offer.tier_id };
        }
        if (new Date(offer.expires_at).getTime() <= new Date(now).getTime()) {
          const transitioned = statements.transitionWaitlistOffer.run(
            "expired",
            offerId,
          );
          if (transitioned.changes !== 1) {
            return { state: "expired", tierId: offer.tier_id };
          }
          const released = statements.releaseSeats.run(
            offer.quantity,
            offer.tier_id,
            offer.quantity,
          );
          if (released.changes !== 1) {
            throw new Error("Waitlist offer inventory is inconsistent");
          }
          const entry = statements.updateWaitlistEntryStatus.run(
            "expired",
            offer.entry_id,
            "offered",
          );
          if (entry.changes !== 1) {
            throw new Error("Waitlist entry state is inconsistent");
          }
          return { state: "expired", tierId: offer.tier_id };
        }

        const transitioned = statements.transitionWaitlistOffer.run(
          "accepted",
          offerId,
        );
        if (transitioned.changes !== 1) {
          return { state: "expired", tierId: offer.tier_id };
        }
        const entry = statements.updateWaitlistEntryStatus.run(
          "accepted",
          offer.entry_id,
          "offered",
        );
        if (entry.changes !== 1) {
          throw new Error("Waitlist entry state is inconsistent");
        }
        statements.ensureUser.run(booking.userId);
        statements.saveBooking.run(
          booking.id,
          booking.reference,
          booking.userId,
          booking.eventId,
          booking.tierId,
          booking.ticketCount,
          booking.totalPriceKobo,
          "pending",
          booking.createdAt ?? now,
          null,
          0,
        );
        return {
          state: "accepted",
          tierId: offer.tier_id,
          booking: bookingFromRow(
            statements.bookingByReference.get(booking.reference),
          ),
        };
      });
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
