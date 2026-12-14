import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export const TOKEN_LIFETIME_SECONDS = 60 * 60;

function encode(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decode(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

function signatureFor(encodedHeader, encodedPayload, secret) {
  return createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");
}

export function signToken(payload, secret, options = {}) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("TOKEN_SECRET is required");
  }
  if (
    payload === null ||
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    payload.sub.trim() === ""
  ) {
    throw new TypeError("Token payload must contain a sub");
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const lifetime = options.lifetimeSeconds ?? TOKEN_LIFETIME_SECONDS;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(lifetime) || lifetime <= 0) {
    throw new TypeError("Token time values must be valid");
  }

  const header = { alg: "HS256", typ: "JWT" };
  const tokenPayload = {
    ...payload,
    iat: now,
    exp: now + lifetime,
  };
  const encodedHeader = encode(header);
  const encodedPayload = encode(tokenPayload);
  const signature = signatureFor(encodedHeader, encodedPayload, secret);
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

export function verifyToken(token, secret, options = {}) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("TOKEN_SECRET is required");
  }
  if (typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  try {
    const [encodedHeader, encodedPayload, signature] = parts;
    const header = decode(encodedHeader);
    if (
      header === null ||
      typeof header !== "object" ||
      header.alg !== "HS256"
    ) {
      return null;
    }

    const expectedSignature = signatureFor(encodedHeader, encodedPayload, secret);
    const actual = Buffer.from(signature, "base64url");
    const expected = Buffer.from(expectedSignature, "base64url");
    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    ) {
      return null;
    }

    const payload = decode(encodedPayload);
    const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (
      payload === null ||
      typeof payload !== "object" ||
      typeof payload.sub !== "string" ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= now
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
