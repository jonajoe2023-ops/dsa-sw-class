export function createMemoryRepository() {
  const events = new Map();
  const bookings = new Map();

  return {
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
      const { tier } = await this.findTierById(tierId) ?? {};
      if (!tier || tier.sold + quantity > tier.capacity) {
        return 0;
      }
      tier.sold += quantity;
      return 1;
    },

    async releaseSeats(tierId, quantity) {
      const { tier } = await this.findTierById(tierId) ?? {};
      if (!tier || tier.sold < quantity) {
        return 0;
      }
      tier.sold -= quantity;
      return 1;
    },

    async findTierById(tierId) {
      for (const event of events.values()) {
        const tier = event.tiers.get(tierId);
        if (tier) {
          return { event, tier };
        }
      }
      return null;
    },

    async findBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async listBookings() {
      return Array.from(bookings.values());
    },

    async saveBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },
  };
}
