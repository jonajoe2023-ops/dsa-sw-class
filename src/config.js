import { resolve } from "node:path";

export function getConfig(environment = process.env) {
  const rawPort = environment.PORT ?? "3000";
  const port = Number(rawPort);

  if (
    String(rawPort).trim() === "" ||
    !/^\d+$/.test(String(rawPort)) ||
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535
  ) {
    throw new Error("PORT must be an integer between 0 and 65535");
  }

  const databasePath = environment.DATABASE_PATH ?? "data/ticketing.db";
  if (typeof databasePath !== "string" || databasePath.trim() === "") {
    throw new Error("DATABASE_PATH must be a non-empty path");
  }

  return { port, databasePath: resolve(databasePath) };
}
