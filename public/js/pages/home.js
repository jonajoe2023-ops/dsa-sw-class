import { listEvents } from "../api.js";
import { el, formatPrice, parseNairaToKobo } from "../ui.js";
import { observeRevealElements } from "../reveal.js";

function eventPhoto(event) {
  const frame = el("div", { className: "event-card-media" });
  const fallback = el("span", {
    className: "event-image-fallback",
    role: "img",
    "aria-label": event.coverImageUrl
      ? `Cover image unavailable for ${event.title}`
      : `No cover image provided for ${event.title}`,
  }, event.coverImageUrl ? "Cover image unavailable" : "No event image provided");

  if (!event.coverImageUrl) {
    frame.classList.add("has-image-fallback");
    frame.append(fallback);
    return frame;
  }

  const image = el("img", {
    src: event.coverImageUrl,
    alt: `${event.title} event cover image`,
    loading: "lazy",
    decoding: "async",
  });

  image.addEventListener("error", () => {
    frame.classList.add("has-image-fallback");
    image.remove();
  }, { once: true });

  frame.append(image, fallback);
  return frame;
}

function shortDescription(description) {
  if (!description) return "The organizer has not provided an event description.";
  const normalized = description.trim();
  return normalized.length > 180
    ? `${normalized.slice(0, 177).trimEnd()}…`
    : normalized;
}

function formattedEventDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date to be announced"
    : date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}

function eventCard(event) {
  const prices = event.tiers.map((tier) => tier.priceCents);
  const cheapest = prices.length > 0 ? Math.min(...prices) : null;
  const seatsLeft = event.tiers.reduce((total, tier) => total + tier.seatsLeft, 0);
  const eventDate = el("time", {
    className: "event-date",
    dateTime: event.startsAt,
  }, formattedEventDate(event.startsAt));
  const details = el("div", { className: "event-card-details" }, [
    el("div", { className: "event-card-location" }, [
      el("span", { className: "event-city" }, event.city),
      eventDate,
    ]),
    el("h3", {}, event.title),
    el("p", { className: "event-category" }, event.category || "Category not provided"),
    el("p", { className: "event-card-description" }, shortDescription(event.description)),
    el("p", { className: "event-venue" }, event.venue),
    el("p", { className: "event-price" }, cheapest === null ? "Price unavailable" : `From ${formatPrice(cheapest)}`),
    el("p", { className: seatsLeft === 0 ? "sold-out-label event-availability" : "muted event-availability" }, seatsLeft === 0 ? "Sold out" : `${seatsLeft} seats available`),
    el("a", {
      className: "button button-primary",
      href: `/event.html?id=${encodeURIComponent(event.id)}`,
      "aria-label": `View event: ${event.title}`,
    }, "View event"),
  ]);
  return el("article", { className: "event-card", "data-reveal": true }, [
    eventPhoto(event),
    details,
  ]);
}

function searchCriteria(form) {
  const values = new FormData(form);
  const criteria = {};
  const q = values.get("q").trim();
  const city = values.get("city").trim();
  const from = values.get("from");
  const to = values.get("to");
  const maximum = values.get("maxPrice").trim();

  if (q) criteria.q = q;
  if (city) criteria.city = city;
  if (from) criteria.from = from;
  if (to) criteria.to = to;
  if (maximum) criteria.maxPriceCents = parseNairaToKobo(maximum);
  if (values.get("onlyAvailable")) criteria.onlyAvailable = true;

  return { criteria, sortBy: values.get("sort") || "date" };
}

export async function initializeHome(root = document.querySelector("#home-page")) {
  if (!root) return;
  observeRevealElements(root);
  const form = root.querySelector("#search-form");
  const results = root.querySelector("#event-results");
  const status = root.querySelector("#search-status");
  const hero = root.querySelector(".home-hero");
  const heroImage = root.querySelector(".home-hero-image");

  heroImage?.addEventListener("error", () => {
    hero.classList.add("home-hero--fallback");
    heroImage.remove();
  }, { once: true });
  if (heroImage?.dataset.src) {
    heroImage.src = heroImage.dataset.src;
  }

  async function refresh(criteria = {}, sortBy = "date") {
    status.textContent = "Loading events…";
    results.replaceChildren();
    try {
      const response = await listEvents(criteria, sortBy);
      if (response.events.length === 0) {
        status.textContent = "No events match those filters.";
        return;
      }
      results.append(...response.events.map(eventCard));
      observeRevealElements(results);
      status.textContent = `${response.events.length} event${response.events.length === 1 ? "" : "s"} found.`;
    } catch (error) {
      status.textContent = error.message || "Events could not be loaded.";
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      const { criteria, sortBy } = searchCriteria(form);
      void refresh(criteria, sortBy);
    } catch (error) {
      status.textContent = error.message;
    }
  });

  form.addEventListener("reset", () => {
    window.setTimeout(() => void refresh(), 0);
  });

  await refresh();
}

if (typeof document !== "undefined") {
  void initializeHome();
}
