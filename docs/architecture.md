# Build 3 Architecture and Booking Lifecycle

## Application layers

```mermaid
flowchart TD
  Routes[Routes / HTTP] --> Services[Services]
  Services --> Rules[Domain rules]
  Services --> Repositories[Repositories / data]
```

- **Routes / HTTP** may translate requests and responses and call services; they may not contain business rules or access storage directly.
- **Services** may coordinate use cases by calling domain rules and repositories; they may not depend on HTTP details.
- **Domain rules** may validate and apply business rules; they may not perform I/O, access HTTP, or call services.
- **Repositories / data** may load and save data; they may not make business decisions or call higher layers.

## Data model

```mermaid
erDiagram
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--|{ TICKET_TIERS : offers
  EVENTS ||--o{ BOOKINGS : receives
  TICKET_TIERS ||--o{ BOOKINGS : reserves
  USERS {
    string id
    string name
    string email
    string role
  }
  EVENTS {
    string id
    string title
    string city
    string venue
    datetime date
    string status
  }
  TICKET_TIERS {
    string id
    string event_id
    string name
    integer price_kobo
    integer capacity
    integer sold
  }
  BOOKINGS {
    string id
    string reference
    string user_id
    string event_id
    string ticket_tier_id
    integer ticket_count
    integer total_price_kobo
    string status
  }
```

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

Only the arrows shown are allowed transitions. `cancelled`, `refunded`, and
`checked_in` are final states.
