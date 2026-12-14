import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const schemaPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "schema.sql",
);

export function openDatabase(databasePath) {
  const resolvedPath =
    databasePath === ":memory:" ? databasePath : resolve(databasePath);

  if (resolvedPath !== ":memory:") {
    mkdirSync(dirname(resolvedPath), { recursive: true });
  }

  const database = new DatabaseSync(resolvedPath);
  database.exec("PRAGMA foreign_keys = ON");
  database.exec("PRAGMA busy_timeout = 5000");
  database.exec(readFileSync(schemaPath, "utf8"));

  const userColumns = database
    .prepare("PRAGMA table_info(users)")
    .all()
    .map((column) => column.name);
  if (!userColumns.includes("password_salt")) {
    database.exec("ALTER TABLE users ADD COLUMN password_salt TEXT");
  }
  if (!userColumns.includes("password_hash")) {
    database.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
  }
  try {
    database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email)");
  } catch (error) {
    if (!error?.message?.includes("UNIQUE constraint failed")) {
      throw error;
    }
  }

  return database;
}
