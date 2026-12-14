import { systemClock } from "../lib/clock.js";

export const BOOKING_HOLD_DURATION_MS = 15 * 60 * 1000;

export function createMaintenanceJob(
  repository,
  {
    clock = systemClock,
    holdDurationMs = BOOKING_HOLD_DURATION_MS,
    seatService,
  } = {},
) {
  if (!repository || typeof repository.expirePendingBookings !== "function") {
    throw new TypeError("repository.expirePendingBookings is required");
  }
  if (!clock || typeof clock.now !== "function") {
    throw new TypeError("clock.now is required");
  }
  if (!Number.isSafeInteger(holdDurationMs) || holdDurationMs <= 0) {
    throw new TypeError("holdDurationMs must be a positive whole number");
  }
  if (seatService && typeof seatService.offerNext !== "function") {
    throw new TypeError("seatService.offerNext must be a function");
  }

  let running;

  return {
    async run() {
      if (running) {
        return running;
      }
      running = (async () => {
        const now = clock.now();
        const cutoff = new Date(now.getTime() - holdDurationMs).toISOString();
        const expiredBookings = await repository.expirePendingBookings(
          cutoff,
          now.toISOString(),
        );
        const expiredOfferTierIds =
          typeof repository.expireWaitlistOffers === "function"
            ? await repository.expireWaitlistOffers(now.toISOString())
            : [];
        const freedTierIds = new Set([
          ...expiredBookings.map((booking) => booking.tierId),
          ...expiredOfferTierIds,
        ]);
        const offers = [];
        if (seatService) {
          for (const tierId of freedTierIds) {
            const offer = await seatService.offerNext(tierId);
            if (offer) {
              offers.push(offer);
            }
          }
        }
        return {
          expiredBookings,
          expiredCount: expiredBookings.length,
          expiredOfferTierIds,
          offers,
        };
      })();
      try {
        return await running;
      } finally {
        running = null;
      }
    },
  };
}
