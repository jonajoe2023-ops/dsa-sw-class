import { parseIsoDate } from "./dates.js";
import { DomainError } from "./errors.js";
import { mergeSort } from "./sorting.js";

function requireSummaries(summaries) {
  if (!Array.isArray(summaries)) {
    throw new DomainError("summaries must be an array", "VALIDATION");
  }

  for (const summary of summaries) {
    if (
      summary === null ||
      typeof summary !== "object" ||
      Array.isArray(summary) ||
      typeof summary.id !== "string" ||
      summary.id.trim().length === 0 ||
      typeof summary.title !== "string"
    ) {
      throw new DomainError("Invalid event summary", "VALIDATION");
    }
  }
}

function requireCriteria(criteria) {
  if (
    criteria === null ||
    typeof criteria !== "object" ||
    Array.isArray(criteria)
  ) {
    throw new DomainError("criteria must be an object", "VALIDATION");
  }
}

function cheapestPrice(summary) {
  if (summary.tiers === undefined) {
    return null;
  }
  if (!Array.isArray(summary.tiers)) {
    throw new DomainError("summary tiers must be an array", "VALIDATION");
  }
  if (summary.tiers.length === 0) {
    return null;
  }

  let cheapest = null;
  for (const tier of summary.tiers) {
    if (
      tier === null ||
      typeof tier !== "object" ||
      !Number.isSafeInteger(tier.priceKobo) ||
      tier.priceKobo <= 0
    ) {
      throw new DomainError("Invalid ticket tier price", "VALIDATION");
    }

    if (cheapest === null || tier.priceKobo < cheapest) {
      cheapest = tier.priceKobo;
    }
  }

  return cheapest;
}

function availableSeats(summary) {
  if (summary.tiers === undefined) {
    return 0;
  }
  if (!Array.isArray(summary.tiers)) {
    throw new DomainError("summary tiers must be an array", "VALIDATION");
  }

  let total = 0;
  for (const tier of summary.tiers) {
    if (
      tier === null ||
      typeof tier !== "object" ||
      !Number.isSafeInteger(tier.capacity) ||
      !Number.isSafeInteger(tier.sold) ||
      tier.capacity < 0 ||
      tier.sold < 0 ||
      tier.sold > tier.capacity
    ) {
      throw new DomainError("Invalid ticket tier availability", "VALIDATION");
    }
    total += tier.capacity - tier.sold;
  }

  return total;
}

function requireDateFilter(value, fieldName, inclusiveEnd = false) {
  if (value === undefined) {
    return undefined;
  }

  const timestamp = parseIsoDate(value, { inclusiveEnd });
  if (timestamp === null) {
    throw new DomainError(`${fieldName} must be a valid ISO date`, "VALIDATION");
  }

  return timestamp;
}

function compareText(left, right) {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function compareTitleAndId(left, right) {
  return (
    compareText(left.title, right.title) ||
    compareText(left.id, right.id)
  );
}

function compareNumber(left, right) {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function summaryTimestamp(summary) {
  const timestamp = parseIsoDate(summary.date);
  if (timestamp === null) {
    throw new DomainError("Event date must be a valid ISO date", "VALIDATION");
  }
  return timestamp;
}

export function filterEvents(summaries, criteria = {}) {
  requireSummaries(summaries);
  requireCriteria(criteria);

  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;
  // Keep the documented option name; project prices are stored as whole kobo values.
  const maxPriceMinorUnits = maxPriceCents;

  if (q !== undefined && typeof q !== "string") {
    throw new DomainError("q must be a string", "VALIDATION");
  }
  if (city !== undefined && typeof city !== "string") {
    throw new DomainError("city must be a string", "VALIDATION");
  }
  if (
    maxPriceMinorUnits !== undefined &&
    !Number.isSafeInteger(maxPriceMinorUnits)
  ) {
    throw new DomainError(
      "maxPriceCents must be a whole number",
      "VALIDATION",
    );
  }
  if (onlyAvailable !== undefined && typeof onlyAvailable !== "boolean") {
    throw new DomainError("onlyAvailable must be a boolean", "VALIDATION");
  }

  const fromTimestamp = requireDateFilter(from, "from");
  const toTimestamp = requireDateFilter(to, "to", true);
  const normalizedQuery = q === undefined ? "" : q.toLowerCase();
  const normalizedCity = city === undefined ? null : city.toLowerCase();

  return summaries.filter((summary) => {
    if (
      normalizedQuery &&
      !summary.title.toLowerCase().includes(normalizedQuery) &&
      !(summary.venue ?? "").toLowerCase().includes(normalizedQuery)
    ) {
      return false;
    }

    if (
      normalizedCity !== null &&
      (typeof summary.city !== "string" ||
        summary.city.toLowerCase() !== normalizedCity)
    ) {
      return false;
    }

    if (fromTimestamp !== undefined || toTimestamp !== undefined) {
      const eventTimestamp = summaryTimestamp(summary);
      if (
        fromTimestamp !== undefined &&
        eventTimestamp < fromTimestamp
      ) {
        return false;
      }
      if (toTimestamp !== undefined && eventTimestamp > toTimestamp) {
        return false;
      }
    }

    if (maxPriceMinorUnits !== undefined) {
      const price = cheapestPrice(summary);
      if (price === null || price > maxPriceMinorUnits) {
        return false;
      }
    }

    if (onlyAvailable && availableSeats(summary) === 0) {
      return false;
    }

    return true;
  });
}

export function sortEvents(summaries, sortBy) {
  requireSummaries(summaries);

  if (!["date", "price", "availability"].includes(sortBy)) {
    throw new DomainError("Unknown event sort option", "VALIDATION");
  }

  const compare = (left, right) => {
    let primaryComparison = 0;

    if (sortBy === "date") {
      primaryComparison = compareNumber(
        summaryTimestamp(left),
        summaryTimestamp(right),
      );
    } else if (sortBy === "price") {
      const leftPrice = cheapestPrice(left);
      const rightPrice = cheapestPrice(right);
      if (leftPrice === null && rightPrice !== null) {
        primaryComparison = 1;
      } else if (leftPrice !== null && rightPrice === null) {
        primaryComparison = -1;
      } else if (leftPrice !== null && rightPrice !== null) {
        primaryComparison = compareNumber(leftPrice, rightPrice);
      }
    } else {
      primaryComparison = compareNumber(
        availableSeats(right),
        availableSeats(left),
      );
    }

    return primaryComparison || compareTitleAndId(left, right);
  };

  return mergeSort(summaries, compare);
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
