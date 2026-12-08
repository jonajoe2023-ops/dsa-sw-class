import { createMemoryRepository } from "../repositories/memory.js";
import { createBookingService } from "../services/bookingService.js";
import { createEventService } from "../services/eventService.js";
import { createMockPaymentGateway } from "../lib/mockPaymentGateway.js";
import { DomainError } from "../domain/errors.js";
import { createRouter } from "./router.js";

function response(statusCode, body) {
  return { statusCode, body };
}

function searchCriteria(url) {
  const criteria = {};
  for (const key of ["q", "city", "from", "to"]) {
    const value = url.searchParams.get(key);
    if (value !== null) {
      criteria[key] = value;
    }
  }

  const maxPriceCents = url.searchParams.get("maxPriceCents");
  if (maxPriceCents !== null) {
    if (!/^\d+$/.test(maxPriceCents)) {
      throw new DomainError("maxPriceCents must be a whole number", "VALIDATION");
    }
    criteria.maxPriceCents = Number(maxPriceCents);
  }

  const onlyAvailable = url.searchParams.get("onlyAvailable");
  if (onlyAvailable !== null) {
    if (onlyAvailable !== "true" && onlyAvailable !== "false") {
      throw new DomainError(
        "onlyAvailable must be true or false",
        "VALIDATION",
      );
    }
    criteria.onlyAvailable = onlyAvailable === "true";
  }

  return { criteria, sortBy: url.searchParams.get("sort") ?? "date" };
}

export function createApiRouter({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  const router = createRouter();
  const events = createEventService(repository);
  const bookings = createBookingService(repository, paymentGateway);

  router
    .add("POST", "/api/events", async ({ request: req, body }) =>
      response(201, await events.create(body, req.headers["x-user-id"])),
    )
    .add("POST", "/api/events/:id/tiers", async ({ request: req, params, body }) =>
      response(
        201,
        await events.addTier(params.id, body, req.headers["x-user-id"]),
      ),
    )
    .add("POST", "/api/events/:id/publish", async ({ request: req, params }) =>
      response(200, await events.publish(params.id, req.headers["x-user-id"])),
    )
    .add("POST", "/api/events/:id/unpublish", async ({ request: req, params }) =>
      response(200, await events.unpublish(params.id, req.headers["x-user-id"])),
    )
    .add("GET", "/api/events", async ({ url }) => {
      const { criteria, sortBy } = searchCriteria(url);
      return response(200, { events: await events.search(criteria, sortBy) });
    })
    .add("GET", "/api/events/:id", async ({ params }) =>
      response(200, await events.getById(params.id)),
    )
    .add("POST", "/api/bookings", async ({ request: req, body }) =>
      response(201, await bookings.book(body, req.headers["x-user-id"])),
    )
    .add("GET", "/api/bookings/:reference", async ({ request: req, params }) =>
      response(
        200,
        await bookings.get(params.reference, req.headers["x-user-id"]),
      ),
    )
    .add(
      "POST",
      "/api/bookings/:reference/pay",
      async ({ request: req, params, body }) =>
        response(
          200,
          await bookings.pay(
            params.reference,
            body,
            req.headers["x-user-id"],
          ),
        ),
    )
    .add(
      "POST",
      "/api/bookings/:reference/cancel",
      async ({ request: req, params }) =>
        response(
          200,
          await bookings.cancel(params.reference, req.headers["x-user-id"]),
        ),
    );

  return router;
}
