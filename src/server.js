import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getConfig } from "./config.js";
import { createApp } from "./http/app.js";
import { createApiRouter } from "./http/routes.js";
import { createSqliteRepository } from "./repositories/sqlite.js";
import { createMaintenanceJob } from "./jobs/maintenance.js";
import { createSeatService } from "./services/seatService.js";

export const MAINTENANCE_INTERVAL_MS = 60 * 1000;

export function startServer() {
  const { port, databasePath, tokenSecret } = getConfig();
  if (!tokenSecret) {
    throw new Error("TOKEN_SECRET is required to start the server");
  }
  const repository = createSqliteRepository(databasePath);
  const seatService = createSeatService(repository);
  const maintenance = createMaintenanceJob(repository, { seatService });
  const server = createApp({
    router: createApiRouter({ repository, tokenSecret, seatService }),
  });
  const maintenanceTimer = setInterval(() => {
    maintenance.run().catch((error) => {
      console.error("Booking maintenance job failed:", error);
    });
  }, MAINTENANCE_INTERVAL_MS);
  server.once("close", () => {
    clearInterval(maintenanceTimer);
    void repository.close();
  });

  server.listen(port, () => {
    const address = server.address();
    const listeningPort =
      address !== null && typeof address === "object" ? address.port : port;
    console.log(
      `Ticketing server listening on port ${listeningPort}; SQLite database: ${databasePath}`,
    );
  });

  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  startServer();
}
