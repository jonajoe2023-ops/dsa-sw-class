import { listEvents } from "../api.js";
import { el, formatPrice, parseNairaToKobo } from "../ui.js";

function eventCard(event) {
  const prices = event.tiers.map((tier) => tier.priceCents);
  const cheapest = prices.length > 0 ? Math.min(...prices) : null;
  const seatsLeft = event.tiers.reduce((total, tier) => total + tier.seatsLeft, 0);
  const details = el("div", { className: "event-card-details" }, [
    el("p", { className: "event-meta" }, `${event.city} · ${new Date(event.startsAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}`),
    el("h3", {}, event.title),
    el("p", { className: "muted" }, event.venue),
    el("p", { className: "event-price" }, cheapest === null ? "Price unavailable" : `From ${formatPrice(cheapest)}`),
    el("p", { className: seatsLeft === 0 ? "sold-out-label" : "muted" }, seatsLeft === 0 ? "Sold out" : `${seatsLeft} seats available`),
    el("a", { className: "button button-primary", href: `/event.html?id=${encodeURIComponent(event.id)}` }, "View event"),
  ]);
  return el("article", { className: "event-card" }, details);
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
  const form = root.querySelector("#search-form");
  const results = root.querySelector("#event-results");
  const status = root.querySelector("#search-status");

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
