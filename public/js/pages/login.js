import { login, signup } from "../api.js";
import { roleDestination, safeReturnPath } from "../session.js";
import { observeRevealElements } from "../reveal.js";

export function initializeLogin(root = document.querySelector("#login-page")) {
  if (!root) return;
  observeRevealElements(root);
  const loginPanel = root.querySelector("#login-panel");
  const signupPanel = root.querySelector("#signup-panel");
  const loginForm = root.querySelector("#login-form");
  const signupForm = root.querySelector("#signup-form");
  const loginStatus = root.querySelector("#login-status");
  const signupStatus = root.querySelector("#signup-status");
  const loginTab = root.querySelector("#show-login");
  const signupTab = root.querySelector("#show-signup");
  const returnTo = safeReturnPath(
    new URLSearchParams(window.location.search).get("returnTo"),
  );

  function showPanel(panel) {
    const showLogin = panel === "login";
    loginPanel.hidden = !showLogin;
    signupPanel.hidden = showLogin;
    loginTab.setAttribute("aria-pressed", String(showLogin));
    signupTab.setAttribute("aria-pressed", String(!showLogin));
  }

  function destination(user) {
    if (returnTo !== "/") return returnTo;
    return roleDestination(user.role);
  }

  loginTab.addEventListener("click", () => showPanel("login"));
  signupTab.addEventListener("click", () => showPanel("signup"));

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = loginForm.querySelector('button[type="submit"]');
    const values = new FormData(loginForm);
    button.disabled = true;
    loginStatus.textContent = "Signing in…";
    try {
      const result = await login({
        email: values.get("email"),
        password: values.get("password"),
      });
      window.location.assign(destination(result.user));
    } catch (error) {
      loginStatus.textContent = error.message || "Sign in failed. Please try again.";
    } finally {
      button.disabled = false;
    }
  });

  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = signupForm.querySelector('button[type="submit"]');
    const values = new FormData(signupForm);
    button.disabled = true;
    signupStatus.textContent = "Creating your account…";
    try {
      const result = await signup({
        email: values.get("email"),
        password: values.get("password"),
        role: values.get("role"),
      });
      window.location.assign(destination(result.user));
    } catch (error) {
      signupStatus.textContent = error.message || "Account creation failed. Please try again.";
    } finally {
      button.disabled = false;
    }
  });
}

if (typeof document !== "undefined") {
  void initializeLogin();
}
