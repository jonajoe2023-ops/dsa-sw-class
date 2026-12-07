import test from "node:test";
import assert from "node:assert/strict";

import { DomainError } from "../src/domain/errors.js";
import {
  addTier,
  bookTickets,
  createEvent,
  createStore,
  listEventSummaries,
  publishEvent,
  unpublishEvent,
} from "../src/domain/inventory.js";
import {
  filterEvents,
  searchEvents,
  sortEvents,
} from "../src/domain/eventSearch.js";
import { mergeSort } from "../src/domain/sorting.js";

function createEventWithTier({
  title = "Lagos Tech Conference",
  city = "Lagos",
  venue = "Convention Centre",
  date = "2026-12-10",
  priceKobo = 500000,
  capacity = 3,
} = {}) {
  const store = createStore();
  const event = createEvent(store, { title, city, venue, date });
  const tier = addTier(store, event.id, {
    name: "General Admission",
    priceKobo,
    capacity,
  });
  return { store, event, tier };
}

function summary({
  id,
  title,
  city = "Lagos",
  venue = "Convention Centre",
  date = "2026-12-05",
  tiers = [],
}) {
  return { id, title, city, venue, date, tiers };
}

test("S02: creates a new draft event hidden from the public list", () => {
  const store = createStore();
  const event = createEvent(store, {
    title: "Lagos Tech Conference",
    city: "Lagos",
    venue: "Convention Centre",
    date: "2026-12-10",
  });

  assert.equal(typeof event.id, "string");
  assert.equal(event.status, "DRAFT");
  assert.equal(store.events.get(event.id), event);
  assert.deepEqual(listEventSummaries(store), []);
  assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
});

test("S02: rejects missing title, missing city, and an impossible date without saving", () => {
  const invalidEvents = [
    { title: "", city: "Lagos", venue: "Hall", date: "2026-12-10" },
    { title: "Concert", city: " ", venue: "Hall", date: "2026-12-10" },
    { title: "Concert", city: "Lagos", venue: "Hall", date: "2026-02-30" },
  ];

  for (const eventDetails of invalidEvents) {
    const store = createStore();
    assert.throws(
      () => createEvent(store, eventDetails),
      (error) =>
        error instanceof DomainError && error.code === "VALIDATION",
    );
    assert.equal(store.events.size, 0);
  }
});

test("S03: adds a tier with zero tickets sold and all capacity available", () => {
  const { tier } = createEventWithTier({
    priceKobo: 500000,
    capacity: 100,
  });

  assert.equal(tier.name, "General Admission");
  assert.equal(tier.priceKobo, 500000);
  assert.equal(tier.capacity, 100);
  assert.equal(tier.sold, 0);
  assert.equal(tier.seatsLeft, 100);
});

test("S03: rejects fractional prices and capacities below one", () => {
  const store = createStore();
  const event = createEvent(store, {
    title: "Concert",
    city: "Lagos",
    venue: "Hall",
    date: "2026-12-10",
  });

  for (const tierDetails of [
    { name: "General", priceKobo: 500000.5, capacity: 10 },
    { name: "General", priceKobo: 500000, capacity: 0 },
  ]) {
    assert.throws(
      () => addTier(store, event.id, tierDetails),
      (error) =>
        error instanceof DomainError && error.code === "VALIDATION",
    );
  }

  assert.equal(event.tiers.size, 0);
});

test("S03: rejects adding a tier to a missing event", () => {
  const store = createStore();

  assert.throws(
    () =>
      addTier(store, "missing-event", {
        name: "General",
        priceKobo: 500000,
        capacity: 100,
      }),
    (error) => error instanceof DomainError && error.code === "NOT_FOUND",
  );
});

test("S04: publishing a tiered draft makes it public", () => {
  const { store, event } = createEventWithTier();

  const publishedEvent = publishEvent(store, event.id);

  assert.equal(publishedEvent, event);
  assert.equal(event.status, "PUBLISHED");
  assert.equal(listEventSummaries(store).length, 1);
  assert.equal(listEventSummaries(store)[0].id, event.id);
});

test("S04: unpublishing hides the event but preserves its details and tiers", () => {
  const { store, event, tier } = createEventWithTier();
  publishEvent(store, event.id);

  const unpublishedEvent = unpublishEvent(store, event.id);

  assert.equal(unpublishedEvent, event);
  assert.equal(event.status, "DRAFT");
  assert.equal(listEventSummaries(store).length, 0);
  assert.equal(store.events.get(event.id), event);
  assert.equal(event.title, "Lagos Tech Conference");
  assert.equal(event.tiers.get(tier.id), tier);
});

test("S04: rejects publishing an event with no tiers and leaves it hidden", () => {
  const store = createStore();
  const event = createEvent(store, {
    title: "Concert",
    city: "Lagos",
    venue: "Hall",
    date: "2026-12-10",
  });

  assert.throws(
    () => publishEvent(store, event.id),
    (error) =>
      error instanceof DomainError && error.code === "INVALID_STATE",
  );

  assert.equal(event.status, "DRAFT");
  assert.deepEqual(listEventSummaries(store), []);
});

test("S05: searches titles case-insensitively", () => {
  const events = [
    summary({ id: "1", title: "Lagos Tech Meetup" }),
    summary({ id: "2", title: "Abuja Jazz Night", city: "Abuja" }),
  ];

  const result = searchEvents(events, { q: "JAZZ" }, "date");

  assert.deepEqual(result.map((event) => event.title), ["Abuja Jazz Night"]);
});

test("S05: searches venue names case-insensitively", () => {
  const events = [
    summary({ id: "1", title: "Evening Meetup", venue: "Civic Hall" }),
    summary({ id: "2", title: "Jazz Night", venue: "Music Theatre" }),
  ];

  const result = filterEvents(events, { q: "CIVIC" });

  assert.deepEqual(result.map((event) => event.id), ["1"]);
});

test("S05: filters cities case-insensitively by exact city name", () => {
  const events = [
    summary({ id: "1", title: "Lagos Meetup", city: "Lagos" }),
    summary({ id: "2", title: "Abuja Jazz", city: "Abuja" }),
  ];

  const result = filterEvents(events, { city: "lagos" });

  assert.deepEqual(result.map((event) => event.city), ["Lagos"]);
});

test("S05: filters by cheapest tier price and sorts cheapest first", () => {
  const events = [
    summary({
      id: "expensive",
      title: "Expensive",
      tiers: [{ priceKobo: 600000, capacity: 10, sold: 0 }],
    }),
    summary({
      id: "cheap",
      title: "Cheap",
      tiers: [
        { priceKobo: 250000, capacity: 10, sold: 0 },
        { priceKobo: 400000, capacity: 10, sold: 0 },
      ],
    }),
    summary({ id: "no-tiers", title: "No Tiers" }),
  ];

  const result = searchEvents(
    events,
    { maxPriceCents: 500000 },
    "price",
  );

  assert.deepEqual(result.map((event) => event.id), ["cheap"]);
});

test("S05: includes an event whose cheapest tier equals the maximum price", () => {
  const events = [
    summary({
      id: "at-limit",
      title: "At Limit",
      tiers: [
        { priceKobo: 500000, capacity: 10, sold: 0 },
        { priceKobo: 700000, capacity: 10, sold: 0 },
      ],
    }),
    summary({
      id: "over-limit",
      title: "Over Limit",
      tiers: [{ priceKobo: 500001, capacity: 10, sold: 0 }],
    }),
    summary({ id: "no-tiers", title: "No Tiers" }),
  ];

  const result = filterEvents(events, { maxPriceCents: 500000 });

  assert.deepEqual(result.map((event) => event.id), ["at-limit"]);
});

test("S05: sorts by date and breaks same-date ties by title then id", () => {
  const events = [
    summary({ id: "z", title: "Zulu", date: "2026-12-05" }),
    summary({ id: "b", title: "Alpha", date: "2026-12-05" }),
    summary({ id: "a", title: "Alpha", date: "2026-12-05" }),
    summary({ id: "early", title: "Later title", date: "2026-12-04" }),
  ];

  const result = sortEvents(events, "date");

  assert.deepEqual(
    result.map((event) => event.id),
    ["early", "a", "b", "z"],
  );
});

test("S05: a date-only upper bound includes events later that day", () => {
  const events = [
    summary({
      id: "same-day",
      title: "Evening Event",
      date: "2026-12-05T17:00:00",
    }),
    summary({
      id: "next-day",
      title: "Next Day Event",
      date: "2026-12-06T09:00:00",
    }),
  ];

  const result = filterEvents(events, { to: "2026-12-05" });

  assert.deepEqual(result.map((event) => event.id), ["same-day"]);
});

test("S05: date range boundaries are inclusive", () => {
  const events = [
    summary({ id: "start", title: "Start", date: "2026-12-05T00:00:00Z" }),
    summary({ id: "middle", title: "Middle", date: "2026-12-06T12:00:00Z" }),
    summary({ id: "end", title: "End", date: "2026-12-07T23:59:59Z" }),
    summary({ id: "outside", title: "Outside", date: "2026-12-08T00:00:00Z" }),
  ];

  const result = filterEvents(events, {
    from: "2026-12-05",
    to: "2026-12-07",
  });

  assert.deepEqual(
    result.map((event) => event.id),
    ["start", "middle", "end"],
  );
});

test("S05: rejects invalid dates, fractional maximum prices, and unknown sorts", () => {
  const events = [summary({ id: "one", title: "One" })];

  assert.throws(
    () => filterEvents(events, { from: "2026-02-30" }),
    (error) => error instanceof DomainError && error.code === "VALIDATION",
  );
  assert.throws(
    () => filterEvents(events, { maxPriceCents: 100.5 }),
    (error) => error instanceof DomainError && error.code === "VALIDATION",
  );
  assert.throws(
    () => sortEvents(events, "random"),
    (error) => error instanceof DomainError && error.code === "VALIDATION",
  );
});

test("S05: filtering and sorting return new lists without changing the original", () => {
  const events = [
    summary({ id: "b", title: "Beta", date: "2026-12-06" }),
    summary({ id: "a", title: "Alpha", date: "2026-12-05" }),
  ];
  const originalItems = events.slice();

  const filtered = filterEvents(events, { city: "Lagos" });
  const sorted = sortEvents(events, "date");
  const searched = searchEvents(events, { q: "a" }, "date");

  assert.notEqual(filtered, events);
  assert.notEqual(sorted, events);
  assert.notEqual(searched, events);
  assert.deepEqual(events, originalItems);
  assert.deepEqual(sorted.map((event) => event.id), ["a", "b"]);
  assert.deepEqual(searched, sorted);
});

test("S05: filters for events with available seats when requested", () => {
  const events = [
    summary({
      id: "available",
      title: "Available",
      tiers: [{ capacity: 3, sold: 2 }],
    }),
    summary({
      id: "sold-out",
      title: "Sold Out",
      tiers: [{ capacity: 3, sold: 3 }],
    }),
  ];

  const result = filterEvents(events, { onlyAvailable: true });

  assert.deepEqual(result.map((event) => event.id), ["available"]);
});

test("S05: an empty input produces new empty results", () => {
  const empty = [];

  assert.notEqual(mergeSort(empty, () => 0), empty);
  assert.notEqual(filterEvents(empty), empty);
  assert.notEqual(sortEvents(empty, "date"), empty);
  assert.deepEqual(searchEvents(empty, {}, "date"), []);
});

test("mergeSort is stable and does not change its input", () => {
  const items = [
    { key: 2, label: "first two" },
    { key: 1, label: "one" },
    { key: 2, label: "second two" },
  ];
  const originalItems = items.slice();

  const result = mergeSort(items, (left, right) => left.key - right.key);

  assert.notEqual(result, items);
  assert.deepEqual(
    result.map((item) => item.label),
    ["one", "first two", "second two"],
  );
  assert.deepEqual(items, originalItems);
});

test("sortEvents orders prices and availability, with events lacking prices last", () => {
  const events = [
    summary({
      id: "few-seats",
      title: "Few Seats",
      tiers: [{ priceKobo: 100000, capacity: 5, sold: 4 }],
    }),
    summary({
      id: "many-seats",
      title: "Many Seats",
      tiers: [{ priceKobo: 200000, capacity: 10, sold: 1 }],
    }),
    summary({ id: "no-price", title: "No Price" }),
  ];

  assert.deepEqual(
    sortEvents(events, "availability").map((event) => event.id),
    ["many-seats", "few-seats", "no-price"],
  );
  assert.deepEqual(
    sortEvents(events, "price").map((event) => event.id),
    ["few-seats", "many-seats", "no-price"],
  );
});

test("S06: booking a published event creates a pending booking and leaves one seat", () => {
  const { store, event, tier } = createEventWithTier({
    capacity: 3,
    priceKobo: 500000,
  });
  publishEvent(store, event.id);

  const booking = bookTickets(store, event.id, tier.id, 2);

  assert.equal(booking.status, "PENDING");
  assert.equal(booking.ticketCount, 2);
  assert.equal(booking.totalPriceKobo, 1000000);
  assert.equal(tier.seatsLeft, 1);
});

test("S06: a sold-out booking is rejected without changing inventory or bookings", () => {
  const { store, event, tier } = createEventWithTier({
    capacity: 3,
  });
  publishEvent(store, event.id);
  bookTickets(store, event.id, tier.id, 2);
  const soldBefore = tier.sold;
  const bookingCountBefore = store.bookingsByReference.size;

  assert.throws(
    () => bookTickets(store, event.id, tier.id, 2),
    (error) => error instanceof DomainError && error.code === "SOLD_OUT",
  );

  assert.equal(tier.sold, soldBefore);
  assert.equal(store.bookingsByReference.size, bookingCountBefore);
});

test("S06: rejects zero, negative, fractional and over-limit ticket quantities", () => {
  const { store, event, tier } = createEventWithTier({
    capacity: 20,
  });
  publishEvent(store, event.id);

  for (const ticketCount of [0, -1, 1.5, 11]) {
    assert.throws(
      () => bookTickets(store, event.id, tier.id, ticketCount),
      (error) =>
        error instanceof DomainError && error.code === "VALIDATION",
    );
  }

  assert.equal(tier.sold, 0);
  assert.equal(store.bookingsByReference.size, 0);
});
