import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { openDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createApp } from "../src/http/app.js";
import { createApiRouter } from "../src/http/routes.js";
import { hashPassword, verifyPassword } from "../src/lib/password.js";
import {
  signToken,
  verifyToken,
  TOKEN_LIFETIME_SECONDS,
} from "../src/lib/token.js";
import { createAuthService } from "../src/services/authService.js";

const TEST_SECRET = "test-only-token-secret-with-enough-length";

async function withServer(server, run) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolveClose, rejectClose) =>
      server.close((error) => (error ? rejectClose(error) : resolveClose())),
    );
  }
}

async function send(baseUrl, path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === "" ? null : JSON.parse(text),
  };
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  assert.equal(result.body.error.code, code);
  assert.equal(typeof result.body.error.message, "string");
  assert.deepEqual(Object.keys(result.body.error).sort(), ["code", "message"]);
}

test("password hashes use random salts and verify only with the original password", async () => {
  const first = await hashPassword("correct horse");
  const second = await hashPassword("correct horse");
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(await verifyPassword("correct horse", first.salt, first.hash), true);
  assert.equal(await verifyPassword("wrong horse", first.salt, first.hash), false);
  await assert.rejects(hashPassword("short"), TypeError);
});

test("HS256 tokens verify signatures and expire after one hour", () => {
  assert.equal(TOKEN_LIFETIME_SECONDS, 60 * 60);
  const payload = { sub: "user-1", role: "attendee" };
  const token = signToken(payload, TEST_SECRET, {
    nowSeconds: 1_000,
  });
  assert.equal(verifyToken(token, TEST_SECRET, { nowSeconds: 4599 })?.sub, "user-1");
  assert.equal(verifyToken(token, TEST_SECRET, { nowSeconds: 4601 }), null);

  const modified = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
  assert.equal(verifyToken(modified, TEST_SECRET, { nowSeconds: 4600 }), null);
  assert.equal(verifyToken(token, "another-secret", { nowSeconds: 4600 }), null);

  const parts = token.split(".");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  header.alg = "none";
  parts[0] = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  assert.equal(verifyToken(parts.join("."), TEST_SECRET, { nowSeconds: 4600 }), null);
});

test("SQLite migration preserves existing users and adds authentication columns", () => {
  const database = openDatabase(":memory:");
  try {
    database.prepare("INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)").run(
      "legacy-user",
      "Legacy User",
      null,
      null,
    );
    const columns = database.prepare("PRAGMA table_info(users)").all();
    assert.equal(columns.some((column) => column.name === "password_salt"), true);
    assert.equal(columns.some((column) => column.name === "password_hash"), true);
    const legacy = database.prepare("SELECT * FROM users WHERE id = ?").get("legacy-user");
    assert.equal(legacy.name, "Legacy User");
  } finally {
    database.close();
  }
});

test("auth service normalizes email, defaults attendee, blocks staff and hides credentials", async () => {
  const repository = createMemoryRepository();
  const auth = createAuthService(repository, TEST_SECRET);
  const signedUp = await auth.signup({
    email: "  ORGANIZER@Example.COM ",
    password: "a-secure-password",
    role: "organizer",
  });
  assert.equal(signedUp.user.email, "organizer@example.com");
  assert.equal(signedUp.user.role, "organizer");
  assert.equal(typeof signedUp.token, "string");
  assert.deepEqual(Object.keys(signedUp.user).sort(), ["email", "id", "role"]);

  const duplicate = await auth.signup({
    email: "organizer@example.com",
    password: "another-password",
  }).then(
    () => null,
    (error) => error,
  );
  assert.equal(duplicate.code, "EMAIL_TAKEN");

  await assert.rejects(
    auth.signup({
      email: "staff@example.com",
      password: "a-secure-password",
      role: "staff",
    }),
    (error) => error.code === "VALIDATION",
  );

  const attendee = await auth.signup({
    email: "Attendee@Example.com",
    password: "another-secure-password",
  });
  assert.equal(attendee.user.role, "attendee");

  await assert.rejects(
    auth.login({ email: "missing@example.com", password: "a-secure-password" }),
    (error) => error.code === "INVALID_CREDENTIALS",
  );
  await assert.rejects(
    auth.login({ email: "attendee@example.com", password: "wrong-password" }),
    (error) => error.code === "INVALID_CREDENTIALS",
  );
  const loggedIn = await auth.login({
    email: " ATTENDEE@example.com ",
    password: "another-secure-password",
  });
  assert.equal(loggedIn.user.email, "attendee@example.com");

  const me = await auth.me(`Bearer ${loggedIn.token}`);
  assert.deepEqual(me.user, loggedIn.user);
  await assert.rejects(
    auth.me("Bearer wrong-token"),
    (error) => error.code === "UNAUTHENTICATED",
  );
});

test("signup, login and me API preserve error shape and reject bad tokens", async () => {
  const repository = createMemoryRepository();
  assert.throws(
    () => createApiRouter({ repository }),
    /TOKEN_SECRET is required/,
  );
  const router = createApiRouter({
    repository,
    tokenSecret: TEST_SECRET,
  });
  const server = createApp({ router });

  await withServer(server, async (baseUrl) => {
    const signup = await send(baseUrl, "/api/auth/signup", {
      method: "POST",
      body: {
        email: "  User@Example.COM ",
        password: "long-password",
      },
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.body.user.email, "user@example.com");
    assert.equal(signup.body.user.role, "attendee");
    assert.equal(Object.hasOwn(signup.body, "password"), false);
    assert.equal(Object.hasOwn(signup.body.user, "passwordHash"), false);
    assert.equal(Object.hasOwn(signup.body.user, "passwordSalt"), false);

    const duplicate = await send(baseUrl, "/api/auth/signup", {
      method: "POST",
      body: { email: "user@example.com", password: "another-password" },
    });
    assertError(duplicate, 409, "EMAIL_TAKEN");

    const staff = await send(baseUrl, "/api/auth/signup", {
      method: "POST",
      body: { email: "staff@example.com", password: "staff-password", role: "staff" },
    });
    assertError(staff, 400, "VALIDATION");

    const wrongPassword = await send(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "user@example.com", password: "wrong-password" },
    });
    assertError(wrongPassword, 401, "INVALID_CREDENTIALS");

    const unknownEmail = await send(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "unknown@example.com", password: "long-password" },
    });
    assertError(unknownEmail, 401, "INVALID_CREDENTIALS");
    assert.deepEqual(wrongPassword.body, unknownEmail.body);

    const login = await send(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "USER@example.com", password: "long-password" },
    });
    assert.equal(login.status, 200);
    assert.equal(typeof login.body.token, "string");

    const me = await send(baseUrl, "/api/auth/me", { token: login.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, "user@example.com");

    assertError(
      await send(baseUrl, "/api/auth/me"),
      401,
      "UNAUTHENTICATED",
    );
    assertError(
      await send(baseUrl, "/api/auth/me", { token: "invalid.token.value" }),
      401,
      "UNAUTHENTICATED",
    );

    const expired = signToken(
      { sub: me.body.user.id, email: me.body.user.email, role: "attendee" },
      TEST_SECRET,
      { nowSeconds: Math.floor(Date.now() / 1000) - 3601 },
    );
    assertError(
      await send(baseUrl, "/api/auth/me", { token: expired }),
      401,
      "UNAUTHENTICATED",
    );
  });
});

test("SQLite auth persists normalized accounts and supports reopen", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "ticketing-auth-test-"));
  const databasePath = resolve(directory, "auth.db");
  let repository = createSqliteRepository(databasePath);
  try {
    const auth = createAuthService(repository, TEST_SECRET);
    const signup = await auth.signup({
      email: "Persisted@Example.com",
      password: "persistent-password",
    });
    await repository.close();

    repository = createSqliteRepository(databasePath);
    const reopenedAuth = createAuthService(repository, TEST_SECRET);
    const login = await reopenedAuth.login({
      email: "persisted@example.com",
      password: "persistent-password",
    });
    assert.equal(login.user.id, signup.user.id);
    assert.equal(login.user.email, "persisted@example.com");
  } finally {
    await repository.close();
    await rm(databasePath, { force: true });
    await rmdir(directory);
  }
});
