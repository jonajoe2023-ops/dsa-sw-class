import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { DomainError } from "../domain/errors.js";
import { createApiRouter } from "./routes.js";
import { openApiDocument } from "./openapi.js";

const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
]);

function sendJson(response, statusCode, value) {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

function sendError(response, statusCode, code, message) {
  sendJson(response, statusCode, { error: { code, message } });
}

function errorResponse(error) {
  if (error instanceof DomainError) {
    const statusByCode = {
      UNAUTHENTICATED: 401,
      INVALID_CREDENTIALS: 401,
      PAYMENT_DECLINED: 402,
      REFUND_FAILED: 502,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      EMAIL_TAKEN: 409,
      SOLD_OUT: 409,
      INVALID_STATE: 409,
      INVALID_TRANSITION: 409,
      EVENT_STARTED: 409,
      BOOKING_EXPIRED: 409,
      NOT_SOLD_OUT: 409,
      ALREADY_ON_WAITLIST: 409,
      OFFER_EXPIRED: 409,
    };
    const statusCode = statusByCode[error.code] ?? 400;
    return { statusCode, code: error.code, message: error.message };
  }

  if (error?.code === "INVALID_JSON") {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "Request body must contain valid JSON",
    };
  }

  return {
    statusCode: 500,
    code: "INTERNAL_ERROR",
    message: "Internal server error",
  };
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return undefined;
  }

  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON");
    error.code = "INVALID_JSON";
    throw error;
  }
}

function isWithinDirectory(directory, target) {
  const pathFromDirectory = relative(directory, target);
  return (
    pathFromDirectory === "" ||
    (pathFromDirectory !== ".." &&
      !pathFromDirectory.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromDirectory))
  );
}

async function serveStaticFile(request, response, pathname, publicDirectory) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendError(response, 400, "INVALID_PATH", "Request path is invalid");
    return;
  }

  const target = resolve(publicDirectory, `.${decodedPath}`);
  if (!isWithinDirectory(publicDirectory, target)) {
    sendError(response, 404, "NOT_FOUND", "Resource not found");
    return;
  }

  try {
    let filePath = await realpath(target);
    if (!isWithinDirectory(publicDirectory, filePath)) {
      sendError(response, 404, "NOT_FOUND", "Resource not found");
      return;
    }

    const fileStat = await stat(filePath);
    if (fileStat.isDirectory()) {
      filePath = await realpath(resolve(filePath, "index.html"));
      if (!isWithinDirectory(publicDirectory, filePath)) {
        sendError(response, 404, "NOT_FOUND", "Resource not found");
        return;
      }
    }

    const finalStat = await stat(filePath);
    if (!finalStat.isFile()) {
      sendError(response, 404, "NOT_FOUND", "Resource not found");
      return;
    }

    if (request.method === "HEAD") {
      response.writeHead(200, {
        "content-type":
          CONTENT_TYPES.get(extname(filePath).toLowerCase()) ??
          "application/octet-stream",
        "content-length": finalStat.size,
      });
      response.end();
      return;
    }

    const contents = await readFile(filePath);
    response.writeHead(200, {
      "content-type":
        CONTENT_TYPES.get(extname(filePath).toLowerCase()) ??
        "application/octet-stream",
      "content-length": contents.length,
    });
    response.end(contents);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      sendError(response, 404, "NOT_FOUND", "Resource not found");
      return;
    }
    throw error;
  }
}

export function createApp({
  publicDir = resolve(process.cwd(), "public"),
  router,
  tokenSecret = process.env.TOKEN_SECRET,
} = {}) {
  const publicDirectory = resolve(publicDir);
  const apiRouter = router ?? createApiRouter({ tokenSecret });

  return createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url, "http://localhost");
      const pathname = requestUrl.pathname;

      if (pathname === "/health" && request.method === "GET") {
        sendJson(response, 200, { status: "ok" });
        return;
      }

      if (pathname === "/openapi.json" && request.method === "GET") {
        sendJson(response, 200, openApiDocument);
        return;
      }

      if (pathname === "/docs" && request.method === "GET") {
        await serveStaticFile(request, response, "/docs.html", await realpath(publicDirectory));
        return;
      }

      if (pathname === "/api" || pathname.startsWith("/api/")) {
        const body = await readJsonBody(request);
        const matchedRoute = apiRouter.match(request.method, pathname);
        if (!matchedRoute) {
          sendError(response, 404, "NOT_FOUND", "API route not found");
          return;
        }

        const result = await matchedRoute.handler({
          request,
          response,
          params: matchedRoute.params,
          url: requestUrl,
          body,
        });

        if (!response.writableEnded && result !== undefined) {
          if (
            typeof result === "object" &&
            result !== null &&
            Number.isInteger(result.statusCode) &&
            Object.hasOwn(result, "body")
          ) {
            sendJson(response, result.statusCode, result.body);
          } else {
            sendJson(response, 200, result);
          }
        }
        return;
      }

      if (request.method === "GET" || request.method === "HEAD") {
        const root = await realpath(publicDirectory);
        await serveStaticFile(request, response, pathname, root);
        return;
      }

      sendError(response, 404, "NOT_FOUND", "Resource not found");
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        return;
      }

      const result = errorResponse(error);
      sendError(response, result.statusCode, result.code, result.message);
    }
  });
}
