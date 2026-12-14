const SESSION_KEY = "event-ticketing-session";
let memorySession = null;

function isValidSession(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof value.token === "string" &&
    value.token.length > 0 &&
    value.user !== null &&
    typeof value.user === "object" &&
    typeof value.user.id === "string" &&
    ["attendee", "organizer"].includes(value.user.role)
  );
}

function browserStorage() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

export function getSession() {
  const storage = browserStorage();
  if (!storage) return memorySession;

  const stored = storage.getItem(SESSION_KEY);
  if (stored === null) return null;
  try {
    const session = JSON.parse(stored);
    if (isValidSession(session)) return session;
  } catch {
    storage.removeItem(SESSION_KEY);
    return null;
  }
  storage.removeItem(SESSION_KEY);
  return null;
}

export function saveSession(session) {
  if (!isValidSession(session)) {
    throw new TypeError("A valid authenticated user and token are required");
  }
  const safeSession = {
    token: session.token,
    user: {
      id: session.user.id,
      email: session.user.email,
      role: session.user.role,
    },
  };
  memorySession = safeSession;
  const storage = browserStorage();
  if (storage) storage.setItem(SESSION_KEY, JSON.stringify(safeSession));
  return safeSession;
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function clearSession() {
  memorySession = null;
  const storage = browserStorage();
  if (storage) storage.removeItem(SESSION_KEY);
}

export function redirectToLogin() {
  if (typeof window === "undefined") return;
  if (window.location.pathname.endsWith("/login.html")) return;
  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.assign(`/login.html?returnTo=${encodeURIComponent(returnTo)}`);
}

export function roleDestination(role) {
  if (role === "organizer") return "/organizer.html";
  if (role === "attendee") return "/tickets.html";
  return "/";
}

export function safeReturnPath(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/login.html")
  ) {
    return "/";
  }
  return value;
}
