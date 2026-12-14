import {
  acceptWaitlistOffer,
  cancelBooking,
  getCurrentUser,
  getEvent,
  listBookings,
  listWaitlistOffers,
  previewCancellation,
} from "../api.js";
import { el, formatPrice } from "../ui.js";
import { getSession, getToken, redirectToLogin } from "../session.js";
import { observeRevealElements } from "../reveal.js";

export function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function bookingCard(booking, eventDetails, onRefresh) {
  const tier = eventDetails.tiers.find((candidate) => candidate.id === booking.tierId);
  const statusBadge = el("span", {
    className: `booking-status booking-status-${booking.status}`,
  }, booking.status);
  const card = el("article", { className: "booking-card", "data-reveal": true }, [
    el("div", { className: "booking-card-heading" }, [
      el("h2", {}, eventDetails.title),
      statusBadge,
    ]),
    el("p", { className: "muted" }, `${eventDetails.city} · ${eventDetails.venue}`),
    el("p", {}, `Ticket tier: ${tier?.name ?? "Ticket tier"}`),
    el("p", {}, `Quantity: ${booking.quantity}`),
    el("p", { className: "event-price" }, formatPrice(booking.amountCents)),
    el("p", {}, `Booking reference: ${booking.reference}`),
  ]);

  if (booking.status !== "pending" && booking.status !== "paid") {
    return card;
  }

  const actions = el("div", { className: "booking-cancel-actions" });
  const previewButton = el("button", {
    className: "button button-secondary",
    type: "button",
  }, "Check refund before cancelling");
  const actionStatus = el("p", {
    className: "status-message",
    role: "status",
    "aria-live": "polite",
  });
  const confirmation = el("div", { className: "cancel-confirmation" });

  previewButton.addEventListener("click", async () => {
    previewButton.disabled = true;
    actionStatus.textContent = "Checking the current refund amount…";
    try {
      const preview = await previewCancellation(booking.reference);
      actionStatus.textContent =
        `If you cancel now, the refund will be ${formatPrice(preview.refundAmountCents)}.`;
      const confirmButton = el("button", {
        className: "button button-primary",
        type: "button",
      }, "Confirm cancellation");
      const keepButton = el("button", {
        className: "button button-secondary",
        type: "button",
      }, "Keep booking");
      confirmation.replaceChildren(confirmButton, keepButton);

      keepButton.addEventListener("click", () => {
        confirmation.replaceChildren();
        actionStatus.textContent = "";
        previewButton.disabled = false;
      });
      confirmButton.addEventListener("click", async () => {
        confirmButton.disabled = true;
        keepButton.disabled = true;
        actionStatus.textContent = "Cancelling booking…";
        try {
          const cancelled = await cancelBooking(booking.reference);
          statusBadge.textContent = cancelled.status;
          statusBadge.className =
            `booking-status booking-status-${cancelled.status}`;
          actionStatus.textContent =
            `Booking cancelled. Refund issued: ${formatPrice(cancelled.refundAmountCents)}.`;
          confirmation.replaceChildren();
          previewButton.remove();
          await onRefresh();
        } catch (error) {
          actionStatus.textContent = error.message || "Booking could not be cancelled.";
          confirmButton.disabled = false;
          keepButton.disabled = false;
        }
      });
    } catch (error) {
      actionStatus.textContent = error.message || "Refund preview is unavailable.";
      previewButton.disabled = false;
    }
  });

  actions.append(previewButton, actionStatus, confirmation);
  card.append(actions);
  return card;
}

function offerCard(offer, eventDetails, onRefresh, timers) {
  const countdown = el("p", {
    className: "countdown",
    role: "timer",
    "aria-live": "off",
  });
  const message = el("p", {
    className: "status-message",
    role: "status",
    "aria-live": "polite",
  });
  const acceptButton = el("button", {
    className: "button button-primary",
    type: "button",
  }, "Accept offer");
  const card = el("article", { className: "waitlist-offer-card", "data-reveal": true }, [
    el("h3", {}, eventDetails.title),
    el("p", { className: "muted" }, `${eventDetails.city} · ${eventDetails.venue}`),
    el("p", {}, `Tickets offered: ${offer.quantity}`),
    el("p", {}, `Ticket tier: ${
      eventDetails.tiers.find((tier) => tier.id === offer.tierId)?.name ?? "Ticket tier"
    }`),
    countdown,
    message,
    acceptButton,
  ]);

  function updateCountdown() {
    const remaining = new Date(offer.expiresAt).getTime() - Date.now();
    countdown.textContent = `Time to accept: ${formatCountdown(remaining)}`;
    if (remaining <= 0) {
      acceptButton.disabled = true;
      message.textContent =
        "The offer deadline has passed. Refresh shortly to see whether another offer is available.";
      return false;
    }
    return true;
  }

  updateCountdown();
  const timer = setInterval(() => {
    if (!updateCountdown()) {
      clearInterval(timer);
      timers.delete(timer);
    }
  }, 1000);
  timers.add(timer);

  acceptButton.addEventListener("click", async () => {
    acceptButton.disabled = true;
    message.textContent = "Accepting your offer…";
    try {
      await acceptWaitlistOffer(offer.id);
      message.textContent = "Offer accepted. A pending booking was added to My tickets.";
      clearInterval(timer);
      timers.delete(timer);
      await onRefresh();
    } catch (error) {
      message.textContent = error.message || "The offer could not be accepted.";
      if (error.code === "OFFER_EXPIRED") {
        acceptButton.disabled = true;
      } else {
        acceptButton.disabled = false;
      }
    }
  });

  return card;
}

export async function initializeTickets(root = document.querySelector("#tickets-page")) {
  if (!root) return;
  observeRevealElements(root);
  const status = root.querySelector("#tickets-status");
  const results = root.querySelector("#booking-results");
  const offersStatus = root.querySelector("#offers-status");
  const offerResults = root.querySelector("#offer-results");
  const refreshOffersButton = root.querySelector("#refresh-offers");
  const cachedSession = getSession();
  const timers = new Set();

  function clearCountdowns() {
    for (const timer of timers) {
      clearInterval(timer);
    }
    timers.clear();
  }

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

  async function loadTickets() {
    clearCountdowns();
    status.textContent = "Loading your tickets…";
    offersStatus.textContent = "Loading your offers…";
    const [{ bookings }, { offers }] = await Promise.all([
      listBookings(),
      listWaitlistOffers(),
    ]);
    const eventIds = [
      ...new Set([
        ...bookings.map((booking) => booking.eventId),
        ...offers.map((offer) => offer.eventId),
      ]),
    ];
    const eventResults = await Promise.all(
      eventIds.map(async (eventId) => [eventId, await getEvent(eventId)]),
    );
    const eventMap = new Map(eventResults);
    results.replaceChildren(
      ...bookings.map((booking) =>
        bookingCard(booking, eventMap.get(booking.eventId), loadTickets),
      ),
    );
    offerResults.replaceChildren(
      ...offers.map((offer) =>
        offerCard(offer, eventMap.get(offer.eventId), loadTickets, timers),
      ),
    );
    observeRevealElements(results);
    observeRevealElements(offerResults);
    status.textContent = bookings.length
      ? `${bookings.length} booking${bookings.length === 1 ? "" : "s"} found.`
      : "You do not have any bookings yet.";
    offersStatus.textContent = offers.length
      ? `${offers.length} active waitlist offer${offers.length === 1 ? "" : "s"}.`
      : "You have no active waitlist offers.";
  }

  refreshOffersButton?.addEventListener("click", () => {
    void loadTickets().catch((error) => {
      offersStatus.textContent = error.message || "Offers could not be refreshed.";
    });
  });
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", clearCountdowns, { once: true });
  }

  status.textContent = "Verifying your account…";
  try {
    const { user } = await getCurrentUser();
    if (user.role !== "attendee") {
      status.textContent = "This page is available to attendee accounts only.";
      return;
    }
    await loadTickets();
  } catch (error) {
    status.textContent = error.message || "Your tickets could not be loaded.";
    if (error.code === "UNAUTHENTICATED") redirectToLogin();
  }
}

if (typeof document !== "undefined") {
  void initializeTickets();
}
