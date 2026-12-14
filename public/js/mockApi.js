import { mockEvents as build6MockEvents } from "./mockData.js";

function apiError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function copyEvent(event) {
  return {
    ...event,
    tiers: event.tiers.map((tier) => ({
      ...tier,
      seatsLeft: tier.capacity - tier.sold,
    })),
  };
}

function eventDate(event) {
  const value = dateFilterValue(event.startsAt);
  if (value === undefined) {
    throw apiError("Event date must be a valid ISO date", "VALIDATION");
  }
  return value;
}

function dateFilterValue(value, inclusiveEnd = false) {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") {
    throw apiError("Date filters must be ISO date strings", "VALIDATION");
  }

  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) {
    throw apiError("Date filters must be valid ISO dates", "VALIDATION");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateOnly = match[4] === undefined;
  const leapYear =
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31, leapYear ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31,
  ];

  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) {
    throw apiError("Date filters must be valid ISO dates", "VALIDATION");
  }

  if (dateOnly) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(
      inclusiveEnd ? 23 : 0,
      inclusiveEnd ? 59 : 0,
      inclusiveEnd ? 59 : 0,
      inclusiveEnd ? 999 : 0,
    );
    return date.getTime();
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const timezone = match[8];
  if (hour > 23 || minute > 59 || second > 59) {
    throw apiError("Date filters must be valid ISO dates", "VALIDATION");
  }
  if (timezone && timezone !== "Z") {
    const offsetHour = Number(timezone.slice(1, 3));
    const offsetMinute = Number(timezone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw apiError("Date filters must be valid ISO dates", "VALIDATION");
    }
  }

  const timestamp = Date.parse(timezone ? value : `${value}Z`);
  if (!Number.isFinite(timestamp)) {
    throw apiError("Date filters must be valid ISO dates", "VALIDATION");
  }
  return timestamp;
}

function cheapestPrice(event) {
  if (!Array.isArray(event.tiers)) {
    throw apiError("Event tiers must be an array", "VALIDATION");
  }
  if (event.tiers.length === 0) return null;
  return event.tiers.reduce((lowest, tier) => {
    if (!Number.isSafeInteger(tier.priceCents) || tier.priceCents < 0) {
      throw apiError("Ticket prices must be whole minor units", "VALIDATION");
    }
    return lowest === null || tier.priceCents < lowest ? tier.priceCents : lowest;
  }, null);
}

function seatsAvailable(event) {
  return event.tiers.reduce((total, tier) => {
    const seatsLeft = tier.capacity - tier.sold;
    if (!Number.isSafeInteger(seatsLeft) || seatsLeft < 0) {
      throw apiError("Ticket availability is invalid", "VALIDATION");
    }
    return total + seatsLeft;
  }, 0);
}

function compareText(left, right) {
  return left === right ? 0 : left < right ? -1 : 1;
}

function compareEvents(left, right, sortBy) {
  let result = 0;
  if (sortBy === "date") {
    result = eventDate(left) - eventDate(right);
  } else if (sortBy === "price") {
    const leftPrice = cheapestPrice(left);
    const rightPrice = cheapestPrice(right);
    result = leftPrice === null
      ? rightPrice === null ? 0 : 1
      : rightPrice === null ? -1 : leftPrice - rightPrice;
  } else if (sortBy === "availability") {
    result = seatsAvailable(right) - seatsAvailable(left);
  } else {
    throw apiError("Unknown event sort option", "VALIDATION");
  }
  return result || compareText(left.title, right.title) || compareText(left.id, right.id);
}

export function filterMockEvents(events, criteria = {}) {
  if (!Array.isArray(events) || criteria === null || typeof criteria !== "object" || Array.isArray(criteria)) {
    throw apiError("Invalid event search criteria", "VALIDATION");
  }
  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;
  if (q !== undefined && typeof q !== "string") {
    throw apiError("Search text must be a string", "VALIDATION");
  }
  if (city !== undefined && typeof city !== "string") {
    throw apiError("City must be a string", "VALIDATION");
  }
  if (maxPriceCents !== undefined && !Number.isSafeInteger(maxPriceCents)) {
    throw apiError("Maximum price must be a whole number of kobo", "VALIDATION");
  }
  if (onlyAvailable !== undefined && typeof onlyAvailable !== "boolean") {
    throw apiError("Availability filter must be a boolean", "VALIDATION");
  }

  const fromTime = dateFilterValue(from);
  const toTime = dateFilterValue(to, true);
  const query = (q ?? "").toLowerCase();
  const normalizedCity = city?.toLowerCase();

  return events.filter((event) => {
    if (event.status !== "published") return false;
    if (
      query &&
      !event.title.toLowerCase().includes(query) &&
      !(event.venue ?? "").toLowerCase().includes(query)
    ) return false;
    if (normalizedCity !== undefined && event.city.toLowerCase() !== normalizedCity) return false;

    if (fromTime !== undefined || toTime !== undefined) {
      const timestamp = eventDate(event);
      if (fromTime !== undefined && timestamp < fromTime) return false;
      if (toTime !== undefined && timestamp > toTime) return false;
    }

    if (maxPriceCents !== undefined) {
      const price = cheapestPrice(event);
      if (price === null || price > maxPriceCents) return false;
    }
    if (onlyAvailable && seatsAvailable(event) === 0) return false;
    return true;
  });
}

export function sortMockEvents(events, sortBy = "date") {
  if (!["date", "price", "availability"].includes(sortBy)) {
    throw apiError("Unknown event sort option", "VALIDATION");
  }

  function mergeSort(items) {
    if (items.length < 2) return items.slice();
    const midpoint = Math.floor(items.length / 2);
    const left = mergeSort(items.slice(0, midpoint));
    const right = mergeSort(items.slice(midpoint));
    const merged = [];
    let leftIndex = 0;
    let rightIndex = 0;

    while (leftIndex < left.length && rightIndex < right.length) {
      if (compareEvents(left[leftIndex], right[rightIndex], sortBy) <= 0) {
        merged.push(left[leftIndex++]);
      } else {
        merged.push(right[rightIndex++]);
      }
    }

    return merged.concat(left.slice(leftIndex), right.slice(rightIndex));
  }

  return mergeSort(events);
}

export function createMockApi({
  events = build6MockEvents,
  now = () => Date.now(),
  holdDurationMs = 10 * 60 * 1000,
} = {}) {
  if (!Number.isSafeInteger(holdDurationMs) || holdDurationMs <= 0) {
    throw new TypeError("holdDurationMs must be a positive safe integer");
  }

  const storedEvents = events.map(copyEvent);
  const bookings = new Map();
  let nextBookingNumber = 1;

  function findTier(tierId) {
    for (const event of storedEvents) {
      const tier = event.tiers.find((candidate) => candidate.id === tierId);
      if (tier) return { event, tier };
    }
    return null;
  }

  function updateSeats(tier) {
    tier.seatsLeft = tier.capacity - tier.sold;
  }

  function release(booking) {
    const found = findTier(booking.tierId);
    if (found) {
      found.tier.sold -= booking.quantity;
      updateSeats(found.tier);
    }
  }

  function expireIfDue(booking) {
    if (
      booking.status === "pending" &&
      now() >= Date.parse(booking.holdExpiresAt)
    ) {
      release(booking);
      booking.status = "cancelled";
      booking.holdExpired = true;
      return true;
    }
    return false;
  }

  async function listEvents(criteria = {}, sortBy = "date") {
    const filtered = filterMockEvents(storedEvents, criteria);
    return {
      events: sortMockEvents(filtered, sortBy).map(copyEvent),
    };
  }

  async function getEvent(eventId) {
    const event = storedEvents.find(
      (candidate) => candidate.id === eventId && candidate.status === "published",
    );
    if (!event) throw apiError("Event not found", "NOT_FOUND");
    return copyEvent(event);
  }

  async function createBooking(input) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw apiError("Booking must be an object", "VALIDATION");
    }
    if (typeof input.tierId !== "string" || input.tierId.trim() === "") {
      throw apiError("tierId must be a non-empty string", "VALIDATION");
    }
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 10) {
      throw apiError("Quantity must be a whole number from 1 to 10", "VALIDATION");
    }

    const found = findTier(input.tierId);
    if (!found || found.event.status !== "published") {
      throw apiError("Published ticket tier not found", "NOT_FOUND");
    }
    if (input.quantity > found.tier.seatsLeft) {
      throw apiError("Not enough tickets available", "SOLD_OUT");
    }

    const amountCents = found.tier.priceCents * input.quantity;
    if (!Number.isSafeInteger(amountCents)) {
      throw apiError("Booking amount is too large", "VALIDATION");
    }
    found.tier.sold += input.quantity;
    updateSeats(found.tier);

    const number = nextBookingNumber++;
    const booking = {
      id: `mock-booking-${number}`,
      reference: `MOCK-${String(number).padStart(6, "0")}`,
      eventId: found.event.id,
      tierId: found.tier.id,
      userId: "mock-attendee",
      quantity: input.quantity,
      amountCents,
      status: "pending",
      holdExpiresAt: new Date(now() + holdDurationMs).toISOString(),
    };
    bookings.set(booking.reference, booking);
    return { ...booking };
  }

  async function pay(reference, input) {
    const booking = bookings.get(reference);
    if (!booking) throw apiError("Booking not found", "NOT_FOUND");
    expireIfDue(booking);
    if (booking.status !== "pending") {
      throw apiError("Booking can no longer be paid", "INVALID_TRANSITION");
    }
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw apiError("Payment must be an object", "VALIDATION");
    }
    if (!["tok_success", "tok_declined"].includes(input.paymentToken)) {
      throw apiError("Use a documented mock payment token", "VALIDATION");
    }
    if (input.paymentToken === "tok_declined") {
      throw apiError("The mock payment was declined", "PAYMENT_DECLINED");
    }

    booking.status = "paid";
    return { ...booking };
  }

  async function cancelBooking(reference) {
    const booking = bookings.get(reference);
    if (!booking) throw apiError("Booking not found", "NOT_FOUND");
    if (booking.status !== "pending") {
      throw apiError("Only a pending booking can be cancelled", "INVALID_TRANSITION");
    }
    release(booking);
    booking.status = "cancelled";
    return { ...booking };
  }

  async function expireBooking(reference) {
    const booking = bookings.get(reference);
    if (!booking) throw apiError("Booking not found", "NOT_FOUND");
    expireIfDue(booking);
    return { ...booking };
  }

  return { listEvents, getEvent, createBooking, pay, cancelBooking, expireBooking };
}

const mockApi = createMockApi();

export const listEvents = (...args) => mockApi.listEvents(...args);
export const getEvent = (...args) => mockApi.getEvent(...args);
export const createBooking = (...args) => mockApi.createBooking(...args);
export const pay = (...args) => mockApi.pay(...args);
export const expireBooking = (...args) => mockApi.expireBooking(...args);
