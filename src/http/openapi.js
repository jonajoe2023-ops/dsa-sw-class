function errorResponse(description) {
  return {
    description,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ApiError" },
      },
    },
  };
}

const errorResponses = {
  "400": errorResponse("VALIDATION or INVALID_JSON"),
  "401": errorResponse("UNAUTHENTICATED"),
  "403": errorResponse("FORBIDDEN"),
  "404": errorResponse("NOT_FOUND"),
  "409": errorResponse(
    "EMAIL_TAKEN, SOLD_OUT, NOT_SOLD_OUT, ALREADY_ON_WAITLIST, OFFER_EXPIRED, BOOKING_EXPIRED, EVENT_STARTED, INVALID_STATE or INVALID_TRANSITION",
  ),
  "502": errorResponse("REFUND_FAILED"),
  default: errorResponse("INTERNAL_ERROR"),
};

const paymentDeclinedResponse = errorResponse("PAYMENT_DECLINED");

const bearerSecurity = [{ BearerAuth: [] }];

function jsonBody(schema) {
  return {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: `#/components/schemas/${schema}` },
      },
    },
  };
}

function operation(summary, { parameters = [], body, responses, security }) {
  return {
    summary,
    parameters,
    ...(body ? { requestBody: jsonBody(body) } : {}),
    ...(security ? { security } : {}),
    responses: {
      ...responses,
      ...errorResponses,
    },
  };
}

const eventId = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "string" },
};
const bookingReference = {
  name: "reference",
  in: "path",
  required: true,
  schema: { type: "string" },
};
const offerId = {
  name: "offerId",
  in: "path",
  required: true,
  schema: { type: "string" },
};

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "EVENTLINE API",
    version: "1.0.0",
    description: "Group 150's SQLite-backed EVENTLINE ticketing API with Bearer authentication and simulated payments.",
  },
  servers: [{ url: "http://localhost:3000" }],
  paths: {
    "/api/auth/signup": {
      post: {
        summary: "Create an attendee or organizer account",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SignupInput" },
            },
          },
        },
        responses: {
          "201": {
            description: "Account created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthResult" },
              },
            },
          },
          "400": errorResponses["400"],
          "409": errorResponse("EMAIL_TAKEN"),
          default: errorResponses.default,
        },
      },
    },
    "/api/auth/login": {
      post: {
        summary: "Log in and receive a signed token",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LoginInput" },
            },
          },
        },
        responses: {
          "200": {
            description: "Login succeeded",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthResult" },
              },
            },
          },
          "401": errorResponse("INVALID_CREDENTIALS"),
          "400": errorResponses["400"],
          default: errorResponses.default,
        },
      },
    },
    "/api/auth/me": {
      get: {
        summary: "Return the authenticated user",
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Authenticated user",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MeResult" },
              },
            },
          },
          "401": errorResponses["401"],
          default: errorResponses.default,
        },
      },
    },
    "/health": {
      get: {
        summary: "Health check",
        responses: {
          "200": {
            description: "Server is healthy",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { status: { const: "ok" } },
                  required: ["status"],
                },
              },
            },
          },
        },
      },
    },
    "/api/events": {
      post: operation("Create a draft event", {
        security: bearerSecurity,
        body: "EventInput",
        responses: {
          "201": {
            description: "Draft event created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Event" },
              },
            },
          },
        },
      }),
      get: operation("Search and sort published events", {
        parameters: [
          ...["q", "city", "from", "to", "maxPriceCents", "onlyAvailable", "sort"].map(
            (name) => ({
              name,
              in: "query",
              required: false,
              schema: {
                type:
                  name === "maxPriceCents"
                    ? "integer"
                    : name === "onlyAvailable"
                      ? "boolean"
                      : "string",
              },
            }),
          ),
        ],
        responses: {
          "200": {
            description: "Filtered public events",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    events: {
                      type: "array",
                      items: { $ref: "#/components/schemas/EventSummary" },
                    },
                  },
                  required: ["events"],
                },
              },
            },
          },
        },
      }),
    },
    "/api/events/{id}": {
      get: operation("Get event details and tiers", {
        parameters: [eventId],
        responses: {
          "200": {
            description: "Event details",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Event" },
              },
            },
          },
        },
      }),
      put: operation("Update an event owned by the authenticated organizer", {
        parameters: [eventId],
        security: bearerSecurity,
        body: "EventInput",
        responses: {
          "200": {
            description: "Updated event details",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Event" },
              },
            },
          },
        },
      }),
    },
    "/api/events/{id}/tiers": {
      post: operation("Add a ticket tier", {
        parameters: [eventId],
        security: bearerSecurity,
        body: "TierInput",
        responses: {
          "201": {
            description: "Ticket tier created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Tier" },
              },
            },
          },
        },
      }),
    },
    "/api/events/{id}/publish": {
      post: operation("Publish an event", {
        parameters: [eventId],
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Event published",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Event" },
              },
            },
          },
        },
      }),
    },
    "/api/events/{id}/unpublish": {
      post: operation("Unpublish an event", {
        parameters: [eventId],
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Event unpublished",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Event" },
              },
            },
          },
        },
      }),
    },
    "/api/organizer/events": {
      get: operation("List events owned by the authenticated organizer, including drafts", {
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Events owned by the organizer",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/OrganizerEventListResult" },
              },
            },
          },
        },
      }),
    },
    "/api/bookings": {
      post: operation("Book tickets from a tier", {
        security: bearerSecurity,
        body: "BookingInput",
        responses: {
          "201": {
            description: "Pending booking created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Booking" },
              },
            },
          },
        },
      }),
      get: operation("List bookings owned by the authenticated attendee", {
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Bookings owned by the attendee",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/BookingListResult" },
              },
            },
          },
        },
      }),
    },
    "/api/bookings/{reference}": {
      get: operation("Get a booking owned by the caller", {
        parameters: [bookingReference],
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Booking details",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Booking" },
              },
            },
          },
        },
      }),
    },
    "/api/bookings/{reference}/refund-preview": {
      get: operation("Preview the refund before cancelling a booking", {
        parameters: [bookingReference],
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Refund amount for the authenticated attendee's booking",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/RefundPreview" },
              },
            },
          },
        },
      }),
    },
    "/api/bookings/{reference}/pay": {
      post: operation("Pay for a booking with a mock payment token", {
        parameters: [bookingReference],
        security: bearerSecurity,
        body: "PaymentInput",
        responses: {
          "200": {
            description: "Booking paid",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Booking" },
              },
            },
          },
          "402": paymentDeclinedResponse,
        },
      }),
    },
    "/api/bookings/{reference}/cancel": {
      post: operation("Cancel a pending or paid booking and release its seats", {
        parameters: [bookingReference],
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Booking cancelled",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Booking" },
              },
            },
          },
        },
      }),
    },
    "/api/waitlist": {
      post: operation("Join a sold-out ticket tier waitlist", {
        security: bearerSecurity,
        body: "WaitlistInput",
        responses: {
          "201": {
            description: "Attendee added to the end of the waitlist",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/WaitlistEntry" },
              },
            },
          },
        },
      }),
    },
    "/api/waitlist/offers": {
      get: operation("List active waitlist offers for the authenticated attendee", {
        security: bearerSecurity,
        responses: {
          "200": {
            description: "Active offers with their expiry times",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/WaitlistOfferListResult" },
              },
            },
          },
        },
      }),
    },
    "/api/waitlist/offers/{offerId}/accept": {
      post: operation("Accept an active waitlist offer", {
        parameters: [offerId],
        security: bearerSecurity,
        responses: {
          "201": {
            description: "Pending booking created from the held seats",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Booking" },
              },
            },
          },
        },
      }),
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
    schemas: {
      SignupInput: {
        type: "object",
        properties: {
          email: { type: "string", format: "email", example: "attendee@example.com" },
          password: { type: "string", minLength: 8, writeOnly: true },
          role: { type: "string", enum: ["attendee", "organizer"], default: "attendee" },
        },
        required: ["email", "password"],
      },
      LoginInput: {
        type: "object",
        properties: {
          email: { type: "string", format: "email", example: "attendee@example.com" },
          password: { type: "string", minLength: 8, writeOnly: true },
        },
        required: ["email", "password"],
      },
      AuthUser: {
        type: "object",
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email" },
          role: { type: "string", enum: ["attendee", "organizer", "staff"] },
        },
        required: ["id", "email", "role"],
      },
      AuthResult: {
        type: "object",
        properties: {
          user: { $ref: "#/components/schemas/AuthUser" },
          token: { type: "string" },
        },
        required: ["user", "token"],
      },
      MeResult: {
        type: "object",
        properties: {
          user: { $ref: "#/components/schemas/AuthUser" },
        },
        required: ["user"],
      },
      ApiError: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
            },
            required: ["code", "message"],
          },
        },
        required: ["error"],
      },
      EventInput: {
        type: "object",
        properties: {
          title: { type: "string", example: "Lagos Tech Meetup" },
          city: { type: "string", example: "Lagos" },
          venue: { type: "string", example: "Landmark Centre" },
          description: { type: "string", maxLength: 5000 },
          category: { type: "string", maxLength: 80 },
          coverImageUrl: {
            anyOf: [
              { type: "string", format: "uri", maxLength: 2048 },
              { type: "string", maxLength: 0 },
            ],
            description: "Optional HTTPS cover-image URL; an empty string clears an existing image",
          },
          startsAt: { type: "string", format: "date-time", example: "2026-12-05T17:00:00Z" },
        },
        required: ["title", "city", "venue", "startsAt"],
      },
      TierInput: {
        type: "object",
        properties: {
          name: { type: "string", example: "General" },
          priceCents: { type: "integer", minimum: 1, example: 500000 },
          capacity: { type: "integer", minimum: 1, example: 100 },
        },
        required: ["name", "priceCents", "capacity"],
      },
      BookingInput: {
        type: "object",
        properties: {
          tierId: { type: "string" },
          quantity: { type: "integer", minimum: 1, maximum: 10, example: 2 },
        },
        required: ["tierId", "quantity"],
      },
      PaymentInput: {
        type: "object",
        properties: {
          paymentToken: { type: "string", enum: ["tok_success", "tok_declined"] },
        },
        required: ["paymentToken"],
      },
      WaitlistInput: {
        type: "object",
        properties: {
          tierId: { type: "string" },
          quantity: { type: "integer", minimum: 1, maximum: 10 },
        },
        required: ["tierId", "quantity"],
      },
      WaitlistEntry: {
        type: "object",
        properties: {
          id: { type: "string" },
          tierId: { type: "string" },
          quantity: { type: "integer" },
          status: { type: "string", const: "queued" },
        },
        required: ["id", "tierId", "quantity", "status"],
      },
      WaitlistOffer: {
        type: "object",
        properties: {
          id: { type: "string" },
          eventId: { type: "string" },
          tierId: { type: "string" },
          quantity: { type: "integer" },
          expiresAt: { type: "string", format: "date-time" },
          status: { type: "string", const: "active" },
        },
        required: ["id", "eventId", "tierId", "quantity", "expiresAt", "status"],
      },
      WaitlistOfferListResult: {
        type: "object",
        properties: {
          offers: {
            type: "array",
            items: { $ref: "#/components/schemas/WaitlistOffer" },
          },
        },
        required: ["offers"],
      },
      RefundPreview: {
        type: "object",
        properties: {
          reference: { type: "string" },
          status: { type: "string", enum: ["pending", "paid"] },
          amountCents: { type: "integer" },
          refundAmountCents: { type: "integer" },
        },
        required: ["reference", "status", "amountCents", "refundAmountCents"],
      },
      Tier: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          priceCents: { type: "integer" },
          capacity: { type: "integer" },
          sold: { type: "integer" },
          seatsLeft: { type: "integer" },
        },
        required: ["id", "name", "priceCents", "capacity", "sold", "seatsLeft"],
      },
      Event: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          city: { type: "string" },
          venue: { type: "string" },
          description: { type: "string" },
          category: { type: "string" },
          coverImageUrl: {
            type: "string",
            description: "An empty string when the organizer has not provided an image",
          },
          startsAt: { type: "string", format: "date-time" },
          status: { type: "string", enum: ["draft", "published"] },
          tiers: { type: "array", items: { $ref: "#/components/schemas/Tier" } },
        },
        required: [
          "id",
          "title",
          "city",
          "venue",
          "description",
          "category",
          "coverImageUrl",
          "startsAt",
          "status",
          "tiers",
        ],
      },
      EventSummary: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          city: { type: "string" },
          venue: { type: "string" },
          description: { type: "string" },
          category: { type: "string" },
          coverImageUrl: { type: "string", format: "uri" },
          startsAt: { type: "string" },
          status: { type: "string" },
          tiers: { type: "array", items: { $ref: "#/components/schemas/Tier" } },
        },
        required: ["id", "title", "city", "venue", "startsAt", "status", "tiers"],
      },
      OrganizerEventListResult: {
        type: "object",
        properties: {
          events: {
            type: "array",
            items: { $ref: "#/components/schemas/Event" },
          },
        },
        required: ["events"],
      },
      Booking: {
        type: "object",
        properties: {
          id: { type: "string" },
          reference: { type: "string" },
          eventId: { type: "string" },
          tierId: { type: "string" },
          userId: { type: "string" },
          quantity: { type: "integer" },
          amountCents: { type: "integer" },
          status: {
            type: "string",
            enum: ["pending", "paid", "cancelled", "refunded", "checked_in"],
          },
          refundAmountCents: { type: "integer" },
        },
        required: [
          "id",
          "reference",
          "eventId",
          "tierId",
          "userId",
          "quantity",
          "amountCents",
          "status",
          "refundAmountCents",
        ],
      },
      BookingListResult: {
        type: "object",
        properties: {
          bookings: {
            type: "array",
            items: { $ref: "#/components/schemas/Booking" },
          },
        },
        required: ["bookings"],
      },
    },
  },
};
