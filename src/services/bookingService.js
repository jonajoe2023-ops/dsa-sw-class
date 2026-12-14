import {
  bookTickets,
} from "../domain/inventory.js";
import { assertTransition } from "../domain/bookingStateMachine.js";
import { DomainError } from "../domain/errors.js";
import { calculateRefund } from "../domain/refundPolicy.js";
import { systemClock } from "../lib/clock.js";

function requireUserId(userId) {
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new DomainError("Authenticated user is required", "UNAUTHENTICATED");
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
    events: new Map(
      events.map((event) => [
        event.id,
        {
          ...event,
          tiers: new Map(
            Array.from(event.tiers, ([tierId, tier]) => [
              tierId,
              { ...tier },
            ]),
          ),
        },
      ]),
    ),
    bookingsByReference: new Map(
      bookings.map((booking) => [booking.reference, booking]),
    ),
  };
}

export function bookingResponse(booking) {
  return {
    id: booking.id,
    reference: booking.reference,
    eventId: booking.eventId,
    tierId: booking.tierId,
    userId: booking.userId,
    quantity: booking.ticketCount,
    amountCents: booking.totalPriceKobo,
    status: booking.status,
    refundAmountCents: booking.refundAmountCents ?? 0,
  };
}

function requireOwner(booking, userId) {
  if (booking.userId !== userId) {
    throw new DomainError("This booking belongs to another attendee", "FORBIDDEN");
  }
}

export function createBookingService(
  repository,
  paymentGateway,
  { clock = systemClock, onSeatsFreed = async () => {} } = {},
) {
  if (!repository || !paymentGateway || typeof paymentGateway.charge !== "function") {
    throw new TypeError("repository and paymentGateway are required");
  }
  if (!clock || typeof clock.now !== "function") {
    throw new TypeError("clock.now is required");
  }
  if (typeof onSeatsFreed !== "function") {
    throw new TypeError("onSeatsFreed must be a function");
  }
  const cancellationsInFlight = new Set();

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
      booking.createdAt = clock.now().toISOString();
      booking.expiredAt = null;
      booking.refundAmountCents = 0;

      const reserved = await repository.reserveSeats(
        input.tierId,
        input.quantity,
      );
      if (reserved !== 1) {
        throw new DomainError("Not enough tickets available", "SOLD_OUT");
      }

      try {
        await repository.saveBooking(booking);
      } catch (error) {
        const released = await repository.releaseSeats(
          input.tierId,
          input.quantity,
        );
        if (released !== 1) {
          throw new Error("Could not release seats after booking persistence failed", {
            cause: error,
          });
        }
        throw error;
      }
      return bookingResponse(booking);
    },

    async get(reference, userId) {
      const attendeeId = requireUserId(userId);
      return bookingResponse(await getOwnedBooking(reference, attendeeId));
    },

    async previewCancel(reference, userId) {
      const attendeeId = requireUserId(userId);
      const booking = await getOwnedBooking(reference, attendeeId);
      let refundAmountCents = 0;
      if (booking.status === "paid") {
        const event = await repository.findEventById(booking.eventId);
        if (!event) {
          throw new DomainError("Booking event not found", "NOT_FOUND");
        }
        refundAmountCents = calculateRefund({
          amountCents: booking.totalPriceKobo,
          startsAt: event.date,
          now: clock.now(),
        });
      } else if (booking.status !== "pending") {
        throw new DomainError(
          "This booking can no longer be cancelled",
          "INVALID_STATE",
        );
      }
      return {
        reference: booking.reference,
        status: booking.status,
        amountCents: booking.totalPriceKobo,
        refundAmountCents,
      };
    },

    async listForUser(userId) {
      const attendeeId = requireUserId(userId);
      const bookings = await repository.listBookings();
      return bookings
        .filter((booking) => booking.userId === attendeeId)
        .map(bookingResponse);
    },

    async pay(reference, input, userId) {
      const attendeeId = requireUserId(userId);
      requireObject(input, "payment");
      if (typeof input.paymentToken !== "string" || input.paymentToken.trim() === "") {
        throw new DomainError("paymentToken must be a non-empty string", "VALIDATION");
      }

      const booking = await getOwnedBooking(reference, attendeeId);
      if (booking.expiredAt) {
        throw new DomainError(
          "This booking has expired and cannot be paid",
          "BOOKING_EXPIRED",
        );
      }
      assertTransition(booking.status, "paid");
      const claim = await repository.claimBookingForPayment(reference);
      if (!claim) {
        const latestBooking = await repository.findBookingByReference(reference);
        if (latestBooking?.expiredAt) {
          throw new DomainError(
            "This booking has expired and cannot be paid",
            "BOOKING_EXPIRED",
          );
        }
        throw new DomainError(
          "Booking cannot be paid in its current state",
          "INVALID_TRANSITION",
        );
      }

      let completed = false;
      try {
        const result = await paymentGateway.charge(input.paymentToken);
        if (result.status === "declined") {
          throw new DomainError(
            "The mock payment was declined",
            "PAYMENT_DECLINED",
          );
        }
        const paidBooking = await repository.completeBookingPayment(reference);
        if (!paidBooking) {
          throw new DomainError(
            "Booking cannot be paid in its current state",
            "INVALID_TRANSITION",
          );
        }
        completed = true;
        return bookingResponse(paidBooking);
      } finally {
        if (!completed) {
          await repository.releaseBookingPaymentClaim(reference);
        }
      }
    },

    async cancel(reference, userId) {
      if (cancellationsInFlight.has(reference)) {
        throw new DomainError(
          "Booking cancellation is already being processed",
          "INVALID_STATE",
        );
      }
      cancellationsInFlight.add(reference);
      try {
        const attendeeId = requireUserId(userId);
        const booking = await getOwnedBooking(reference, attendeeId);
        if (booking.status !== "pending" && booking.status !== "paid") {
          throw new DomainError(
            "This booking can no longer be cancelled",
            "INVALID_STATE",
          );
        }
        const now = clock.now();
        let refundAmountCents = 0;
        let nextStatus = "cancelled";

        if (booking.status === "paid") {
          const event = await repository.findEventById(booking.eventId);
          if (!event) {
            throw new DomainError("Booking event not found", "NOT_FOUND");
          }
          refundAmountCents = calculateRefund({
            amountCents: booking.totalPriceKobo,
            startsAt: event.date,
            now,
          });
          nextStatus = refundAmountCents > 0 ? "refunded" : "cancelled";
          assertTransition(booking.status, nextStatus);

          if (typeof paymentGateway.refund !== "function") {
            throw new DomainError(
              "The payment gateway does not support refunds",
              "REFUND_FAILED",
            );
          }
          const claim = await repository.claimBookingRefund(
            booking.reference,
            refundAmountCents,
          );
          if (!claim) {
            throw new DomainError(
              "Booking cancellation is already being processed",
              "INVALID_STATE",
            );
          }
          try {
            const refund = await paymentGateway.refund(
              booking.reference,
              refundAmountCents,
            );
            if (refund.status !== "success") {
              throw new DomainError("The mock refund failed", "REFUND_FAILED");
            }
          } catch (error) {
            const released = await repository.releaseBookingRefundClaim(
              booking.reference,
            );
            if (released !== 1) {
              throw new Error("Could not release the booking refund claim", {
                cause: error,
              });
            }
            throw error;
          }
          const cancelledBooking =
            await repository.completePaidCancellation(reference, {
              nextStatus,
              refundAmountCents,
            });
          if (!cancelledBooking) {
            throw new DomainError(
              "Booking has already changed state",
              "INVALID_STATE",
            );
          }
          await onSeatsFreed(cancelledBooking.tierId);
          return bookingResponse(cancelledBooking);
        } else {
          assertTransition(booking.status, nextStatus);
          const cancelledBooking =
            await repository.transitionBookingAndReleaseSeats(reference, {
              expectedStatus: booking.status,
              nextStatus,
              refundAmountCents,
            });
          if (!cancelledBooking) {
            throw new DomainError(
              "Booking has already changed state",
              "INVALID_STATE",
            );
          }
          await onSeatsFreed(cancelledBooking.tierId);
          return bookingResponse(cancelledBooking);
        }
      } finally {
        cancellationsInFlight.delete(reference);
      }
    },
  };
}
