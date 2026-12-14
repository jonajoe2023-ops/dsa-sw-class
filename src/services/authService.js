import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { signToken, verifyToken } from "../lib/token.js";

function normalizeEmail(email) {
  if (typeof email !== "string") {
    return null;
  }
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
  };
}

export function createAuthService(repository, tokenSecret) {
  if (!repository) {
    throw new TypeError("repository is required");
  }
  if (typeof tokenSecret !== "string" || tokenSecret.trim() === "") {
    throw new TypeError("TOKEN_SECRET is required");
  }

  return {
    async signup(input) {
      if (input === null || typeof input !== "object" || Array.isArray(input)) {
        throw new DomainError("Signup details must be an object", "VALIDATION");
      }
      const email = normalizeEmail(input.email);
      if (!email) {
        throw new DomainError("Email must be a valid email address", "VALIDATION");
      }
      if (typeof input.password !== "string" || input.password.length < 8) {
        throw new DomainError(
          "Password must contain at least 8 characters",
          "VALIDATION",
        );
      }

      const role = input.role === undefined ? "attendee" : input.role;
      if (!["attendee", "organizer"].includes(role)) {
        throw new DomainError(
          "Public signup allows attendee or organizer accounts",
          "VALIDATION",
        );
      }
      if (await repository.findUserByEmail(email)) {
        throw new DomainError("Email is already registered", "EMAIL_TAKEN");
      }

      const { salt, hash } = await hashPassword(input.password);
      const user = {
        id: newId(),
        name: null,
        email,
        role,
        passwordSalt: salt,
        passwordHash: hash,
      };
      try {
        await repository.saveUser(user);
      } catch (error) {
        if (error?.code === "EMAIL_TAKEN") {
          throw new DomainError("Email is already registered", "EMAIL_TAKEN");
        }
        throw error;
      }

      const token = signToken(
        { sub: user.id, email: user.email, role: user.role },
        tokenSecret,
      );
      return { user: publicUser(user), token };
    },

    async login(input) {
      if (input === null || typeof input !== "object" || Array.isArray(input)) {
        throw new DomainError("Login details must be an object", "VALIDATION");
      }
      const email = normalizeEmail(input.email);
      if (!email || typeof input.password !== "string") {
        throw new DomainError(
          "Invalid email or password",
          "INVALID_CREDENTIALS",
        );
      }

      const user = await repository.findUserByEmail(email);
      const valid = user
        ? await verifyPassword(
            input.password,
            user.passwordSalt,
            user.passwordHash,
          )
        : await verifyPassword(
            input.password,
            "AAAAAAAAAAAAAAAAAAAAAA==",
            Buffer.alloc(64).toString("base64"),
          );
      if (!valid) {
        throw new DomainError(
          "Invalid email or password",
          "INVALID_CREDENTIALS",
        );
      }

      const token = signToken(
        { sub: user.id, email: user.email, role: user.role },
        tokenSecret,
      );
      return { user: publicUser(user), token };
    },

    async me(authorizationHeader) {
      if (typeof authorizationHeader !== "string") {
        throw new DomainError("Authentication is required", "UNAUTHENTICATED");
      }
      const match = /^Bearer ([^\s]+)$/i.exec(authorizationHeader.trim());
      if (!match) {
        throw new DomainError("Authentication is required", "UNAUTHENTICATED");
      }
      const payload = verifyToken(match[1], tokenSecret);
      if (!payload) {
        throw new DomainError("Authentication is required", "UNAUTHENTICATED");
      }
      const user = await repository.findUserById(payload.sub);
      if (!user || !user.passwordHash) {
        throw new DomainError("Authentication is required", "UNAUTHENTICATED");
      }
      return { user: publicUser(user) };
    },
  };
}
