# API examples (Build 4)

Build 4 keeps data in memory. Start the server in one terminal; it listens at
`http://localhost:3000`. Data is reset when the server restarts.

```bash
npm start
```

The interactive API reference is at http://localhost:3000/docs and its OpenAPI
document is at http://localhost:3000/openapi.json. Regenerate the checked-in
document after changing routes:

```bash
npm run export:openapi
```

Until Build 7 adds login, the caller identifies themselves using `x-user-id`.
Create a new event and tier, then use the returned ids and booking reference
in the later commands.

## Errors

Every error uses this JSON shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Not enough tickets available" } }
```

| Code | Status | Meaning |
|---|---:|---|
| `VALIDATION`, `INVALID_JSON` | 400 | Input is missing or invalid |
| `UNAUTHENTICATED` | 401 | A required `x-user-id` header is missing |
| `PAYMENT_DECLINED` | 402 | Mock payment declined; booking remains pending |
| `FORBIDDEN` | 403 | Caller does not own the event or booking |
| `NOT_FOUND` | 404 | Event, tier, booking or route does not exist |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Request conflicts with current state |

## 1. Create an event

```bash
curl -i -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H 'x-user-id: org-1' \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-05T17:00:00Z"}'
```

The API responds `201` with a draft event. Save the returned id as `EVENT_ID`.

## 2. Add a ticket tier

`priceCents` is a whole-number minor-unit amount (kobo in this project).

```bash
curl -i -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H 'content-type: application/json' -H 'x-user-id: org-1' \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

The `201` response includes the tier id, `sold: 0` and `seatsLeft: 100`.
Save its id as `TIER_ID`.

## 3. Publish and search events

```bash
curl -i -X POST http://localhost:3000/api/events/$EVENT_ID/publish \
  -H 'x-user-id: org-1'
```

The response is `200` with `"status":"published"`. Publishing without a tier
returns `409 INVALID_STATE`.

Search supports optional `q`, `city`, `from`, `to`, `maxPriceCents`,
`onlyAvailable=true|false`, and `sort=date|price|availability` parameters.
A date-only `to` includes the whole date; draft events are omitted.

```bash
curl -i 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price'
```

To unpublish and hide an event without deleting its details or tiers:

```bash
curl -i -X POST http://localhost:3000/api/events/$EVENT_ID/unpublish \
  -H 'x-user-id: org-1'
```

Publish it again before continuing. Anyone can view event details and tiers:

```bash
curl -i http://localhost:3000/api/events/$EVENT_ID
```

## 4. Book tickets

```bash
curl -i -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

The API responds `201` with a pending booking, `amountCents` and a booking
`reference`. Save the reference as `REF`. Quantities must be whole numbers from
1 to 10 and cannot exceed available capacity.

Only the attendee who made the booking can view, pay for or cancel it:

```bash
curl -i http://localhost:3000/api/bookings/$REF -H 'x-user-id: ada'
```

## 5. Pay with the mock gateway

The gateway receives a payment token, never card details. `tok_success` is
approved and `tok_declined` is declined.

```bash
curl -i -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d '{"paymentToken":"tok_declined"}'
```

That call returns `402 PAYMENT_DECLINED` and the booking remains pending, so
the attendee may retry:

```bash
curl -i -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H 'x-user-id: ada' \
  -d '{"paymentToken":"tok_success"}'
```

The successful response is `200` with `"status":"paid"`. A second payment
attempt returns `409 INVALID_TRANSITION` without calling the gateway again.

## 6. Cancel an unpaid booking

Make a second booking, save its reference as `CANCEL_REF`, then cancel it:

```bash
curl -i -X POST http://localhost:3000/api/bookings/$CANCEL_REF/cancel \
  -H 'x-user-id: ada'
```

The response is `200` with `"status":"cancelled"` and the seats return to the
tier. Cancelling a paid booking returns `409 INVALID_STATE`; refunds arrive in
Build 8.

## Health check

```bash
curl -i http://localhost:3000/health
```
