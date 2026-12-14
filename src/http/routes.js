import { createMemoryRepository } from "../repositories/memory.js";
import { createBookingService } from "../services/bookingService.js";
import { createEventService } from "../services/eventService.js";
import { createMockPaymentGateway } from "../lib/mockPaymentGateway.js";
import { DomainError } from "../domain/errors.js";
import { createRouter } from "./router.js";
import { registerAuthRoutes } from "../routes/auth.js";
import { createAuthService } from "../services/authService.js";
import { createSeatService } from "../services/seatService.js";
import { createWaitlistService } from "../services/waitlistService.js";
import { systemClock } from "../lib/clock.js";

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

async function authenticatedUser(authService, request) {
  const { user } = await authService.me(request.headers.authorization);
  return user;
}

async function authenticatedUserId(authService, request) {
  const user = await authenticatedUser(authService, request);
  return user.id;
}

function requireRole(user, role) {
  if (user.role !== role) {
    throw new DomainError(
      `This action requires the ${role} role`,
      "FORBIDDEN",
    );
  }
}

export function createApiRouter({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  tokenSecret,
  clock = systemClock,
  seatService: suppliedSeatService,
} = {}) {
  const router = createRouter();
  const events = createEventService(repository);
  const seats =
    suppliedSeatService ?? createSeatService(repository, { clock });
  const bookings = createBookingService(repository, paymentGateway, {
    clock,
    onSeatsFreed: seats.offerNext,
  });
  const waitlist = createWaitlistService(repository, {
    clock,
    seatService: seats,
  });
  const authService = createAuthService(repository, tokenSecret);

  router
    .add("POST", "/api/events", async ({ request, body }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(201, await events.create(body, user.id));
    })
    .add("POST", "/api/events/:id/tiers", async ({ request, params, body }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(201, await events.addTier(params.id, body, user.id));
    })
    .add("PUT", "/api/events/:id", async ({ request, params, body }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(200, await events.update(params.id, body, user.id));
    })
    .add("POST", "/api/events/:id/publish", async ({ request, params }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(200, await events.publish(params.id, user.id));
    })
    .add("POST", "/api/events/:id/unpublish", async ({ request, params }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(200, await events.unpublish(params.id, user.id));
    })
    .add("GET", "/api/organizer/events", async ({ request }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "organizer");
      return response(200, {
        events: await events.listForOrganizer(user.id),
      });
    })
    .add("GET", "/api/events", async ({ url }) => {
      const { criteria, sortBy } = searchCriteria(url);
      return response(200, { events: await events.search(criteria, sortBy) });
    })
    .add("GET", "/api/events/:id", async ({ params }) =>
      response(200, await events.getById(params.id)),
    )
    .add("POST", "/api/bookings", async ({ request, body }) => {
      const userId = await authenticatedUserId(authService, request);
      return response(201, await bookings.book(body, userId));
    })
    .add("POST", "/api/waitlist", async ({ request, body }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "attendee");
      return response(201, await waitlist.join(body, user.id));
    })
    .add("GET", "/api/waitlist/offers", async ({ request }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "attendee");
      return response(200, {
        offers: await waitlist.listOffers(user.id),
      });
    })
    .add(
      "POST",
      "/api/waitlist/offers/:offerId/accept",
      async ({ request, params }) => {
        const user = await authenticatedUser(authService, request);
        requireRole(user, "attendee");
        return response(
          201,
          await waitlist.accept(params.offerId, user.id),
        );
      },
    )
    .add("GET", "/api/bookings", async ({ request }) => {
      const user = await authenticatedUser(authService, request);
      requireRole(user, "attendee");
      return response(200, {
        bookings: await bookings.listForUser(user.id),
      });
    })
    .add("GET", "/api/bookings/:reference", async ({ request, params }) => {
      const userId = await authenticatedUserId(authService, request);
      return response(200, await bookings.get(params.reference, userId));
    })
    .add(
      "GET",
      "/api/bookings/:reference/refund-preview",
      async ({ request, params }) => {
        const userId = await authenticatedUserId(authService, request);
        return response(
          200,
          await bookings.previewCancel(params.reference, userId),
        );
      },
    )
    .add(
      "POST",
      "/api/bookings/:reference/pay",
      async ({ request, params, body }) => {
        const userId = await authenticatedUserId(authService, request);
        return response(
          200,
          await bookings.pay(params.reference, body, userId),
        );
      },
    )
    .add(
      "POST",
      "/api/bookings/:reference/cancel",
      async ({ request, params }) => {
        const userId = await authenticatedUserId(authService, request);
        return response(200, await bookings.cancel(params.reference, userId));
      },
    );
  registerAuthRoutes(router, authService);

  return router;
}
