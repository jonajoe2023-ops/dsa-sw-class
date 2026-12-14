import {
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function toBuffer(value) {
  if (typeof value !== "string") {
    throw new TypeError("Stored password salt and hash must be strings");
  }
  return Buffer.from(value, "base64");
}

export async function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new TypeError("Password must be a string with at least 8 characters");
  }
  const salt = randomBytes(SALT_LENGTH);
  const derivedKey = await scryptAsync(password, salt, KEY_LENGTH);
  return {
    salt: salt.toString("base64"),
    hash: derivedKey.toString("base64"),
  };
}

export async function verifyPassword(password, saltBase64, hashBase64) {
  if (
    typeof password !== "string" ||
    typeof saltBase64 !== "string" ||
    typeof hashBase64 !== "string"
  ) {
    return false;
  }

  let salt;
  let storedHash;
  try {
    salt = toBuffer(saltBase64);
    storedHash = toBuffer(hashBase64);
  } catch {
    return false;
  }
  if (salt.length === 0 || storedHash.length !== KEY_LENGTH) {
    return false;
  }

  const calculatedHash = await scryptAsync(password, salt, KEY_LENGTH);
  return (
    calculatedHash.length === storedHash.length &&
    timingSafeEqual(calculatedHash, storedHash)
  );
}
