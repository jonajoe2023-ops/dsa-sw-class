# Build 8 debugging exercise write-up

## Exercise selected

This write-up documents a real Build 8 defect recorded during the project's implementation review: an abandoned payment claim could prevent an unpaid booking from expiring and keep its seats reserved after the 15-minute booking hold.

The Build 8 materials supplied to the group did not include a separate instructor debugging handout. This is therefore a project-based debugging write-up using an issue already recorded in `docs/ai-log.md`; it is not presented as an instructor-provided exercise.

## 1. Problem observed

Build 8 requires unpaid bookings to expire after the approved 15-minute hold and release their seats. The payment flow also uses a `payment_in_progress` claim so that maintenance does not expire a booking while a payment attempt is actively being processed.

The defect was that a payment claim could be left behind if a payment attempt was abandoned or did not finish normally. The expiry query excluded every pending booking with `payment_in_progress = 1`. As a result, an old pending booking could remain protected from expiry even after its 15-minute hold had elapsed. Its seats could remain unavailable instead of returning to inventory.

## 2. Expected behaviour

- A pending booking younger than 15 minutes must not expire.
- A booking with a payment attempt that is still within its hold must not be expired while that attempt is in progress.
- Once the 15-minute hold has elapsed, a stale payment claim must no longer block expiry.
- The expired booking must become `cancelled`, its payment claim must be cleared, and its reserved seats must be released exactly once.
- A completed paid booking must not be expired by this job.

## 3. How the issue is reproduced in the current code

The regression test simulates the important state directly using the repository and controllable clock:

1. Create a pending booking for one seat.
2. Claim that booking for payment, setting `payment_in_progress` to true.
3. Advance the controllable clock beyond the 15-minute hold.
4. Run the maintenance job.
5. Check that the booking is cancelled, the payment claim is false, and the tier's sold-seat count returns to zero.

Run the focused regression test from the project root:

```powershell
node --test --test-name-pattern="expiry reclaims a stale payment claim" test/build8-refund-expiry.test.js
```

The relevant test is named `expiry reclaims a stale payment claim once the booking hold has elapsed` in `test/build8-refund-expiry.test.js`.

## 4. Root cause

The payment guard correctly prevented maintenance from expiring a booking while a payment attempt was active. However, the original guard did not distinguish a current payment attempt from a stale claim left on a booking whose hold had already elapsed.

The expiry operation therefore needed to clear claims that were older than the hold cutoff before selecting eligible pending bookings for expiry.

## 5. Correction in the current implementation

The SQLite repository now performs the expiry work inside a transaction. Before selecting pending bookings for expiry, it runs a conditional update that clears `payment_in_progress` for pending bookings whose `created_at` is at or before the expiry cutoff. The normal expiry selection can then find those bookings, transition them from `pending` to `cancelled`, and release the reserved seats.

The relevant implementation is in:

- `src/repositories/sqlite.js` — `releaseExpiredPaymentClaims` and `expirePendingBookings`.
- `src/jobs/maintenance.js` — calculates the cutoff from the controllable clock and invokes the repository expiry operation.
- `src/services/bookingService.js` — claims a booking before charging and releases its claim if payment does not complete.

## 6. Test evidence

The current regression test asserts all three important results after maintenance runs:

- `expiredCount` is `1`;
- the booking status is `cancelled` and `paymentInProgress` is `false`;
- the ticket tier's `sold` count is `0`.

A separate test, `expiry skips a booking while its payment attempt is in progress`, checks that a booking is not expired before the hold has elapsed while payment is in progress. Together, these tests check both sides of the rule.

Verification performed while preparing this write-up:

```text
node --test test/build8-refund-expiry.test.js
9 tests passed, 0 failed.
```

This verifies the current corrected implementation. The uploaded project contains the corrected code, so the earlier faulty version was not available to rerun as a before-fix reproduction. The original issue and correction are also recorded in `docs/ai-log.md` under Build 8, Prompt 1.

## 7. What was learned

A guard that protects an operation during active work must also have a recovery path for abandoned work. Otherwise, a temporary payment claim can become permanent and prevent the booking-expiry rule from doing its job. A controllable clock and a regression test make it possible to check both the active-payment boundary and the stale-claim recovery boundary without waiting 15 minutes in real time.

## 8. Scope and limitation

This write-up documents one real issue from the Build 8 development record and the regression test present in the uploaded project. It does not claim that an instructor supplied a separate debugging handout, and it does not prove that every Build 8 acceptance requirement is complete. The full project test suite and the remaining Build 8 acceptance checks should still be run before Build 8 is declared complete.
