import { newId } from "../domain/ids.js";
import { systemClock } from "../lib/clock.js";

export const WAITLIST_OFFER_DURATION_MS = 10 * 60 * 1000;

export function createSeatService(
  repository,
  {
    clock = systemClock,
    offerDurationMs = WAITLIST_OFFER_DURATION_MS,
  } = {},
) {
  if (!repository || typeof repository.createNextWaitlistOffer !== "function") {
    throw new TypeError("repository.createNextWaitlistOffer is required");
  }
  if (!clock || typeof clock.now !== "function") {
    throw new TypeError("clock.now is required");
  }
  if (!Number.isSafeInteger(offerDurationMs) || offerDurationMs <= 0) {
    throw new TypeError("offerDurationMs must be a positive whole number");
  }

  return {
    async offerNext(tierId) {
      const now = clock.now();
      return repository.createNextWaitlistOffer(tierId, {
        id: newId(),
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + offerDurationMs).toISOString(),
      });
    },
  };
}
