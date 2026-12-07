const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export function parseIsoDate(value, { inclusiveEnd = false } = {}) {
  if (typeof value !== "string") {
    return null;
  }

  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateOnly = match[4] === undefined;

  if (year < 1 || month < 1 || month > 12) {
    return null;
  }

  const leapYear =
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (day < 1 || day > daysInMonth[month - 1]) {
    return null;
  }

  if (dateOnly) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(
      inclusiveEnd ? 23 : 0,
      inclusiveEnd ? 59 : 0,
      inclusiveEnd ? 59 : 0,
      inclusiveEnd ? 999 : 0,
    );
    return date.getTime();
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const timezone = match[8];

  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  if (timezone && timezone !== "Z") {
    const offsetHour = Number(timezone.slice(1, 3));
    const offsetMinute = Number(timezone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      return null;
    }
  }

  const normalizedValue = timezone ? value : `${value}Z`;
  const timestamp = Date.parse(normalizedValue);
  return Number.isFinite(timestamp) ? timestamp : null;
}
