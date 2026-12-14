function toValidDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError("Clock time must be a valid date");
  }
  return date;
}

export function createClock(readNow = () => new Date()) {
  if (typeof readNow !== "function") {
    throw new TypeError("readNow must be a function");
  }

  return {
    now() {
      return toValidDate(readNow());
    },
  };
}

export function createManualClock(initialTime) {
  let currentTime = toValidDate(initialTime);

  return {
    now() {
      return new Date(currentTime.getTime());
    },
    set(value) {
      currentTime = toValidDate(value);
    },
    advance(milliseconds) {
      if (!Number.isFinite(milliseconds)) {
        throw new TypeError("milliseconds must be a finite number");
      }
      currentTime = new Date(currentTime.getTime() + milliseconds);
      return new Date(currentTime.getTime());
    },
  };
}

export const systemClock = createClock();
