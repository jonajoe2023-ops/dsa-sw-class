import { newId, newReference } from "../domain/ids.js";
import { DomainError } from "../domain/errors.js";
import { systemClock } from "../lib/clock.js";
import { bookingResponse } from "./bookingService.js";

function requireUserId(userId) {
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new DomainError("Authenticated user is required", "UNAUTHENTICATED");
  }
  return userId.trim();
}

export function createWaitlistService(
  repository,
  {
    clock = systemClock,
    seatService,
  } = {},
) {
  if (!repository) {
    throw new TypeError("repository is required");
  }
  if (!clock || typeof clock.now !== "function") {
    throw new TypeError("clock.now is required");
  }
  if (!seatService || typeof seatService.offerNext !== "function") {
    throw new TypeError("seatService.offerNext is required");
  }

  return {
    async join(input, userId) {
      const attendeeId = requireUserId(userId);
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new DomainError("waitlist entry must be an object", "VALIDATION");
      }
      if (typeof input.tierId !== "string" || input.tierId.trim() === "") {
        throw new DomainError("tierId must be a non-empty string", "VALIDATION");
      }
      if (
        !Number.isSafeInteger(input.quantity) ||
        input.quantity < 1 ||
        input.quantity > 10
      ) {
        throw new DomainError(
          "quantity must be a whole number between 1 and 10",
          "VALIDATION",
        );
      }

      const entry = await repository.joinWaitlist({
        id: newId(),
        tierId: input.tierId,
        userId: attendeeId,
        quantity: input.quantity,
        createdAt: clock.now().toISOString(),
      });
      return {
        id: entry.id,
        tierId: entry.tierId,
        quantity: entry.quantity,
        status: entry.status,
      };
    },

    async listOffers(userId) {
      const attendeeId = requireUserId(userId);
      const offers = await repository.listWaitlistOffersForUser(attendeeId);
      return offers.map((offer) => ({
        id: offer.id,
        eventId: offer.eventId,
        tierId: offer.tierId,
        quantity: offer.quantity,
        expiresAt: offer.expiresAt,
        status: offer.status,
      }));
    },

    async accept(offerId, userId) {
      const attendeeId = requireUserId(userId);
      const offer = await repository.findWaitlistOffer(offerId);
      if (!offer) {
        throw new DomainError("Waitlist offer not found", "NOT_FOUND");
      }
      if (offer.userId !== attendeeId) {
        throw new DomainError(
          "This offer belongs to another attendee",
          "FORBIDDEN",
        );
      }
      if (offer.status === "expired") {
        throw new DomainError("This waitlist offer has expired", "OFFER_EXPIRED");
      }
      if (offer.status !== "active") {
        throw new DomainError(
          "This waitlist offer can no longer be accepted",
          "INVALID_STATE",
        );
      }

      const now = clock.now();
      const tier = await repository.findTierById(offer.tierId);
      if (!tier) {
        throw new DomainError("Ticket tier not found", "NOT_FOUND");
      }
      const amountCents = tier.tier.priceKobo * offer.quantity;
      if (!Number.isSafeInteger(amountCents)) {
        throw new DomainError(
          "Booking amount must be a safe whole-number amount",
          "VALIDATION",
        );
      }

      const result = await repository.acceptWaitlistOffer(
        offerId,
        attendeeId,
        now.toISOString(),
        {
          id: newId(),
          reference: newReference(),
          userId: attendeeId,
          eventId: tier.event.id,
          tierId: offer.tierId,
          ticketCount: offer.quantity,
          totalPriceKobo: amountCents,
          createdAt: now.toISOString(),
        },
      );
      if (result?.state === "expired") {
        await seatService.offerNext(result.tierId);
        throw new DomainError(
          "This waitlist offer has expired",
          "OFFER_EXPIRED",
        );
      }
      if (!result || result.state !== "accepted") {
        throw new DomainError(
          "This waitlist offer can no longer be accepted",
          "INVALID_STATE",
        );
      }
      return bookingResponse(result.booking);
    },
  };
}
