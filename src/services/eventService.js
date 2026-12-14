import {
  addTier,
  createEvent,
  createStore,
  listEventSummaries,
  publishEvent,
  unpublishEvent,
  updateEvent as updateDomainEvent,
} from "../domain/inventory.js";
import { DomainError } from "../domain/errors.js";
import { searchEvents } from "../domain/eventSearch.js";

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

function domainStore(events, bookings = []) {
  return {
    events: new Map(events.map((event) => [event.id, event])),
    bookingsByReference: new Map(
      bookings.map((booking) => [booking.reference, booking]),
    ),
  };
}

function tierResponse(tier) {
  return {
    id: tier.id,
    name: tier.name,
    priceCents: tier.priceKobo,
    capacity: tier.capacity,
    sold: tier.sold,
    seatsLeft: tier.seatsLeft,
  };
}

function eventResponse(event, { includeTiers = true } = {}) {
  const result = {
    id: event.id,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.date,
    description: event.description ?? "",
    category: event.category ?? "",
    coverImageUrl: event.coverImageUrl ?? "",
    status: event.status.toLowerCase(),
  };
  if (includeTiers) {
    result.tiers = Array.from(event.tiers.values(), tierResponse);
  }
  return result;
}

function requireOwner(event, userId) {
  if (event.organizerId !== userId) {
    throw new DomainError("This event belongs to another organizer", "FORBIDDEN");
  }
}

export function createEventService(repository) {
  if (!repository) {
    throw new TypeError("repository is required");
  }

  return {
    async create(input, userId) {
      const organizerId = requireUserId(userId);
      requireObject(input, "event");
      const store = createStore();
      const event = createEvent(store, {
        title: input.title,
        city: input.city,
        venue: input.venue,
        date: input.startsAt,
        description: input.description,
        category: input.category,
        coverImageUrl: input.coverImageUrl,
      });
      event.organizerId = organizerId;
      await repository.saveEvent(event);
      return eventResponse(event);
    },

    async addTier(eventId, input, userId) {
      const organizerId = requireUserId(userId);
      requireObject(input, "tier");
      const event = await repository.findEventById(eventId);
      if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
      }
      requireOwner(event, organizerId);

      const store = domainStore([event]);
      const tier = addTier(store, eventId, {
        name: input.name,
        priceKobo: input.priceCents,
        capacity: input.capacity,
      });
      await repository.saveTier(eventId, tier);
      return tierResponse(tier);
    },

    async update(eventId, input, userId) {
      const organizerId = requireUserId(userId);
      requireObject(input, "event");
      const event = await repository.findEventById(eventId);
      if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
      }
      requireOwner(event, organizerId);

      updateDomainEvent(domainStore([event]), eventId, {
        title: input.title,
        city: input.city,
        venue: input.venue,
        date: input.startsAt,
        description: input.description,
        category: input.category,
        coverImageUrl: input.coverImageUrl,
      });
      await repository.saveEvent(event);
      return eventResponse(event);
    },

    async publish(eventId, userId) {
      const organizerId = requireUserId(userId);
      const event = await repository.findEventById(eventId);
      if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
      }
      requireOwner(event, organizerId);

      publishEvent(domainStore([event]), eventId);
      await repository.saveEvent(event);
      return eventResponse(event);
    },

    async unpublish(eventId, userId) {
      const organizerId = requireUserId(userId);
      const event = await repository.findEventById(eventId);
      if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
      }
      requireOwner(event, organizerId);

      unpublishEvent(domainStore([event]), eventId);
      await repository.saveEvent(event);
      return eventResponse(event);
    },

    async search(criteria, sortBy = "date") {
      const events = await repository.listEvents();
      const summaries = listEventSummaries(domainStore(events));
      const results = searchEvents(summaries, criteria, sortBy);
      return results.map(({ date, ...event }) => ({
        ...event,
        startsAt: date,
        status: event.status.toLowerCase(),
        tiers: event.tiers.map((tier) => ({
          id: tier.id,
          name: tier.name,
          priceCents: tier.priceKobo,
          capacity: tier.capacity,
          sold: tier.sold,
          seatsLeft: tier.seatsLeft,
        })),
      }));
    },

    async listForOrganizer(userId) {
      const organizerId = requireUserId(userId);
      const events = await repository.listEvents();
      return events
        .filter((event) => event.organizerId === organizerId)
        .map((event) => eventResponse(event));
    },

    async getById(eventId) {
      const event = await repository.findEventById(eventId);
      if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
      }
      return eventResponse(event);
    },
  };
}
