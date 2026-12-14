import { DomainError } from "./errors.js";
import { newId, newReference } from "./ids.js";
import { WaitlistQueue } from "./waitlistQueue.js";
import { parseIsoDate } from "./dates.js";

function requireObject(value, fieldName) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError(`${fieldName} must be an object`, "VALIDATION");
  }
}

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new DomainError(`${fieldName} must be a non-empty string`, "VALIDATION");
  }
}

function optionalString(value, fieldName, maximumLength) {
  if (typeof value !== "string") {
    throw new DomainError(`${fieldName} must be a string`, "VALIDATION");
  }
  const normalized = value.trim();
  if (normalized.length > maximumLength) {
    throw new DomainError(
      `${fieldName} must be at most ${maximumLength} characters`,
      "VALIDATION",
    );
  }
  return normalized;
}

function coverImageUrl(value) {
  const normalized = optionalString(value, "coverImageUrl", 2048);
  if (!normalized) return "";

  let url;
  try {
    url = new URL(normalized);
  } catch {
    throw new DomainError("coverImageUrl must be a valid HTTPS URL", "VALIDATION");
  }
  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new DomainError("coverImageUrl must be a valid HTTPS URL", "VALIDATION");
  }
  return url.href;
}

function requirePositiveInteger(value, fieldName) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new DomainError(`${fieldName} must be a positive integer`, "VALIDATION");
  }
}

function requireTicketQuantity(ticketCount) {
  if (!Number.isSafeInteger(ticketCount) || ticketCount < 1 || ticketCount > 10) {
    throw new DomainError(
      "ticketCount must be an integer between 1 and 10",
      "VALIDATION",
    );
  }
}

function findEvent(store, eventId) {
  requireNonEmptyString(eventId, "eventId");

  const event = store.events.get(eventId);
  if (!event) {
    throw new DomainError("Event not found", "NOT_FOUND");
  }

  return event;
}

function findTier(store, eventId, tierId) {
  requireNonEmptyString(tierId, "tierId");

  const event = findEvent(store, eventId);
  const tier = event.tiers.get(tierId);
  if (!tier) {
    throw new DomainError("Ticket tier not found", "NOT_FOUND");
  }

  return { event, tier };
}

export function createStore() {
  return {
    events: new Map(),
    bookingsByReference: new Map(),
  };
}

function validateEventDetails(eventDetails, existingEvent) {
  requireObject(eventDetails, "eventDetails");
  requireNonEmptyString(eventDetails.title, "title");
  requireNonEmptyString(eventDetails.city, "city");
  requireNonEmptyString(eventDetails.venue, "venue");
  if (parseIsoDate(eventDetails.date) === null) {
    throw new DomainError("date must be a valid ISO date", "VALIDATION");
  }

  return {
    description: eventDetails.description === undefined
      ? existingEvent?.description ?? ""
      : optionalString(eventDetails.description, "description", 5000),
    category: eventDetails.category === undefined
      ? existingEvent?.category ?? ""
      : optionalString(eventDetails.category, "category", 80),
    coverImageUrl: eventDetails.coverImageUrl === undefined
      ? existingEvent?.coverImageUrl ?? ""
      : coverImageUrl(eventDetails.coverImageUrl),
  };
}

export function createEvent(store, eventDetails) {
  requireObject(store, "store");
  const metadata = validateEventDetails(eventDetails);

  const event = {
    id: newId(),
    status: "DRAFT",
    title: eventDetails.title,
    city: eventDetails.city,
    venue: eventDetails.venue,
    date: eventDetails.date,
    ...metadata,
    tiers: new Map(),
  };

  store.events.set(event.id, event);
  return event;
}

export function updateEvent(store, eventId, eventDetails) {
  requireObject(store, "store");
  const event = findEvent(store, eventId);
  const metadata = validateEventDetails(eventDetails, event);

  event.title = eventDetails.title;
  event.city = eventDetails.city;
  event.venue = eventDetails.venue;
  event.date = eventDetails.date;
  Object.assign(event, metadata);
  return event;
}

export function addTier(store, eventId, tierDetails) {
  requireObject(store, "store");
  requireObject(tierDetails, "tierDetails");

  const event = findEvent(store, eventId);
  requireNonEmptyString(tierDetails.name, "name");
  requirePositiveInteger(tierDetails.priceKobo, "priceKobo");
  requirePositiveInteger(tierDetails.capacity, "capacity");

  const tier = {
    id: newId(),
    name: tierDetails.name,
    priceKobo: tierDetails.priceKobo,
    capacity: tierDetails.capacity,
    sold: 0,
    waitlist: new WaitlistQueue(),
    get seatsLeft() {
      return this.capacity - this.sold;
    },
  };

  event.tiers.set(tier.id, tier);
  return tier;
}

export function bookTickets(store, eventId, tierId, ticketCount) {
  requireObject(store, "store");
  requireTicketQuantity(ticketCount);

  const { tier } = findTier(store, eventId, tierId);
  const availableTickets = tier.capacity - tier.sold;

  if (ticketCount > availableTickets) {
    throw new DomainError("Not enough tickets available", "SOLD_OUT");
  }

  let reference = newReference();
  while (store.bookingsByReference.has(reference)) {
    reference = newReference();
  }

  const booking = {
    id: newId(),
    reference,
    eventId,
    tierId,
    ticketCount,
    totalPriceKobo: tier.priceKobo * ticketCount,
    status: "PENDING",
    cancelled: false,
  };

  store.bookingsByReference.set(reference, booking);
  tier.sold += ticketCount;
  return booking;
}

export function findBookingByReference(store, bookingReference) {
  requireObject(store, "store");
  requireNonEmptyString(bookingReference, "bookingReference");

  const booking = store.bookingsByReference.get(bookingReference);
  if (!booking) {
    throw new DomainError("Booking not found", "NOT_FOUND");
  }

  return booking;
}

export function cancelBooking(store, bookingReference) {
  requireObject(store, "store");
  requireNonEmptyString(bookingReference, "bookingReference");

  const booking = store.bookingsByReference.get(bookingReference);
  if (!booking) {
    throw new DomainError("Booking not found", "NOT_FOUND");
  }

  if (booking.cancelled) {
    throw new DomainError("Booking has already been cancelled", "VALIDATION");
  }

  const { tier } = findTier(store, booking.eventId, booking.tierId);

  tier.sold -= booking.ticketCount;
  booking.cancelled = true;

  return booking;
}

export function joinWaitlist(store, eventId, tierId, customer) {
  requireObject(store, "store");
  requireObject(customer, "customer");

  const { tier } = findTier(store, eventId, tierId);
  requireNonEmptyString(customer.name, "customer.name");

  const requestedTicketCount =
    customer.requestedTicketCount ??
    customer.ticketCount ??
    customer.quantity;

  requireTicketQuantity(requestedTicketCount);

  if (tier.sold !== tier.capacity) {
    throw new DomainError("The ticket tier is not sold out", "VALIDATION");
  }

  const waitlistEntry = {
    name: customer.name,
    requestedTicketCount,
  };

  tier.waitlist.enqueue(waitlistEntry);
  return waitlistEntry;
}

export function publishEvent(store, eventId) {
  requireObject(store, "store");
  const event = findEvent(store, eventId);

  if (event.tiers.size === 0) {
    throw new DomainError(
      "An event must have at least one ticket tier before publishing",
      "INVALID_STATE",
    );
  }

  event.status = "PUBLISHED";
  return event;
}

export function unpublishEvent(store, eventId) {
  requireObject(store, "store");
  const event = findEvent(store, eventId);
  event.status = "DRAFT";
  return event;
}

export function listEventSummaries(store, options = {}) {
  requireObject(store, "store");
  requireObject(options, "options");

  const { publishedOnly = true } = options;
  if (typeof publishedOnly !== "boolean") {
    throw new DomainError("publishedOnly must be a boolean", "VALIDATION");
  }

  if (!(store.events instanceof Map)) {
    throw new DomainError("store.events must be a Map", "VALIDATION");
  }

  const summaries = [];
  for (const event of store.events.values()) {
    if (publishedOnly && event.status !== "PUBLISHED") {
      continue;
    }

    summaries.push({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      date: event.date,
      status: event.status,
      ...(event.description ? { description: event.description } : {}),
      ...(event.category ? { category: event.category } : {}),
      ...(event.coverImageUrl ? { coverImageUrl: event.coverImageUrl } : {}),
      tiers: Array.from(event.tiers.values(), (tier) => ({
        id: tier.id,
        name: tier.name,
        priceKobo: tier.priceKobo,
        capacity: tier.capacity,
        sold: tier.sold,
        seatsLeft: tier.seatsLeft,
      })),
    });
  }

  return summaries;
}
