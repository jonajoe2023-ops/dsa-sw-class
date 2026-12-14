import { DomainError } from "../domain/errors.js";

export function createMemoryRepository() {
  const events = new Map();
  const bookings = new Map();
  const users = new Map();
  const usersByEmail = new Map();
  const waitlistEntries = [];
  const waitlistOffers = [];

  function findTierByIdSync(tierId) {
    for (const event of events.values()) {
      const tier = event.tiers.get(tierId);
      if (tier) {
        return { event, tier };
      }
    }
    return null;
  }

  return {
    async findUserById(userId) {
      return users.get(userId) ?? null;
    },

    async findUserByEmail(email) {
      return usersByEmail.get(email) ?? null;
    },

    async saveUser(user) {
      if (
        usersByEmail.has(user.email) &&
        usersByEmail.get(user.email).id !== user.id
      ) {
        const error = new Error("Email already registered");
        error.code = "EMAIL_TAKEN";
        throw error;
      }
      users.set(user.id, user);
      usersByEmail.set(user.email, user);
      return user;
    },

    async findEventById(eventId) {
      return events.get(eventId) ?? null;
    },

    async listEvents() {
      return Array.from(events.values());
    },

    async saveEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async saveTier(eventId, tier) {
      const event = events.get(eventId);
      if (!event) {
        return null;
      }
      event.tiers.set(tier.id, tier);
      return tier;
    },

    async reserveSeats(tierId, quantity) {
      const { tier } = findTierByIdSync(tierId) ?? {};
      if (!tier || tier.sold + quantity > tier.capacity) {
        return 0;
      }
      tier.sold += quantity;
      return 1;
    },

    async releaseSeats(tierId, quantity) {
      const { tier } = findTierByIdSync(tierId) ?? {};
      if (!tier || tier.sold < quantity) {
        return 0;
      }
      tier.sold -= quantity;
      return 1;
    },

    async findTierById(tierId) {
      return findTierByIdSync(tierId);
    },

    async findBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async listBookings() {
      return Array.from(bookings.values());
    },

    async saveBooking(booking) {
      booking.createdAt ??= new Date().toISOString();
      booking.expiredAt ??= null;
      booking.refundAmountCents ??= 0;
      booking.paymentInProgress ??= false;
      booking.refundClaimed ??= false;
      bookings.set(booking.reference, booking);
      return booking;
    },

    async claimBookingForPayment(reference) {
      const booking = bookings.get(reference);
      if (
        !booking ||
        booking.status !== "pending" ||
        booking.expiredAt ||
        booking.paymentInProgress
      ) {
        return null;
      }
      booking.paymentInProgress = true;
      return booking;
    },

    async completeBookingPayment(reference) {
      const booking = bookings.get(reference);
      if (
        !booking ||
        booking.status !== "pending" ||
        !booking.paymentInProgress
      ) {
        return null;
      }
      booking.status = "paid";
      booking.paymentInProgress = false;
      return booking;
    },

    async releaseBookingPaymentClaim(reference) {
      const booking = bookings.get(reference);
      if (!booking || !booking.paymentInProgress) {
        return 0;
      }
      booking.paymentInProgress = false;
      return 1;
    },

    async transitionBookingStatus(reference, expectedStatus, nextStatus) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return null;
      }
      booking.status = nextStatus;
      return booking;
    },

    async claimBookingRefund(reference, refundAmountCents) {
      const booking = bookings.get(reference);
      if (
        !booking ||
        booking.status !== "paid" ||
        booking.refundClaimed ||
        booking.paymentInProgress
      ) {
        return null;
      }
      booking.refundClaimed = true;
      booking.refundAmountCents = refundAmountCents;
      return booking;
    },

    async releaseBookingRefundClaim(reference) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== "paid" || !booking.refundClaimed) {
        return 0;
      }
      booking.refundClaimed = false;
      booking.refundAmountCents = 0;
      return 1;
    },

    async completePaidCancellation(
      reference,
      { nextStatus, refundAmountCents },
    ) {
      const booking = bookings.get(reference);
      if (
        !booking ||
        booking.status !== "paid" ||
        !booking.refundClaimed ||
        booking.refundAmountCents !== refundAmountCents
      ) {
        return null;
      }
      const { tier } = findTierByIdSync(booking.tierId) ?? {};
      if (!tier || tier.sold < booking.ticketCount) {
        throw new Error("Booking inventory is inconsistent");
      }
      tier.sold -= booking.ticketCount;
      booking.status = nextStatus;
      booking.refundClaimed = false;
      return booking;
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
      const booking = bookings.get(reference);
      if (
        !booking ||
        booking.status !== expectedStatus ||
        booking.paymentInProgress
      ) {
        return null;
      }
      const { tier } = findTierByIdSync(booking.tierId) ?? {};
      if (!tier || tier.sold < booking.ticketCount) {
        throw new Error("Booking inventory is inconsistent");
      }
      tier.sold -= booking.ticketCount;
      booking.status = nextStatus;
      booking.expiredAt = expiredAt;
      booking.refundAmountCents = refundAmountCents;
      return booking;
    },

    async expirePendingBookings(cutoff, expiredAt) {
      const cutoffTime = new Date(cutoff).getTime();
      if (Number.isNaN(cutoffTime)) {
        throw new TypeError("cutoff must be a valid date");
      }
      for (const booking of bookings.values()) {
        if (
          booking.status === "pending" &&
          booking.paymentInProgress &&
          new Date(booking.createdAt).getTime() <= cutoffTime
        ) {
          booking.paymentInProgress = false;
        }
      }
      const candidates = Array.from(bookings.values())
        .filter((booking) =>
          booking.status === "pending" &&
          !booking.paymentInProgress &&
          new Date(booking.createdAt).getTime() <= cutoffTime
        )
        .sort((left, right) =>
          new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
        );
      const expired = [];
      for (const booking of candidates) {
        const transitioned = await this.transitionBookingAndReleaseSeats(
          booking.reference,
          {
            expectedStatus: "pending",
            nextStatus: "cancelled",
            expiredAt,
          },
        );
        if (transitioned) {
          expired.push(transitioned);
        }
      }
      return expired;
    },

    async joinWaitlist(entry) {
      const { tier } = findTierByIdSync(entry.tierId) ?? {};
      if (!tier) {
        throw new DomainError("Ticket tier not found", "NOT_FOUND");
      }
      if (tier.sold < tier.capacity) {
        throw new DomainError("Ticket tier is not sold out", "NOT_SOLD_OUT");
      }
      if (waitlistEntries.some(
        (existing) =>
          existing.tierId === entry.tierId && existing.userId === entry.userId,
      )) {
        throw new DomainError(
          "Attendee is already on this waitlist",
          "ALREADY_ON_WAITLIST",
        );
      }
      const savedEntry = { ...entry, status: "queued" };
      waitlistEntries.push(savedEntry);
      return savedEntry;
    },

    async createNextWaitlistOffer(tierId, offer) {
      if (
        waitlistOffers.some(
          (existing) => existing.tierId === tierId && existing.status === "active",
        )
      ) {
        return null;
      }
      const { event, tier } = findTierByIdSync(tierId) ?? {};
      if (!tier) {
        return null;
      }
      const entry = waitlistEntries.find(
        (candidate) =>
          candidate.tierId === tierId && candidate.status === "queued",
      );
      if (!entry || tier.capacity - tier.sold < entry.quantity) {
        return null;
      }
      tier.sold += entry.quantity;
      entry.status = "offered";
      const savedOffer = {
        ...offer,
        entryId: entry.id,
        eventId: event.id,
        tierId,
        userId: entry.userId,
        quantity: entry.quantity,
        status: "active",
      };
      waitlistOffers.push(savedOffer);
      return savedOffer;
    },

    async listWaitlistOffersForUser(userId) {
      return waitlistOffers
        .filter((offer) => offer.userId === userId && offer.status === "active")
        .map((offer) => ({ ...offer }));
    },

    async findWaitlistOffer(offerId) {
      const offer = waitlistOffers.find((candidate) => candidate.id === offerId);
      return offer ? { ...offer } : null;
    },

    async expireWaitlistOffers(now) {
      const nowTime = new Date(now).getTime();
      if (Number.isNaN(nowTime)) {
        throw new TypeError("now must be a valid date");
      }
      const expiredTierIds = [];
      for (const offer of waitlistOffers) {
        if (
          offer.status !== "active" ||
          new Date(offer.expiresAt).getTime() > nowTime
        ) {
          continue;
        }
        const { tier } = findTierByIdSync(offer.tierId) ?? {};
        if (!tier || tier.sold < offer.quantity) {
          throw new Error("Waitlist offer inventory is inconsistent");
        }
        tier.sold -= offer.quantity;
        offer.status = "expired";
        const entry = waitlistEntries.find(
          (candidate) => candidate.id === offer.entryId,
        );
        if (entry) {
          entry.status = "expired";
        }
        expiredTierIds.push(offer.tierId);
      }
      return expiredTierIds;
    },

    async acceptWaitlistOffer(offerId, userId, now, booking) {
      const offer = waitlistOffers.find((candidate) => candidate.id === offerId);
      if (!offer) {
        return null;
      }
      if (offer.userId !== userId) {
        throw new DomainError("This offer belongs to another attendee", "FORBIDDEN");
      }
      if (offer.status !== "active") {
        return { state: offer.status, tierId: offer.tierId };
      }

      const entry = waitlistEntries.find(
        (candidate) => candidate.id === offer.entryId,
      );
      if (new Date(offer.expiresAt).getTime() <= new Date(now).getTime()) {
        const { tier } = findTierByIdSync(offer.tierId) ?? {};
        if (!tier || tier.sold < offer.quantity) {
          throw new Error("Waitlist offer inventory is inconsistent");
        }
        tier.sold -= offer.quantity;
        offer.status = "expired";
        if (entry) {
          entry.status = "expired";
        }
        return { state: "expired", tierId: offer.tierId };
      }

      if (!entry || entry.status !== "offered") {
        throw new Error("Waitlist entry state is inconsistent");
      }
      offer.status = "accepted";
      entry.status = "accepted";
      const savedBooking = {
        ...booking,
        status: "pending",
        createdAt: booking.createdAt ?? now,
        expiredAt: null,
        refundAmountCents: 0,
        paymentInProgress: false,
        refundClaimed: false,
      };
      bookings.set(savedBooking.reference, savedBooking);
      return { state: "accepted", tierId: offer.tierId, booking: savedBooking };
    },
  };
}
