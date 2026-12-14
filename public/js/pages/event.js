import {
  createBooking,
  getEvent,
  joinWaitlist,
  pay,
} from "../api.js";
import { el, formatPrice } from "../ui.js";
import { getSession } from "../session.js";
import { observeRevealElements } from "../reveal.js";

function formatEventDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date and time to be announced";
  return date.toLocaleString("en-NG", {
    dateStyle: "full",
    timeStyle: "short",
  });
}

function eventImage(event) {
  const frame = el("div", { className: "event-preview-media" });
  const validCoverUrl = (() => {
    try {
      return new URL(event.coverImageUrl).protocol === "https:";
    } catch {
      return false;
    }
  })();
  const fallback = el("span", {
    className: "event-image-fallback",
    role: "img",
    "aria-label": validCoverUrl
      ? `Cover image unavailable for ${event.title}`
      : `No cover image provided for ${event.title}`,
  }, validCoverUrl ? "Cover image unavailable" : "No event image provided");

  if (!validCoverUrl) {
    frame.classList.add("has-image-fallback");
    frame.append(fallback);
    return frame;
  }

  const image = el("img", {
    src: event.coverImageUrl,
    alt: `${event.title} event cover image`,
    loading: "eager",
    decoding: "async",
  });
  image.addEventListener("error", () => {
    frame.classList.add("has-image-fallback");
    image.remove();
  }, { once: true });
  frame.append(image, fallback);
  return frame;
}

function renderTier(tier, onBook, onWaitlist) {
  const soldOut = tier.seatsLeft <= 0;
  const quantityId = `quantity-${tier.id}`;
  const maximum = soldOut ? 10 : Math.min(10, tier.seatsLeft);
  const form = el("form", { className: "tier-form" });
  const quantity = el("input", {
    id: quantityId,
    name: "quantity",
    type: "number",
    min: 1,
    max: maximum,
    step: 1,
    value: 1,
    required: true,
  });
  const quantityError = el("p", { className: "form-error", role: "alert" });
  const submit = el("button", {
    className: "button button-primary",
    type: "submit",
  }, soldOut ? "Join waitlist" : "Reserve tickets");

  quantity.addEventListener("input", () => {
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
    if (!Number.isSafeInteger(count) || count < 1 || count > maximum) {
      quantityError.textContent = `Choose between 1 and ${maximum} ticket${maximum === 1 ? "" : "s"}.`;
      return;
    }
    if (soldOut) {
      void onWaitlist(tier, count);
    } else {
      void onBook(tier, count);
    }
  });

  form.append(
    el(
      "label",
      { htmlFor: quantityId },
      soldOut ? "Number of tickets requested" : "Number of tickets",
    ),
    quantity,
    quantityError,
    submit,
  );

  return el("article", { className: "tier-card", "data-reveal": true }, [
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
  observeRevealElements(root);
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
    observeRevealElements(checkout);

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
      observeRevealElements(content);
      status.textContent = "Tickets reserved. Complete checkout to confirm your booking.";
    } catch (error) {
      status.textContent = error.message || "Tickets could not be reserved.";
    }
  }

  async function joinTierWaitlist(tier, quantity) {
    const user = getSession()?.user;
    if (!user) {
      status.replaceChildren(
        "Sign in as an attendee to join the waitlist. ",
        el("a", {
          href: `/login.html?returnTo=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`,
        }, "Sign in or create an account"),
      );
      return;
    }
    if (user.role !== "attendee") {
      status.textContent = "Only attendee accounts can join a waitlist.";
      return;
    }
    status.textContent = "Joining the waitlist…";
    try {
      await joinWaitlist({ tierId: tier.id, quantity });
      status.textContent = `You joined the waitlist for ${tier.name}. We will show any seat offer in My tickets.`;
    } catch (error) {
      status.textContent = error.message || "Could not join the waitlist.";
    }
  }

  let eventDetails;

  function renderEvent(event) {
    return [
      el("section", { className: "event-preview", "data-reveal": true }, [
        eventImage(event),
        el("div", { className: "event-preview-content" }, [
          el("p", { className: "eyebrow" }, event.category || "Category not provided"),
          el("h1", {}, event.title),
          el("p", { className: "event-preview-datetime" }, [
            el("time", { dateTime: event.startsAt }, formatEventDate(event.startsAt)),
          ]),
          el("p", { className: "event-preview-venue" }, `${event.venue} · ${event.city}`),
          el("p", { className: "event-preview-description" }, event.description || "The organizer has not provided an event description."),
          el("a", { className: "button button-primary", href: "#ticket-options" }, "Book tickets"),
        ]),
      ]),
      el("section", { id: "ticket-options", "aria-labelledby": "tiers-heading", "data-reveal": true }, [
        el("h2", { id: "tiers-heading" }, "Choose a ticket"),
        event.tiers.length
          ? el("div", { className: "tier-grid" }, event.tiers.map((tier) =>
            renderTier(tier, book, joinTierWaitlist),
          ))
          : el("p", { className: "status-message" }, "Tickets are not available for this event yet."),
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
    observeRevealElements(content);
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message || "Event could not be loaded.";
  }

}

if (typeof document !== "undefined") {
  void initializeEvent();
}
