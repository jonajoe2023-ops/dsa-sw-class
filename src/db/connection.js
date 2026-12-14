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
  const eventColumns = database
    .prepare("PRAGMA table_info(events)")
    .all()
    .map((column) => column.name);
  if (!eventColumns.includes("description")) {
    database.exec("ALTER TABLE events ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  if (!eventColumns.includes("category")) {
    database.exec("ALTER TABLE events ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  }
  if (!eventColumns.includes("cover_image_url")) {
    database.exec("ALTER TABLE events ADD COLUMN cover_image_url TEXT NOT NULL DEFAULT ''");
  }
  const bookingColumns = database
    .prepare("PRAGMA table_info(bookings)")
    .all()
    .map((column) => column.name);
  if (!bookingColumns.includes("created_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT");
    database.exec(`
      UPDATE bookings
      SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE created_at IS NULL
    `);
  }
  if (!bookingColumns.includes("expired_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN expired_at TEXT");
  }
  if (!bookingColumns.includes("refund_amount_cents")) {
    database.exec(
      "ALTER TABLE bookings ADD COLUMN refund_amount_cents INTEGER NOT NULL DEFAULT 0",
    );
  }
  if (!bookingColumns.includes("payment_in_progress")) {
    database.exec(
      "ALTER TABLE bookings ADD COLUMN payment_in_progress INTEGER NOT NULL DEFAULT 0",
    );
  }
  if (!bookingColumns.includes("refund_claimed")) {
    database.exec(
      "ALTER TABLE bookings ADD COLUMN refund_claimed INTEGER NOT NULL DEFAULT 0",
    );
  }
  database.exec(
    "CREATE INDEX IF NOT EXISTS bookings_status_created_at_idx ON bookings(status, created_at)",
  );
  try {
    database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email)");
  } catch (error) {
    if (!error?.message?.includes("UNIQUE constraint failed")) {
      throw error;
    }
  }

  return database;
}
