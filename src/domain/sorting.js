import { DomainError } from "./errors.js";

export function mergeSort(items, compare) {
  if (!Array.isArray(items)) {
    throw new DomainError("items must be an array", "VALIDATION");
  }
  if (typeof compare !== "function") {
    throw new DomainError("compare must be a function", "VALIDATION");
  }

  function sortRange(values) {
    if (values.length < 2) {
      return values;
    }

    const midpoint = Math.floor(values.length / 2);
    const left = sortRange(values.slice(0, midpoint));
    const right = sortRange(values.slice(midpoint));
    const merged = [];
    let leftIndex = 0;
    let rightIndex = 0;

    while (leftIndex < left.length && rightIndex < right.length) {
      if (compare(left[leftIndex], right[rightIndex]) <= 0) {
        merged.push(left[leftIndex]);
        leftIndex += 1;
      } else {
        merged.push(right[rightIndex]);
        rightIndex += 1;
      }
    }

    while (leftIndex < left.length) {
      merged.push(left[leftIndex]);
      leftIndex += 1;
    }

    while (rightIndex < right.length) {
      merged.push(right[rightIndex]);
      rightIndex += 1;
    }

    return merged;
  }

  return sortRange(items.slice());
}
