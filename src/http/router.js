function splitPath(path) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new TypeError("Route paths must be absolute paths");
  }

  if (path === "/") {
    return [];
  }

  return path.slice(1).replace(/\/+$/, "").split("/");
}

export function createRouter() {
  const routes = [];

  return {
    add(method, path, handler) {
      if (typeof method !== "string" || method.trim() === "") {
        throw new TypeError("Route method must be a non-empty string");
      }
      if (typeof handler !== "function") {
        throw new TypeError("Route handler must be a function");
      }

      const segments = splitPath(path);
      const parameterNames = new Set();
      for (const segment of segments) {
        if (segment.startsWith(":")) {
          const name = segment.slice(1);
          if (name === "" || parameterNames.has(name)) {
            throw new TypeError("Route parameter names must be unique");
          }
          parameterNames.add(name);
        }
      }

      routes.push({
        method: method.toUpperCase(),
        segments,
        handler,
      });
      return this;
    },

    match(method, path) {
      const segments = splitPath(path);
      const normalizedMethod = method.toUpperCase();

      for (const route of routes) {
        if (
          route.method !== normalizedMethod ||
          route.segments.length !== segments.length
        ) {
          continue;
        }

        const params = {};
        let matches = true;

        for (let index = 0; index < segments.length; index += 1) {
          const routeSegment = route.segments[index];
          const pathSegment = segments[index];

          if (routeSegment.startsWith(":")) {
            try {
              params[routeSegment.slice(1)] = decodeURIComponent(pathSegment);
            } catch {
              matches = false;
              break;
            }
          } else if (routeSegment !== pathSegment) {
            matches = false;
            break;
          }
        }

        if (matches) {
          return { handler: route.handler, params };
        }
      }

      return null;
    },
  };
}
