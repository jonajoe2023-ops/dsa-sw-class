import { getConfig } from "../src/config.js";
import {
  addTier,
  createEvent,
  createStore,
  publishEvent,
} from "../src/domain/inventory.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";

const { databasePath } = getConfig();
const repository = createSqliteRepository(databasePath);

try {
  const existingEvents = await repository.listEvents();
  if (existingEvents.length > 0) {
    console.log(`Database already contains events; seed skipped (${databasePath}).`);
  } else {
    const store = createStore();
    const organizerId = "seed-organizer";

    const lagos = createEvent(store, {
      title: "Lagos Tech Meetup",
      city: "Lagos",
      venue: "Landmark Centre",
      date: "2026-12-05T17:00:00Z",
    });
    lagos.organizerId = organizerId;
    addTier(store, lagos.id, {
      name: "General",
      priceKobo: 500000,
      capacity: 100,
    });
    publishEvent(store, lagos.id);
    await repository.saveEvent(lagos);

    const abuja = createEvent(store, {
      title: "Abuja Jazz Night",
      city: "Abuja",
      venue: "Jazz Hall",
      date: "2026-12-06T19:00:00Z",
    });
    abuja.organizerId = organizerId;
    addTier(store, abuja.id, {
      name: "Balcony",
      priceKobo: 300000,
      capacity: 50,
    });
    publishEvent(store, abuja.id);
    await repository.saveEvent(abuja);

    console.log(`Seeded two published events (${databasePath}).`);
  }
} finally {
  await repository.close();
}
