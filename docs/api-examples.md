# API examples

The API uses SQLite and listens at `http://localhost:3000`. Set a local
development `TOKEN_SECRET` before starting it; do not commit real secrets.

```bash
export TOKEN_SECRET=replace-with-a-local-development-secret
npm start
```

The interactive API reference is at http://localhost:3000/docs and its OpenAPI
document is at http://localhost:3000/openapi.json. Regenerate the checked-in
document after changing routes:

```bash
npm run export:openapi
```

Sign up or log in to receive a signed token. Use the organizer token for event
management and the attendee token for booking operations. Copy the token from
each response into the corresponding shell variable for the examples below.

```bash
curl -i -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.com","password":"a-secure-password","role":"organizer"}'

curl -i -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"attendee@example.com","password":"another-secure-password"}'
```

Signup and login return `{ "user": { "id", "email", "role" }, "token" }`.
Create a new event and tier, then use the returned ids and booking reference
in the later commands.

After copying each token from its response, assign it for the following
commands:

```bash
ORGANIZER_TOKEN='paste the organizer token here'
ATTENDEE_TOKEN='paste the attendee token here'
```

## Errors

Every error uses this JSON shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Not enough tickets available" } }
```

| Code | Status | Meaning |
|---|---:|---|
| `VALIDATION`, `INVALID_JSON` | 400 | Input is missing or invalid |
| `UNAUTHENTICATED` | 401 | Bearer token is missing, invalid or expired |
| `PAYMENT_DECLINED` | 402 | Mock payment declined; booking remains pending |
| `FORBIDDEN` | 403 | Caller does not own the event or booking |
| `NOT_FOUND` | 404 | Event, tier, booking or route does not exist |
| `SOLD_OUT`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED`, `BOOKING_EXPIRED`, `EVENT_STARTED`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | Request conflicts with current state |
| `REFUND_FAILED` | 502 | The mock payment gateway could not complete the refund |

## 1. Create an event

Organizers may also provide a description, category, and HTTPS cover-image
URL. These fields are optional; the event pages show clear fallback text when
they have not been supplied.

```bash
curl -i -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-05T17:00:00Z","description":"An evening of technology talks and networking.","category":"Technology","coverImageUrl":"https://images.example.com/lagos-tech-meetup.jpg"}'
```

The API responds `201` with a draft event. Save the returned id as `EVENT_ID`.

## 2. Add a ticket tier

`priceCents` is a whole-number minor-unit amount (kobo in this project).

```bash
curl -i -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

The `201` response includes the tier id, `sold: 0` and `seatsLeft: 100`.
Save its id as `TIER_ID`.

## 3. Publish and search events

```bash
curl -i -X POST http://localhost:3000/api/events/$EVENT_ID/publish \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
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
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

Publish it again before continuing. Anyone can view event details and tiers:

```bash
curl -i http://localhost:3000/api/events/$EVENT_ID
```

## 4. Book tickets

```bash
curl -i -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

The API responds `201` with a pending booking, `amountCents` and a booking
`reference`. Save the reference as `REF`. Quantities must be whole numbers from
1 to 10 and cannot exceed available capacity.

Only the attendee who made the booking can view, pay for or cancel it:

```bash
curl -i http://localhost:3000/api/bookings/$REF -H "authorization: Bearer $ATTENDEE_TOKEN"
```

List only the signed-in attendee's bookings:

```bash
curl -i http://localhost:3000/api/bookings \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

List only the signed-in organizer's events, including drafts and unpublished
events:

```bash
curl -i http://localhost:3000/api/organizer/events \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

Update the details of an event you own. The request keeps existing ticket tiers
and publication status:

```bash
curl -i -X PUT http://localhost:3000/api/events/$EVENT_ID \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Updated Lagos Tech Meetup","city":"Lagos","venue":"New Hall","startsAt":"2026-12-05T17:00:00Z"}'
```

## 5. Pay with the mock gateway

The gateway receives a payment token, never card details. `tok_success` is
approved and `tok_declined` is declined.

```bash
curl -i -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_declined"}'
```

That call returns `402 PAYMENT_DECLINED` and the booking remains pending, so
the attendee may retry:

```bash
curl -i -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"paymentToken":"tok_success"}'
```

The successful response is `200` with `"status":"paid"`. A second payment
attempt returns `409 INVALID_TRANSITION` without calling the gateway again.

## 6. Cancel an unpaid booking

Make a second booking, save its reference as `CANCEL_REF`, then cancel it:

```bash
curl -i -X POST http://localhost:3000/api/bookings/$CANCEL_REF/cancel \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The response is `200` with `"status":"cancelled"` and the seats return to the
tier.

## 7. Preview and request a paid-booking refund

For a paid booking, preview the policy result before confirming cancellation:

```bash
curl -i http://localhost:3000/api/bookings/$REF/refund-preview \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The response is `200` with `reference`, `status`, `amountCents`, and
`refundAmountCents`. Refunds are 100% at least 7 days before the event, 50%
from 2 days to under 7 days, and 0% under 2 days; the half refund is rounded
down to a whole minor currency unit. An event that has started cannot be
cancelled (`409 EVENT_STARTED`).

Confirm cancellation separately:

```bash
curl -i -X POST http://localhost:3000/api/bookings/$REF/cancel \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The response is `200` with the final booking status and
`refundAmountCents`. A positive refund changes the status to `refunded`; a zero
refund changes it to `cancelled`. A repeated cancellation is rejected and
does not release seats or refund again.

## 8. Join a sold-out tier's waitlist

Use the tier id and desired quantity. Joining is allowed only when the tier is
sold out, and the same attendee cannot join the same tier twice:

```bash
curl -i -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

The `201` response contains the waitlist entry's `id`, `tierId`, `quantity`
and `status`. A tier with seats remaining returns `409 NOT_SOLD_OUT`; a repeat
entry returns `409 ALREADY_ON_WAITLIST`.

When seats are released, an eligible attendee receives a 10-minute offer.
List your currently active offers:

```bash
curl -i http://localhost:3000/api/waitlist/offers \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The response is `{ "offers": [...] }`; each offer includes its `id`, `eventId`,
`tierId`, `quantity`, `expiresAt` and `status`. Accept one before its expiry:

```bash
curl -i -X POST \
  http://localhost:3000/api/waitlist/offers/OFFER_ID/accept \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The `201` response is a pending booking. The offer reserves the seats until
acceptance or expiry. An expired offer returns `409 OFFER_EXPIRED`, and the
seats are offered to the next person in FIFO order.

Unpaid bookings expire after 15 minutes. The server runs expiry and offer
maintenance once per minute; the maintenance job can also be called directly
in automated tests.

## Health check

```bash
curl -i http://localhost:3000/health
```
