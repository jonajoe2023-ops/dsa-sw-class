import { getCurrentUser, getEvent, listBookings } from "../api.js";
import { el, formatPrice } from "../ui.js";
import { getSession, getToken, redirectToLogin } from "../session.js";

function bookingCard(booking, eventDetails) {
  const tier = eventDetails.tiers.find((candidate) => candidate.id === booking.tierId);
  return el("article", { className: "booking-card" }, [
    el("div", { className: "booking-card-heading" }, [
      el("h2", {}, eventDetails.title),
      el("span", { className: `booking-status booking-status-${booking.status}` }, booking.status),
    ]),
    el("p", { className: "muted" }, `${eventDetails.city} · ${eventDetails.venue}`),
    el("p", {}, `Ticket tier: ${tier?.name ?? "Ticket tier"}`),
    el("p", {}, `Quantity: ${booking.quantity}`),
    el("p", { className: "event-price" }, formatPrice(booking.amountCents)),
    el("p", {}, `Booking reference: ${booking.reference}`),
  ]);
}

export async function initializeTickets(root = document.querySelector("#tickets-page")) {
  if (!root) return;
  const status = root.querySelector("#tickets-status");
  const results = root.querySelector("#booking-results");
  const cachedSession = getSession();

  if (!getToken() || !cachedSession) {
    status.replaceChildren(
      "Sign in with an attendee account to view your tickets. ",
      el("a", { href: "/login.html?returnTo=%2Ftickets.html" }, "Sign in"),
    );
    return;
  }
  if (cachedSession.user.role !== "attendee") {
    status.textContent = "This page is available to attendee accounts only.";
    return;
  }

  status.textContent = "Verifying your account…";
  try {
    const { user } = await getCurrentUser();
    if (user.role !== "attendee") {
      status.textContent = "This page is available to attendee accounts only.";
      return;
    }

    status.textContent = "Loading your tickets…";
    const { bookings } = await listBookings();
    if (bookings.length === 0) {
      status.textContent = "You do not have any bookings yet.";
      return;
    }

    const eventIds = [...new Set(bookings.map((booking) => booking.eventId))];
    const eventResults = await Promise.all(
      eventIds.map(async (eventId) => [eventId, await getEvent(eventId)]),
    );
    const eventMap = new Map(eventResults);
    results.replaceChildren(
      ...bookings.map((booking) =>
        bookingCard(booking, eventMap.get(booking.eventId)),
      ),
    );
    status.textContent = `${bookings.length} booking${bookings.length === 1 ? "" : "s"} found.`;
  } catch (error) {
    status.textContent = error.message || "Your tickets could not be loaded.";
    if (error.code === "UNAUTHENTICATED") redirectToLogin();
  }
}

if (typeof document !== "undefined") {
  void initializeTickets();
}
