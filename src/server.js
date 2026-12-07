import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getConfig } from "./config.js";
import { createApp } from "./http/app.js";

export function startServer() {
  const { port } = getConfig();
  const server = createApp();

  server.listen(port, () => {
    const address = server.address();
    const listeningPort =
      address !== null && typeof address === "object" ? address.port : port;
    console.log(`Ticketing server listening on port ${listeningPort}`);
  });

  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  startServer();
}
