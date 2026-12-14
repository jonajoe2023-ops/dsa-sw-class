import { DomainError } from "./errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function validDate(value, label) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new DomainError(`${label} must be a valid date`, "VALIDATION");
  }
  return date;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError(
      "amountCents must be a non-negative whole number",
      "VALIDATION",
    );
  }

  const eventStart = validDate(startsAt, "startsAt");
  const currentTime = validDate(now, "now");
  const millisecondsUntilStart = eventStart.getTime() - currentTime.getTime();

  if (millisecondsUntilStart <= 0) {
    throw new DomainError("The event has already started", "EVENT_STARTED");
  }
  if (millisecondsUntilStart >= 7 * DAY_MS) {
    return amountCents;
  }
  if (millisecondsUntilStart >= 2 * DAY_MS) {
    return Math.floor(amountCents * 0.5);
  }
  return 0;
}
