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
  "409": errorResponse("SOLD_OUT, INVALID_STATE or INVALID_TRANSITION"),
  default: errorResponse("INTERNAL_ERROR"),
};

const paymentDeclinedResponse = errorResponse("PAYMENT_DECLINED");

const userHeader = {
  name: "x-user-id",
  in: "header",
  required: true,
  schema: { type: "string" },
  description: "Temporary caller identity until Build 7 authentication.",
};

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

function operation(summary, { parameters = [], body, responses }) {
  return {
    summary,
    parameters,
    ...(body ? { requestBody: jsonBody(body) } : {}),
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

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Event Ticketing Platform API",
    version: "1.0.0",
    description: "Build 4 REST API. Data is held in memory and payments are simulated.",
  },
  servers: [{ url: "http://localhost:3000" }],
  paths: {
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
        parameters: [userHeader],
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
    },
    "/api/events/{id}/tiers": {
      post: operation("Add a ticket tier", {
        parameters: [eventId, userHeader],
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
        parameters: [eventId, userHeader],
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
        parameters: [eventId, userHeader],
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
    "/api/bookings": {
      post: operation("Book tickets from a tier", {
        parameters: [userHeader],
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
    },
    "/api/bookings/{reference}": {
      get: operation("Get a booking owned by the caller", {
        parameters: [bookingReference, userHeader],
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
    "/api/bookings/{reference}/pay": {
      post: operation("Pay for a booking with a mock payment token", {
        parameters: [bookingReference, userHeader],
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
      post: operation("Cancel an unpaid booking", {
        parameters: [bookingReference, userHeader],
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
  },
  components: {
    schemas: {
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
          startsAt: { type: "string", format: "date-time" },
          status: { type: "string", enum: ["draft", "published"] },
          tiers: { type: "array", items: { $ref: "#/components/schemas/Tier" } },
        },
        required: ["id", "title", "city", "venue", "startsAt", "status", "tiers"],
      },
      EventSummary: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          city: { type: "string" },
          venue: { type: "string" },
          startsAt: { type: "string" },
          status: { type: "string" },
          tiers: { type: "array", items: { $ref: "#/components/schemas/Tier" } },
        },
        required: ["id", "title", "city", "venue", "startsAt", "status", "tiers"],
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
          status: { type: "string", enum: ["pending", "paid", "cancelled"] },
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
        ],
      },
    },
  },
};
