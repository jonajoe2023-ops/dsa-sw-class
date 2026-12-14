import { createRouter } from "../http/router.js";
import { createAuthService } from "../services/authService.js";

export function registerAuthRoutes(router, authService) {
  router
    .add("POST", "/api/auth/signup", async ({ body }) =>
      ({
        statusCode: 201,
        body: await authService.signup(body),
      }),
    )
    .add("POST", "/api/auth/login", async ({ body }) =>
      ({
        statusCode: 200,
        body: await authService.login(body),
      }),
    )
    .add("GET", "/api/auth/me", async ({ request }) =>
      ({
        statusCode: 200,
        body: await authService.me(request.headers.authorization),
      }),
    );
  return router;
}

export function createAuthRouter({ repository, tokenSecret }) {
  const authService = createAuthService(repository, tokenSecret);
  return registerAuthRoutes(createRouter(), authService);
}
