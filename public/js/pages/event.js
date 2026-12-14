import {
  createBooking,
  getEvent,
  pay,
} from "../api.js";
import { el, formatPrice } from "../ui.js";
import { getSession } from "../session.js";

function formatEventDate(value) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "full",
    timeStyle: "short",
  });
}

function renderTier(tier, onBook) {
  const soldOut = tier.seatsLeft <= 0;
  const quantityId = `quantity-${tier.id}`;
  const form = el("form", { className: "tier-form" });
  const quantity = el("input", {
    id: quantityId,
    name: "quantity",
    type: "number",
    min: 1,
    max: Math.min(10, tier.seatsLeft),
    step: 1,
    value: 1,
    required: true,
    disabled: soldOut,
  });
  const quantityError = el("p", { className: "form-error", role: "alert" });
  const submit = el("button", {
    className: "button button-primary",
    type: "submit",
    disabled: soldOut,
  }, soldOut ? "Sold out" : "Reserve tickets");

  quantity.addEventListener("input", () => {
    const maximum = Math.min(10, tier.seatsLeft);
    if (quantity.value && Number(quantity.value) > maximum) {
      quantity.value = String(maximum);
      quantityError.textContent = `You can reserve at most ${maximum} ticket${maximum === 1 ? "" : "s"}.`;
    } else {
      quantityError.textContent = "";
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const count = Number(quantity.value);
    const maximum = Math.min(10, tier.seatsLeft);
    if (!Number.isSafeInteger(count) || count < 1 || count > maximum) {
      quantityError.textContent = `Choose between 1 and ${maximum} ticket${maximum === 1 ? "" : "s"}.`;
      return;
    }
    void onBook(tier, count);
  });

  form.append(
    el("label", { htmlFor: quantityId }, "Number of tickets"),
    quantity,
    quantityError,
    submit,
  );

  return el("article", { className: "tier-card" }, [
    el("div", { className: "tier-heading" }, [
      el("h3", {}, tier.name),
      soldOut
        ? el("span", { className: "sold-out-label" }, "Sold out")
        : el("span", { className: "availability-label" }, `${tier.seatsLeft} left`),
    ]),
    el("p", { className: "event-price" }, formatPrice(tier.priceCents)),
    form,
  ]);
}

export async function initializeEvent(root = document.querySelector("#event-page")) {
  if (!root) return;
  const status = root.querySelector("#event-status");
  const content = root.querySelector("#event-content");
  const checkout = root.querySelector("#checkout-panel");
  const eventId = new URLSearchParams(window.location.search).get("id");

  function renderCheckout(booking, eventDetails) {
    checkout.hidden = false;
    checkout.replaceChildren(
      el("h2", {}, "Checkout"),
      el("p", {}, `You reserved ${booking.quantity} ticket${booking.quantity === 1 ? "" : "s"} for ${eventDetails.title}.`),
      el("p", { className: "event-price" }, `Total: ${formatPrice(booking.amountCents)}`),
      el("p", { className: "status-message", role: "status" }, "Your booking is pending. Complete payment while it remains pending."),
      el("p", { id: "payment-status", className: "status-message", role: "status", "aria-live": "polite" }),
    );

    const paymentStatus = checkout.querySelector("#payment-status");
    const paymentForm = el("form", { className: "payment-form" });
    const tokenId = "mock-payment-token";
    const token = el("select", { id: tokenId, name: "paymentToken" }, [
      el("option", { value: "tok_success" }, "Approved mock card"),
      el("option", { value: "tok_declined" }, "Declined mock card"),
    ]);
    const payButton = el("button", { className: "button button-primary", type: "submit" }, "Pay securely (simulation)");
    paymentForm.append(
      el("label", { htmlFor: tokenId }, "Mock card result"),
      token,
      payButton,
    );
    checkout.append(
      el("p", { className: "muted" }, "Choose a mock result; no card number or real payment details are used."),
      paymentForm,
    );

    paymentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      payButton.disabled = true;
      paymentStatus.textContent = "Processing mock payment…";
      try {
        const result = await pay(booking.reference, { paymentToken: token.value });
        paymentStatus.textContent = `Payment confirmed. Booking reference: ${result.reference}`;
        token.disabled = true;
        payButton.disabled = true;
      } catch (error) {
        paymentStatus.textContent = error.message;
        if (error.code === "INVALID_TRANSITION" || error.code === "UNAUTHENTICATED") {
          token.disabled = true;
        } else {
          payButton.disabled = false;
        }
      }
    });
  }

  async function book(tier, quantity) {
    const user = getSession()?.user;
    if (!user) {
      status.replaceChildren(
        "Sign in as an attendee to reserve tickets. ",
        el("a", {
          href: `/login.html?returnTo=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`,
        }, "Sign in or create an account"),
      );
      return;
    }
    if (user.role !== "attendee") {
      status.textContent = "Only attendee accounts can reserve tickets.";
      return;
    }
    status.textContent = "Reserving tickets…";
    try {
      const booking = await createBooking({ tierId: tier.id, quantity });
      status.textContent = "";
      renderCheckout(booking, eventDetails);
      const updatedEvent = await getEvent(eventDetails.id);
      content.replaceChildren(...renderEvent(updatedEvent));
      status.textContent = "Tickets reserved. Complete checkout to confirm your booking.";
    } catch (error) {
      status.textContent = error.message || "Tickets could not be reserved.";
    }
  }

  let eventDetails;

  function renderEvent(event) {
    return [
      el("section", { className: "hero event-hero" }, [
        el("p", { className: "eyebrow" }, `${event.city} · ${formatEventDate(event.startsAt)}`),
        el("h1", {}, event.title),
        el("p", {}, event.venue),
      ]),
      el("section", { "aria-labelledby": "tiers-heading" }, [
        el("h2", { id: "tiers-heading" }, "Choose a ticket"),
        el("div", { className: "tier-grid" }, event.tiers.map((tier) => renderTier(tier, book))),
      ]),
    ];
  }

  if (!eventId) {
    status.textContent = "Choose an event from the browse page.";
    return;
  }

  try {
    eventDetails = await getEvent(eventId);
    content.replaceChildren(...renderEvent(eventDetails));
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message || "Event could not be loaded.";
  }

}

if (typeof document !== "undefined") {
  void initializeEvent();
}
