import { getCurrentUser } from "./api.js";
import { clearSession, getSession, getToken, roleDestination } from "./session.js";
import { el } from "./ui.js";

export async function initializeNavigation(root = document.querySelector(".site-header nav")) {
  if (!root) return;
  root.replaceChildren(
    el("a", { href: "/" }, "Browse events"),
  );

  let user = getSession()?.user ?? null;
  if (getToken()) {
    try {
      user = (await getCurrentUser()).user;
    } catch (error) {
      if (error.status !== 401) {
        root.append(el("span", { className: "nav-status", role: "status" }, error.message));
      }
      if (error.status === 401) return;
    }
  }

  if (!user) {
    root.append(el("a", { href: "/login.html" }, "Sign in / Sign up"));
    return;
  }

  root.append(
    el("a", { href: roleDestination(user.role) },
      user.role === "organizer" ? "Organizer dashboard" : "My tickets",
    ),
    el("button", {
      className: "button button-secondary nav-logout",
      type: "button",
      onclick: () => {
        clearSession();
        window.location.assign("/");
      },
    }, "Log out"),
  );
}

if (typeof document !== "undefined") {
  void initializeNavigation();
}
