# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

- **Specifically used chatgpt for this section **

### Prompt 0: Understanding the project requirements and setup

- **What I asked:** Help me understand the Event Ticketing and Booking Platform capstone requirements, development milestones, user stories and project setup.
- **What came back:** An explanation of the project requirements, the three user roles, the nine development Builds and how to organize my own project folder.
- **What was wrong (or "nothing"):** Some earlier instructions were given without adequately explaining their purpose(in the sense that chat was giving me the code i am to input in my terminal without explaining it significance or what is does ). I requested that every command and code instruction be explained before I use it.

- **USE OF AI IN VSCODE **

### Prompt 1: Understanding Build 1 requirements

- **What I asked:** I asked Copilot to read the milestones, user stories and Build 1 instructions and explain the requirements without generating or modifying code.
- **What came back:** Copilot explained the domain core, required files, booking rules, technologies, Big O concepts and completion criteria.
- **What was wrong (or "nothing"):** Copilot provided a useful overview, but README.md hasn't yet been included in its reading task. This will be added before implementation.

### Prompt 2: Understanding the README

- **What I asked:** I asked Copilot to read README.md and explain its purpose, development instructions, relationship with Build 1 and overlooked requirements.
- **What came back:** Copilot explained the overall project workflow, Git branches, AI documentation requirements, technology requirements, security rules, money handling and project structure.
- **What was wrong:** The README had not been included in the first review of the project instructions.
- **What I changed:** I copied README.md from the original repository into the root of my new project and asked Copilot to review it.

### Prompt 3: Understanding Build 1 implementation requirements

- **What I asked:** I asked Copilot to explain the Domain Core, all Build 1 features, the purpose of each expected file, how the files work together and what I must demonstrate to my lecturer.
- **What came back:** Copilot explained the ticket booking rules, event capacity, cancellations, booking lookup using Map, FIFO waitlists, linked lists, domain errors, ID generation, terminal demonstrations and benchmarking.
- **What was wrong:** The explanation used cents and kobo as examples. Since this project uses Nigerian currency, I must consistently use kobo. I also need to ensure that the required rules have tests, not just a working demonstration.
- **What I changed:** I reviewed the explanation, identified the currency requirement and clarified that testing is part of Build 1 completion.

### Prompt 4: Creating the domain error class

- **What I asked:** I asked Copilot to create `src/domain/errors.js` containing a custom DomainError class.
- **What came back:** Copilot created a class that extends JavaScript's built-in Error class and accepts an error message and error code.
- **What was wrong (or "nothing"):** Nothing was identified during code review.
- **What I changed:** I reviewed the code and confirmed that it provides a reusable way to handle errors in the ticketing system.

### Prompt 5: Creating ID and booking reference generators

- **What I asked:** I asked Copilot to create `src/domain/ids.js` to generate unique IDs and booking references using Node.js built-in crypto.
- **What came back:** Copilot created `newId()` and `newReference()` using `randomUUID()` and `randomBytes()`.
- **What was wrong (or "nothing"):** No issues were identified during code review. Runtime testing is still pending.
- **What I changed:** I reviewed the implementation and confirmed that it avoids using Math.random().

### Prompt 6: Creating the FIFO waitlist queue

- **What I asked:** I asked Copilot to create `src/domain/waitlistQueue.js` using a linked-list structure.
- **What came back:** Copilot created a WaitlistQueue class with enqueue, dequeue, peek and size operations.
- **What was wrong (or "nothing"):** Nothing was identified during code review. Runtime testing is still pending.
What I changed: I reviewed the implementation and confirmed that it follows FIFO order and does not use Array.shift().

### Prompt 7: Creating and correcting the inventory system

What I asked: I asked Copilot to create src/domain/inventory.js to manage events, ticket tiers, bookings, cancellations and waitlists.

What came back: Copilot created functions for creating the store, creating events, adding ticket tiers, booking tickets, finding bookings, cancelling bookings and joining waitlists.

What was wrong: The first implementation used Number.isInteger() instead of Number.isSafeInteger() for integer validation. It also contained an unused waitlist.peek() call inside cancelBooking(). The first correction response did not actually make these changes.

What I changed: I requested the corrections again, checked the returned code and confirmed that both integer validation functions now use Number.isSafeInteger() and the unused waitlist.peek() call was removed from cancelBooking().

### Prompt 8: Creating package.json

What I asked: I asked Copilot to create a package.json file in the project root with the required project information and npm scripts.

What came back: Copilot created package.json with the project name, version, ES module configuration and demo, benchmark and test scripts.

What was wrong (or "nothing"): Nothing was identified during review. The scripts have not yet been tested.

What I changed: I reviewed the file and confirmed that no external dependencies were added and no other files were changed.
### Prompt 9: Creating and running the ticket booking demonstration

- **What I asked:** I asked Copilot to create `scripts/demo.js` to demonstrate event creation, ticket sales, overselling prevention, waitlist management and booking cancellation.
- **What came back:** Copilot created a demonstration script using the existing domain functions.
- **What was wrong (or "nothing"):** No issues were identified during the initial code review or demonstration run.
- **What I changed:** I reviewed the script, checked my Node.js version (v24.22.1) and ran `npm run demo`. The demonstration completed successfully and displayed the expected results.

### Prompt 10: Creating and running the lookup benchmark

- **What I asked:** I asked Copilot to create a benchmark comparing `Map.get()` and `Array.find()` using 100,000 sample bookings.
- **What came back:** Copilot created `scripts/benchmark-lookup.js`, which measures both lookup methods using Node.js performance tools.
- **What was wrong (or "nothing"):** The lookup count remained at 10,000 instead of the planned 500. However, the benchmark completed successfully.
- **What I changed:** I reviewed the benchmark and ran `npm run benchmark`. The results showed that `Map.get()` took 0.285 ms, while `Array.find()` took 9,327.421 ms. Both methods found the same booking reference.
### Prompt 11: Creating and running automated tests

- **What I asked:** I asked Copilot to create automated tests for the booking, cancellation, inventory and waitlist rules using Node.js's built-in test tools.
- **What came back:** Copilot created `test/inventory.test.js` containing 14 automated tests.
- **What was wrong (or "nothing"):** The initial failed-booking test caught any error instead of checking specifically for a `SOLD_OUT` error. I requested a correction.
- **What I changed:** I reviewed the tests, corrected the failed-booking test to check the expected error, and ran `npm test`. All 14 tests passed with zero failures.
### Prompt 12: Improving the demo and expanding automated tests

- **What I asked:** I asked Copilot to update the demo to demonstrate booking-reference lookup and add four edge-case tests.
- **What came back:** Copilot updated `scripts/demo.js` and added four tests to `test/inventory.test.js`.
- **What was wrong (or "nothing"):** The original demo did not explicitly demonstrate finding a booking by reference. Some booking quantity and waitlist edge cases were also missing from the tests.
- **What I changed:** I reviewed the changes, ran `npm run demo`, and ran `npm test`. The demo completed successfully and all 18 automated tests passed.
### Prompt 13: Correcting benchmark documentation

- **What I asked:** I asked Copilot to compare the benchmark instructions in `README.md` with the actual benchmark script.
- **What came back:** Copilot updated the README to reflect the script's 100,000 bookings and 10,000 repeated lookups.
- **What was wrong (or "nothing"):** The README previously described 500 lookups and referred to an outdated variable name.
- **What I changed:** I reviewed the update and confirmed that only `README.md` was modified.

### Prompt 14: Correcting README repository instructions

- **What I asked:** I asked Copilot to update the README cloning instructions to point to my personal GitHub repository instead of the lecturer's original repository.
- **What came back:** The README clone command and folder name were updated to use `https://github.com/jonajoe2023-ops/dsa-sw-class.git` and `dsa-sw-class`.
- **What was wrong:** The original cloning instructions pointed to the lecturer's repository.
- **What I changed:** I reviewed the README diff and confirmed that only the two repository instructions were changed. I committed and pushed the correction.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)

- **What I asked:** Implement Build 2 from `docs/build-2.md`, including stable merge sort, event publishing and summaries, pure event search/filter/sort functions, and tests for the documented acceptance criteria.
- **What came back:** Added `sorting.js`, `dates.js` and `eventSearch.js`; extended `inventory.js` with draft/published state, publishing/unpublishing and event summaries; added Build 2 tests; and recorded the provided S04 acceptance criteria in `docs/build-2.md`.
- **What was wrong (or "nothing"):** The S04 acceptance-criteria section was blank in the supplied Build 2 document, so I asked for the three class-written criteria before implementing. The prompt names the price filter `maxPriceCents`, while the existing platform stores prices as `priceKobo`; the filter treats both as integer minor-unit values and compares the supplied limit directly with `priceKobo`.
- **What I changed:** Implemented the documented Build 2 behavior and added tests for S02, S03, S04, S05 and S06, including stable sorting, empty inputs and input immutability. `npm test` passed all 42 tests. `npm run demo` and `npm run benchmark` also completed successfully; the benchmark verified identical results and measured `Map.get()` at 0.657 ms and `Array.find()` at 10,440.584 ms.

### Prompt 2:

- **What I asked:** Review Build 2's maximum-price filter against its documented `maxPriceCents` option and Build 1's `priceKobo` convention, add an exact-boundary test, check for environment secrets, and run the requested verification commands.
- **What came back:** The documented `maxPriceCents` option remains unchanged and is compared directly to stored `priceKobo` integer values without conversion. Added coverage confirming a cheapest tier exactly equal to the maximum is included. Scanned `docs/hoppscotch/local.environment.json` without printing values; no populated secret-marked or credential-named fields were found.
- **What was wrong (or "nothing"):** The spec's `maxPriceCents` name conflicts with the platform's `priceKobo` convention. No currency conversion or requirement change was specified, so the semantic unit mismatch cannot be resolved beyond retaining the documented option name and direct minor-unit comparison.
- **What I changed:** Made the implementation's numeric comparison explicit, added the exact-boundary test, and ran `npm test` (43 passed, 0 failed), `npm run demo` (passed), `npm run benchmark` (passed; Map 0.291 ms, Array 11,474.556 ms), and `git diff --check` (passed).

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)

- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

### Prompt 2: Implementing Build 3 on the build-3 branch

- **What I asked:** Implement every Build 3 deliverable from its specification while preserving Builds 1 and 2, adding and running the required tests, and not starting Build 4.
- **What came back:** Added the booking state machine, parameterized router, Node HTTP server, validated port configuration, startup script, architecture diagrams, a public landing page and Build 3 tests.
- **What was wrong (or "nothing"):** The starting branch contained the Build 1 and Build 2 implementation but none of the Build 3 server or state-machine files. Review tightened path containment for Windows separators, rejected an empty `PORT` value rather than treating it as port zero, and replaced an unguarded static-file stream with a file read whose failures use the server's normal error handling.
- **What I changed:** Added those safeguards and ran `npm test`; all 52 tests passed, including the state transitions, router matching, real `/health` request, static-file traversal rejection, malformed JSON response shape, and error responses without stack traces.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)

- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). _(My own review: add what you find when you read the code.)_
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

### Prompt 2: Implementing and verifying Build 4 from the current branch

- **What I asked:** Implement every Build 4 criterion, the documented API routes and examples, preserve Builds 1–3, use the Hoppscotch collection, generate OpenAPI JSON, add API tests, and stop before Build 5.
- **What came back:** Added async in-memory repositories and event/booking services, the mock payment gateway, API routes for events and bookings, an interactive `/docs` page, the OpenAPI endpoint/export command, updated Build 4 curl instructions, and real-server API tests.
- **What was wrong (or "nothing"):** The checked-out Build 3 tree did not yet contain the repository, services, payment gateway, or API routes required by Build 4. The supplied API examples also contained later-build SQLite instructions, so I replaced those with the required Build 4 in-memory behavior. An initial test helper tried to parse the HTML docs page as JSON, and a test retained an old seat-count expectation after being aligned with the documented 100-seat example; both were corrected.
- **What I changed:** Reused the existing domain inventory, search, validation and state-machine rules; mapped domain errors to the documented HTTP codes; ensured only booking owners can view/pay/cancel and the mock gateway receives a payment token rather than card details. API tests cover the supplied routes and scenarios. Final verification: `npm test` passed all 56 tests; `npm run demo` and `npm run benchmark` passed (Map 0.953 ms, Array 21,960.820 ms); `npm run export:openapi` generated valid `docs/openapi.json`; `node --check public/docs.js` and `git diff --check` passed. The live server workflow passed via `curl.exe` for health, event/tier creation, publish/search/view, booking/view, declined and successful payment, cancellation, unpublish and republish. The `/docs` UI also successfully submitted a real event-creation request.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)

- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it

- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

### Prompt 3: Completing Build 5 from the in-progress workspace

- **What I asked:** Continue the existing Build 5 changes without duplicating them; finish SQLite persistence, the atomic last-seat fix, tests and demos, run the full checks, and stop before Build 6.
- **What came back:** Completed the idempotent `node:sqlite` schema bootstrap and SQLite repository, wired `npm start` to a persistent database, added atomic reserve/release updates, seed and before/after oversell scripts, and tests for constraints, persistence across HTTP server restarts, and 50 concurrent bookings.
- **What was wrong (or "nothing"):** The workspace contained partial Build 5 code and the AI log already described the expected result, but there were no SQLite persistence or oversell test files yet. A `CHECK` on `sold` alone cannot stop multiple booking rows from being recorded against the same stale seat count, so the correctness test checks both booking rows and sold capacity.
- **What I changed:** Used one conditional `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity` and checked its changed-row count; failed reservations return `SOLD_OUT`. The repeat-safe seed populated two published events once. The oversell demo showed 50 unsafe bookings recorded against one seat, then 1 successful booking and 49 `SOLD_OUT` results with the fix. Final checks: `npm test` passed all 61 tests; `npm run demo`, `npm run benchmark` (Map 0.292 ms; Array.find 9,852.335 ms), and `npm run oversell` passed; seed idempotency, SQLite/HTTP restart persistence, and `git diff --check` passed.

## Build 6

### Prompt 1: Implementing the frontend on mock data

- **What I asked:** Implement the Build 6 website in plain HTML, CSS and browser ES modules, covering the documented S05, S06 and S07 screen criteria; keep data access in `api.js`; use the documented mock payment tokens; test the frontend; update this log; preserve Builds 1–5; and do not start Build 7.
- **What came back:** Replaced the placeholder home page, added event details and checkout pages, accessible search and ticket controls, a DOM helper that appends text nodes, mock event data and a promise-based API, responsive styling, and focused Build 6 tests. The mock API implements stable merge sorting, inclusive date filters, capacity-safe booking, mock payment, cancellation rejection and expiring holds.
- **What was wrong (or "nothing"):** The first full test run found the existing Build 3 static-page test still expected the old placeholder title; the title was retained in the new page. A JavaScript syntax check caught an `await` in a non-async checkout function. Browser review then caught a missing `expireBooking` export and stale seat availability after an expired hold; both were corrected and rechecked. The specification does not state a hold duration, so the mock checkout uses a 10-minute hold; on expiry, it marks the mock booking cancelled, releases the seats and prevents payment. API field names say cents although the platform uses kobo, so the UI accepts naira and converts to whole kobo for filtering, and formats the minor-unit values in one function.
- **What I changed:** Tested the actual browser flows: case-insensitive search/city filters, date and maximum-price boundary filtering, sold-out tier disabled, booking two tickets, a visible countdown, a declined `tok_declined` payment followed by successful `tok_success` payment, and a booking reference. Advanced the browser clock to the hold deadline and confirmed the error appears, payment is disabled, and the released seat is visible again. Final verification: `npm test` passed all 71 tests; `npm run demo` and `npm run benchmark` passed (Map 0.701 ms; Array.find 26,889.174 ms); frontend `node --check` and `git diff --check` passed.

### Prompt 2: Rechecking Build 6 requirements and acceptance criteria

- **What I asked:** Re-read the Build 6 source documents and verify the frontend implementation against the requirements, preserving Builds 1–5, keeping mock-only browser data, adding no Build 7 work, and reporting exact files and results without committing or pushing.
- **What came back:** The existing Build 6 implementation was present on `build-6` and matched the requested files and behaviors. No additional application-code changes were needed. The screens continue to use the in-memory mock API; they do not call the real backend.
- **What was wrong (or "nothing"):** No new implementation defect was found during this recheck. The project still has the documented Build 6-only assumption of a 10-minute mock hold; expiry releases mock seats and prevents mock payment, not a real database or backend expiry.
- **What I changed:** Re-ran `npm test` (71 passed, 0 failed), `npm run demo` (passed), `npm run benchmark` (passed; Map 0.996 ms, Array.find 21,207.173 ms), all five frontend `node --check` commands, and `git diff --check` (passed). In the browser, confirmed case-insensitive search and city filtering, an unavailable tier's disabled button, the checkout countdown, a retryable declined mock payment, and successful payment with a booking reference. Stopped the temporary server and removed its isolated test database.

## Build 7

### Prompt 1: Authentication foundation - Stage 1

- **What I asked:** Implement only the Build 7 authentication foundation: scrypt password hashing and random salts, signed and expiring HS256 tokens, signup/login/`/api/auth/me`, SQLite-safe user migrations, and focused tests. Do not implement organizer dashboards, My Tickets, event/booking ownership or later builds.
- **What came back:** Added `src/lib/password.js` and `src/lib/token.js`, `src/services/authService.js`, auth routes, memory and SQLite user methods, auth API wiring, and `test/auth.test.js`. The SQLite users table was extended safely for existing databases with `password_salt` and `password_hash` columns, while existing user rows and event/booking data remain untouched.
- **What was wrong (or "nothing"):** The first focused run found one status-mapping defect: `INVALID_CREDENTIALS` returned HTTP 400 instead of 401. It was added to the existing error-status map. One token test also incorrectly treated the exact expiry second as valid; the test was corrected so expiry is rejected when `exp <= now`. The user table migration also needed to preserve existing rows and handle an email duplicate safely, so it uses idempotent columns and a guarded unique-email index.
- **What I changed:** Passwords use Node `crypto.scrypt`, a random 16-byte salt and 64-byte derived key; only Base64 salts and hashes are stored. Tokens use HS256, contain `sub`, `email`, `role`, `iat` and `exp`, and last one hour. `TOKEN_SECRET` is read from configuration and `npm start` refuses to run without it; no production secret is hard-coded. Public signup normalizes email addresses, defaults to attendee, allows attendee or organizer, and rejects staff. Signup/login/me use the existing JSON error envelope. Auth was added to the OpenAPI document and exported to `docs/openapi.json`.
- **What I changed or decisions:** The assignment did not specify scrypt cost parameters, but the implementation uses Node's built-in scrypt defaults. It did not specify token payload response details, so signup/login return `{ user: { id, email, role }, token }` and `/me` returns `{ user: { id, email, role } }`. Password hashes and salts are never included in API responses. Public staff signup is excluded as requested. This Stage 1 leaves existing `x-user-id` behavior unchanged for event and booking routes because ownership changes are intentionally outside this stage.
- **What I verified:** Focused authentication tests passed 6/6. The complete suite passed 77/77. `npm run export:openapi`, `npm run demo`, and `npm run benchmark` passed. The benchmark measured Map 0.691 ms and Array.find 26,778.077 ms. Frontend JavaScript syntax checks and `git diff --check` passed. No commit or push was made.

### Prompt 2: Replace `x-user-id` with verified Bearer authentication

- **What I asked:** Complete the remaining Stage 1 security work by protecting event and booking endpoints with verified Bearer tokens, removing the router's random `TOKEN_SECRET` fallback, updating services and OpenAPI, adding missing/invalid-token and impersonation tests, and proving unauthenticated event and booking requests fail over live HTTP. Do not start Stage 2.
- **What came back:** Protected event creation, tier changes, publish/unpublish, booking creation, booking lookup, payment, and cancellation now derive the user ID from `authService.me()` after Bearer-token signature, expiry, and account checks succeed. Public event search and detail routes remain public. `createApiRouter()` now requires a supplied secret; `createApp()` passes its configured/environment secret when constructing a router. Event and booking service errors no longer refer to `x-user-id`. OpenAPI uses an HTTP Bearer/JWT security scheme, and `docs/openapi.json` was regenerated.
- **What was wrong (or "nothing"):** The audit confirmed protected routes accepted caller-controlled `x-user-id`, and the router could silently generate an unpredictable replacement secret. The previous Build 7 entry describing the old header behavior records the state before this follow-up; this change removes that behavior from the HTTP routes.
- **What I changed:** Updated `src/http/routes.js`, `src/http/app.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/http/openapi.js`, `docs/openapi.json`, and the focused API, SQLite, auth, Build 3 and Build 6 tests. Existing HTTP tests now use actual signup-issued Bearer tokens for protected actions. Added coverage for missing and invalid tokens, `x-user-id` spoofing, Bearer identity taking precedence over that header, and failure to construct the API router without a secret.
- **What I verified:** The focused auth and regression run passed 34/34 tests. The full `npm test` run passed 78/78 tests. An independent live HTTP check sent event-creation and booking requests with only `x-user-id`; both returned HTTP 401 `UNAUTHENTICATED`. No commit or push was made, and no Build 8/9 work was started.

### Prompt 3: Close the role-authorization and OpenAPI audit findings

- **What I asked:** Fix only the audit findings by requiring organizer roles for event creation, tier management, publish and unpublish; preserve event ownership checks and public browsing; correct signup/login OpenAPI error descriptions; regenerate the OpenAPI JSON; and rerun the complete verification commands without starting Stage 2.
- **What came back:** Event-management handlers now authenticate the Bearer token, check the database-backed user's role, and return `403 FORBIDDEN` for non-organizers before calling the event service. Existing ownership checks remain in the service. OpenAPI now documents signup `409` as `EMAIL_TAKEN`, login `401` as `INVALID_CREDENTIALS`, and includes `EMAIL_TAKEN` in the shared 409 description. The generated JSON was refreshed.
- **What was wrong (or "nothing"):** The first focused test run exposed that the booking handlers still referenced the prior helper name after the route helper was refactored, returning HTTP 500. The helper was restored for booking routes, and the focused API tests then passed.
- **What I changed:** Modified `src/http/routes.js`, `src/http/openapi.js`, `docs/openapi.json`, `test/api.test.js`, and this log. Added real HTTP assertions that a valid attendee token is denied event creation, tier changes, publishing and unpublishing, while organizer workflows and existing owner checks still succeed. Added checks for the exact auth error descriptions in the served OpenAPI document.
- **What I verified:** `npm run export:openapi` passed. The full `npm test` suite passed 78/78; the focused API suite passed 5/5. `npm run demo` passed. `npm run benchmark` passed (Map 1.055 ms; Array.find 18,416.238 ms). Syntax checks passed for all 42 JavaScript files, and `git diff --check` passed. No commit or push was made; no frontend or Stage 2 work was started.

### Prompt 4: Build 7 Stage 2, Part 1 - authenticated list endpoints

- **What I asked:** Implement only authenticated attendee booking lists and organizer-owned event lists, including drafts and unpublished events. Use verified Bearer identities and role authorization, inspect and reuse existing repository/service functions, update OpenAPI source and generated JSON, add HTTP tests for success, empty results, missing authentication, wrong roles and cross-user isolation, preserve earlier builds, update this log, and do not implement frontend features or commit/push.
- **What came back:** Added `GET /api/bookings` for the caller's bookings and `GET /api/organizer/events` for the caller's events. Both endpoints derive identity from the verified token, enforce the attendee or organizer role, and return list objects (`{ bookings: [...] }` and `{ events: [...] }`). Service methods filter the existing repository `listBookings()` and `listEvents()` results; no repository or database changes were needed.
- **What was wrong (or "nothing"):** The repository already exposed the required list methods, but the services and HTTP API did not expose user-scoped lists. The assignment did not prescribe exact paths or wrapper property names; I chose `/api/bookings`, `/api/organizer/events`, and named array wrappers consistent with the existing public event-search response.
- **What I changed:** Updated `src/services/bookingService.js`, `src/services/eventService.js`, `src/http/routes.js`, `src/http/openapi.js`, generated `docs/openapi.json`, `test/api.test.js`, and this log. Added tests proving empty lists, role rejection, `x-user-id` alone being unauthenticated, token identity taking precedence over a spoofed `x-user-id`, and exclusion of another user's bookings/events. Event-list coverage includes a draft, a published event and a previously published then unpublished event.
- **What I verified:** `npm run export:openapi` completed successfully. The complete `npm test` suite passed 80/80 tests, including earlier-build regressions. `git diff --check` exited successfully; Git emitted only its line-ending notice for generated `docs/openapi.json`. No frontend work, commit or push was performed.

### Prompt 5: Completing Build 7 frontend and real API integration

- **What I asked:** Inspect the clean `build-7` branch and implement the remaining Build 7 frontend only: signup/login, Bearer-authenticated real API access, My Tickets, organizer event management, role-aware UI, clear auth/API errors, tests, and README/AI-log updates. Preserve the committed authentication and authorization work, do not commit/push/merge, and do not start Build 8.
- **What came back:** Added login/signup UI, tab-scoped session handling, a centralized real `fetch` API client, role-aware navigation, a private attendee tickets page, and an organizer dashboard for creating events, adding tiers, editing event details, and publishing/unpublishing. Replaced the production mock API while moving its Build 6 behavior to a separate mock module so its regression tests remain intact.
- **What was wrong (or "nothing"):** The backend had no event-edit route, although the frontend requirement included editing. Added an owner-checked `PUT /api/events/:id` with validation, OpenAPI documentation and SQLite persistence coverage. The Build 6 mock checkout's expiry countdown cannot be represented by the real booking API, which has no hold expiry until Build 8; the real checkout now clearly shows a pending booking without claiming automatic expiry. The first browser role-check exposed a CSS `display:grid` rule overriding the browser's hidden behavior for the organizer form; added an explicit `[hidden]` style and verified attendee access is blocked.
- **What I changed:** Updated `public/index.html`, `public/event.html`, `public/css/styles.css`, and `public/js/api.js`; added `public/js/mockApi.js`, `public/js/session.js`, `public/js/navigation.js`, `public/login.html`, `public/js/pages/login.js`, `public/tickets.html`, `public/js/pages/tickets.js`, `public/organizer.html`, and `public/js/pages/organizer.js`; updated `public/js/pages/event.js`. Added domain/service/route support in `src/domain/inventory.js`, `src/services/eventService.js`, and `src/http/routes.js`; updated `src/http/openapi.js` and generated `docs/openapi.json`. Updated `test/api.test.js`, `test/sqlite.test.js`, `test/build-6.test.js`, added `test/build-7-frontend.test.js`, and updated `README.md`, `docs/api-examples.md`, and this log.
- **What I decided:** Keep tokens in `sessionStorage` (tab-scoped); logout clears only browser state and does not revoke the signed token, whose server lifetime remains one hour. Public signup remains attendee/organizer only. Event detail edits are allowed for owned events in either status and retain their status and tiers; published edits are immediately visible. Existing tiers can be added but not edited because no tier-edit API or acceptance criteria were supplied. No server-side booking expiry/countdown was added.
- **What I verified:** Final `npm test` passed 87/87 tests. The earlier targeted API, SQLite and Build 6/7 frontend regression run passed 27/27 tests. `npm run export:openapi`, `npm run demo`, `npm run benchmark` (Map 0.890 ms; Array.find 24,982.210 ms), JavaScript syntax checks, and `git diff --check` passed. In a real browser against an isolated in-memory test server: organizer signup, event create/edit, tier add, publish; attendee signup, booking, declined-payment retry and successful payment; My Tickets showed the paid booking; attendee access to the organizer dashboard was blocked; public browsing still showed the published event. No Build 8 work, commit, push or merge was performed.

## Build 8

### Prompt 1: Refunds, expiry and waitlist implementation

- **What I asked:** Implement Build 8 in tested stages, starting with paid-booking cancellation/refunds and unpaid-booking expiry, then persistent FIFO waitlists and timed offers, authenticated routes/OpenAPI, and frontend preview/cancellation/waitlist/offer controls. Preserve Builds 1–7, use transactions or atomic updates, keep mock and SQLite repositories consistent, make time controllable, follow the approved 15-minute hold, 10-minute offer, one-minute maintenance and 100%/50%/0% refund policy, and do not commit, push, merge or start Build 9.
- **What came back:** Added the refund policy and controllable clock, safe booking-state migrations, atomic cancellation/refund claims, pending-booking expiry, persistent and memory waitlists, seat-reserving offers with FIFO pass-on and acceptance, authenticated HTTP routes and OpenAPI, maintenance scheduling, and the event/My Tickets interface. Updated the README, API examples and this Build 8 document with the approved policies and current behavior.
- **What was wrong (or "nothing"):** Early test runs exposed a test using the wrong event-time property, a SQLite waitlist query joining through a column that was not on the waitlist table, and a refund-preview OpenAPI path nested under the wrong object. These were corrected and the tests/schema export were rerun. Review of the new payment-in-progress guard also showed that an abandoned claim could otherwise block expiry forever; maintenance now reclaims a stale claim when the 15-minute hold has elapsed, with a regression test. The requested instructor debugging exercise handout is not in this repository, so its write-up remains unavailable and is not fabricated.
- **What I changed:** Added `src/lib/clock.js`, `src/domain/refundPolicy.js`, `src/jobs/maintenance.js`, `src/services/seatService.js`, `src/services/waitlistService.js`, and `test/build8-refund-expiry.test.js`, `test/build8-waitlist.test.js`, `test/build8-api.test.js`. Updated booking/repository/database/payment/server/API/OpenAPI code, regenerated `docs/openapi.json`, updated the frontend and its tests, and revised `README.md`, `docs/api-examples.md`, `docs/build-8.md` and this log. Mock payments remain simulated; no real payment processing was added.
- **What I verified:** Final `npm test` passed 106/106 tests, including earlier-build regressions, refund boundaries, seat release/idempotency, expiry, stale payment-claim recovery, waitlist FIFO/offer expiry, SQLite persistence and HTTP authorization. `npm run export:openapi`, `npm run demo`, `npm run benchmark` (Map 1.103 ms; Array.find 22,269.067 ms), syntax checks for 57 JavaScript files, and `git diff --check` passed. Earlier isolated browser testing verified event waitlist entry, My Tickets cancellation/refund preview and offer countdown/acceptance; exploratory automation timeouts were caused by navigation/text expectations and detached elements during rerender, while the visible post-action UI state confirmed those actions succeeded. No commit, push or merge was made. Build 8's implementation is not declared fully complete because the instructor-provided debugging exercise and its write-up are still outstanding.

## Homepage visual refresh

- **What I asked:** Improve the existing homepage using the reference event site for inspiration while keeping the white-and-blue theme, API integrations, event browsing features, accessibility and responsive behavior. Do not alter authentication, payments, bookings, refunds, waitlists, backend routes or start Build 9.
- **What came back:** Added a Lagos/live-events hero, clearer event discovery and filter sections, photo-led event cards, consistent blue controls, responsive layouts, descriptive image alternatives, and graceful fallbacks for unavailable photographs. The existing event API and search/filter controls remain in use.
- **What was wrong (or "nothing"):** The first forced-image-failure browser check showed event-card fallbacks working but revealed that the hero image could fail before its error listener was attached. The hero URL is now deferred in `data-src` until after the listener is registered; repeating the browser check showed the hero fallback.
- **What I changed:** Updated `public/index.html`, `public/js/pages/home.js`, `public/css/styles.css`, `test/build-6.test.js`, and this entry. Card photographs are chosen from the event title and venue; failed images reveal accessible fallback labels. The event cards still show title, date, venue, price, seat availability and a View event link.
- **What I verified:** Targeted Build 6/7 frontend tests passed 18/18; the complete `npm test` suite passed 106/106. `node --check` passed for the changed frontend module and its test. In the isolated browser, the homepage displayed three API-backed events; normal photographs loaded, and when image requests were deliberately failed the hero and all three cards showed their fallback. Searching for “Jazz” returned one event, clearing filters restored all three, and at a 390px mobile viewport the document had no horizontal overflow (375px client and scroll widths). No commit, push, merge or Build 9 work was done.

## Dark theme and persistent theme toggle

- **What I asked:** Make the existing site dark by default with charcoal and navy surfaces, readable text and blue accents; provide a visible dark/light toggle across pages; save the selection in `localStorage`; preserve all existing features and integrations; and do not commit, push or merge.
- **What came back:** Added shared dark/light color tokens for the main frontend stylesheet, applied them to page backgrounds, navigation, panels, cards, forms, inputs, buttons and status badges, and added a persistent theme control to the shared navigation. The API documentation page also has the same theme control and theme styling.
- **What was wrong (or "nothing"):** The existing stylesheet was light-only and navigation is rendered dynamically, so a toggle placed only in static homepage markup would not appear on the other pages. The theme is now applied by a small synchronous head script before the stylesheet loads; the shared navigation creates the control on each application page, and the API docs page has its own control.
- **What I changed:** Updated `public/css/styles.css`, `public/js/navigation.js`, `public/index.html`, `public/event.html`, `public/login.html`, `public/tickets.html`, `public/organizer.html`, `public/docs.html`, and `test/build-7-frontend.test.js`; added `public/js/theme.js`; updated this log. No business logic, API, authentication, booking, payment, refund or waitlist code was changed.
- **What I verified:** Targeted frontend tests passed 19/19 and the full `npm test` suite passed 107/107. `node --check` passed for `theme.js`, `navigation.js` and the updated frontend test; `git diff --check` passed (Git emitted only its existing line-ending notice for `docs/openapi.json`). In an isolated browser, the first visit used dark styling; switching to light saved the choice and it remained active on the event, login/signup, tickets, organizer and API docs pages. Switching back to dark persisted across navigation. At a 390px mobile viewport the homepage had no horizontal overflow. The isolated server and temporary database were stopped and removed. No commit, push or merge was made.

### Build 8 follow-up: debugging exercise and verification

- **What I changed:** Added docs/debugging-exercise.md as a project-based debugging write-up because no separate instructor-provided handout was supplied.
- **What was wrong:** The earlier Build 8 entry said the debugging write-up was outstanding. This follow-up supersedes that statement. The write-up documents how a stale payment claim could prevent an expired unpaid booking from releasing its seats, and explains the correction.
- **What I verified:** node --test test/build8-refund-expiry.test.js passed 9/9 tests. The latest full npm test run passed 109/109 tests. That full-suite result predates the final documentation-only wording corrections.
