import {
  clearSession,
  getToken,
  redirectToLogin,
  saveSession,
} from "./session.js";

export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = "GET", body, authenticated = true } = {}) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const token = authenticated ? getToken() : null;
  if (token) headers.authorization = `Bearer ${token}`;

  let response;
  try {
    response = await globalThis.fetch(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? error.message : "The server could not be reached.",
      "NETWORK_ERROR",
      0,
    );
  }

  let payload;
  const responseText = await response.text();
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new ApiError("The server returned an invalid response.", "INVALID_RESPONSE", response.status);
    }
  }

  if (!response.ok) {
    const apiError = payload?.error;
    const code = typeof apiError?.code === "string" ? apiError.code : "API_ERROR";
    const message =
      typeof apiError?.message === "string"
        ? apiError.message
        : `The request failed with status ${response.status}.`;
    if (response.status === 401 && token) {
      clearSession();
      redirectToLogin();
    }
    throw new ApiError(message, code, response.status);
  }

  return payload;
}

export async function signup(input) {
  const result = await request("/api/auth/signup", {
    method: "POST",
    body: input,
    authenticated: false,
  });
  saveSession(result);
  return result;
}

export async function login(input) {
  const result = await request("/api/auth/login", {
    method: "POST",
    body: input,
    authenticated: false,
  });
  saveSession(result);
  return result;
}

export function getCurrentUser() {
  return request("/api/auth/me");
}

export function listEvents(criteria = {}, sortBy = "date") {
  const params = new URLSearchParams();
  for (const key of ["q", "city", "from", "to", "maxPriceCents", "onlyAvailable"]) {
    if (criteria[key] !== undefined) params.set(key, String(criteria[key]));
  }
  if (sortBy) params.set("sort", sortBy);
  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ""}`, {
    authenticated: false,
  });
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, {
    authenticated: false,
  });
}

export function createBooking(input) {
  return request("/api/bookings", { method: "POST", body: input });
}

export function pay(reference, input) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: "POST",
    body: input,
  });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: "POST",
  });
}

export function previewCancellation(reference) {
  return request(
    `/api/bookings/${encodeURIComponent(reference)}/refund-preview`,
  );
}

export function listBookings() {
  return request("/api/bookings");
}

export function joinWaitlist(input) {
  return request("/api/waitlist", { method: "POST", body: input });
}

export function listWaitlistOffers() {
  return request("/api/waitlist/offers");
}

export function acceptWaitlistOffer(offerId) {
  return request(
    `/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`,
    { method: "POST" },
  );
}

export function listOrganizerEvents() {
  return request("/api/organizer/events");
}

export function createEvent(input) {
  return request("/api/events", { method: "POST", body: input });
}

export function updateEvent(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, {
    method: "PUT",
    body: input,
  });
}

export function addTicketTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: "POST",
    body: input,
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: "POST",
  });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: "POST",
  });
}
