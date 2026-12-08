import {
  bookTickets,
  cancelBooking,
  createStore,
} from "../domain/inventory.js";
import { assertTransition } from "../domain/bookingStateMachine.js";
import { DomainError } from "../domain/errors.js";

function requireUserId(userId) {
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new DomainError("x-user-id header is required", "UNAUTHENTICATED");
  }
  return userId.trim();
}

function requireObject(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError(`${label} must be an object`, "VALIDATION");
  }
}

function bookingStore(events, bookings) {
  return {
    events: new Map(events.map((event) => [event.id, event])),
    bookingsByReference: new Map(
      bookings.map((booking) => [booking.reference, booking]),
    ),
  };
}

function bookingResponse(booking) {
  return {
    id: booking.id,
    reference: booking.reference,
    eventId: booking.eventId,
    tierId: booking.tierId,
    userId: booking.userId,
    quantity: booking.ticketCount,
    amountCents: booking.totalPriceKobo,
    status: booking.status,
  };
}

function requireOwner(booking, userId) {
  if (booking.userId !== userId) {
    throw new DomainError("This booking belongs to another attendee", "FORBIDDEN");
  }
}

export function createBookingService(repository, paymentGateway) {
  if (!repository || !paymentGateway || typeof paymentGateway.charge !== "function") {
    throw new TypeError("repository and paymentGateway are required");
  }

  async function getOwnedBooking(reference, userId) {
    const booking = await repository.findBookingByReference(reference);
    if (!booking) {
      throw new DomainError("Booking not found", "NOT_FOUND");
    }
    requireOwner(booking, userId);
    return booking;
  }

  return {
    async book(input, userId) {
      const attendeeId = requireUserId(userId);
      requireObject(input, "booking");
      if (typeof input.tierId !== "string" || input.tierId.trim() === "") {
        throw new DomainError("tierId must be a non-empty string", "VALIDATION");
      }

      const foundTier = await repository.findTierById(input.tierId);
      if (!foundTier) {
        throw new DomainError("Ticket tier not found", "NOT_FOUND");
      }
      if (
        Number.isSafeInteger(input.quantity) &&
        input.quantity >= 1 &&
        input.quantity <= 10 &&
        !Number.isSafeInteger(foundTier.tier.priceKobo * input.quantity)
      ) {
        throw new DomainError(
          "Booking amount must be a safe whole-number amount",
          "VALIDATION",
        );
      }

      const [events, bookings] = await Promise.all([
        repository.listEvents(),
        repository.listBookings(),
      ]);
      const store = bookingStore(events, bookings);
      const booking = bookTickets(
        store,
        foundTier.event.id,
        input.tierId,
        input.quantity,
      );
      booking.status = "pending";
      booking.userId = attendeeId;

      await repository.saveEvent(foundTier.event);
      await repository.saveBooking(booking);
      return bookingResponse(booking);
    },

    async get(reference, userId) {
      const attendeeId = requireUserId(userId);
      return bookingResponse(await getOwnedBooking(reference, attendeeId));
    },

    async pay(reference, input, userId) {
      const attendeeId = requireUserId(userId);
      requireObject(input, "payment");
      if (typeof input.paymentToken !== "string" || input.paymentToken.trim() === "") {
        throw new DomainError("paymentToken must be a non-empty string", "VALIDATION");
      }

      const booking = await getOwnedBooking(reference, attendeeId);
      assertTransition(booking.status, "paid");
      const result = await paymentGateway.charge(input.paymentToken);
      if (result.status === "declined") {
        throw new DomainError("The mock payment was declined", "PAYMENT_DECLINED");
      }

      booking.status = "paid";
      await repository.saveBooking(booking);
      return bookingResponse(booking);
    },

    async cancel(reference, userId) {
      const attendeeId = requireUserId(userId);
      const booking = await getOwnedBooking(reference, attendeeId);
      if (booking.status !== "pending") {
        throw new DomainError(
          "Only an unpaid booking can be cancelled in Build 4",
          "INVALID_STATE",
        );
      }
      assertTransition(booking.status, "cancelled");

      const [events, bookings] = await Promise.all([
        repository.listEvents(),
        repository.listBookings(),
      ]);
      const store = bookingStore(events, bookings);
      cancelBooking(store, reference);
      booking.status = "cancelled";

      const event = await repository.findEventById(booking.eventId);
      await repository.saveEvent(event);
      await repository.saveBooking(booking);
      return bookingResponse(booking);
    },
  };
}
