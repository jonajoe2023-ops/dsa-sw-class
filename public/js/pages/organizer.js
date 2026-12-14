import {
  addTicketTier,
  createEvent,
  getCurrentUser,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent,
  updateEvent,
} from "../api.js";
import { el, formatPrice, parseNairaToKobo } from "../ui.js";
import { getSession, getToken, redirectToLogin } from "../session.js";
import { observeRevealElements } from "../reveal.js";

function localDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localTime.toISOString().slice(0, 16);
}

function apiDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError("Choose a valid event date and time.");
  }
  return date.toISOString();
}

function eventEditor(event, onEdit) {
  return el("button", {
    className: "button button-secondary",
    type: "button",
    onclick: () => onEdit(event),
  }, "Edit details");
}

function ticketTierForm(event, onAddTier) {
  const prefix = `tier-${event.id}`;
  const form = el("form", { className: "tier-editor-form" });
  const name = el("input", {
    id: `${prefix}-name`,
    name: "name",
    type: "text",
    required: true,
  });
  const price = el("input", {
    id: `${prefix}-price`,
    name: "price",
    type: "number",
    min: "0.01",
    step: "0.01",
    inputMode: "decimal",
    required: true,
  });
  const capacity = el("input", {
    id: `${prefix}-capacity`,
    name: "capacity",
    type: "number",
    min: "1",
    step: "1",
    required: true,
  });
  const feedback = el("p", { className: "form-error", role: "status" });

  form.append(
    el("div", { className: "field" }, [
      el("label", { htmlFor: name.id }, "Ticket tier name"),
      name,
    ]),
    el("div", { className: "field" }, [
      el("label", { htmlFor: price.id }, "Price (₦)"),
      price,
    ]),
    el("div", { className: "field" }, [
      el("label", { htmlFor: capacity.id }, "Capacity"),
      capacity,
    ]),
    feedback,
    el("button", { className: "button button-secondary", type: "submit" }, "Add tier"),
  );

  form.addEventListener("submit", async (eventSubmit) => {
    eventSubmit.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    feedback.textContent = "Adding ticket tier…";
    try {
      const priceCents = parseNairaToKobo(price.value);
      const tierCapacity = Number(capacity.value);
      if (!Number.isSafeInteger(tierCapacity) || tierCapacity < 1) {
        throw new TypeError("Capacity must be a positive whole number.");
      }
      await onAddTier(event.id, {
        name: name.value.trim(),
        priceCents,
        capacity: tierCapacity,
      });
    } catch (error) {
      feedback.textContent = error.message || "Ticket tier could not be added.";
      submit.disabled = false;
    }
  });
  return form;
}

function eventCard(event, { onEdit, onAddTier, onChangeStatus }) {
  const tiers = event.tiers.map((tier) =>
    el("li", {}, `${tier.name} · ${formatPrice(tier.priceCents)} · ${tier.seatsLeft} of ${tier.capacity} seats left`),
  );
  const canPublish = event.tiers.length > 0;
  const statusButton = event.status === "published"
    ? el("button", {
        className: "button button-secondary",
        type: "button",
        onclick: () => void onChangeStatus(event.id, "unpublish"),
      }, "Unpublish")
    : el("button", {
        className: "button button-primary",
        type: "button",
        disabled: !canPublish,
        onclick: () => void onChangeStatus(event.id, "publish"),
      }, "Publish");

  return el("article", { className: "organizer-event-card", "data-reveal": true }, [
    el("div", { className: "booking-card-heading" }, [
      el("h2", {}, event.title),
      el("span", { className: `booking-status booking-status-${event.status}` }, event.status),
    ]),
    el("p", { className: "event-category" }, event.category || "Category not provided"),
    event.description
      ? el("p", { className: "muted event-description" }, event.description)
      : el("p", { className: "muted event-description" }, "No description provided."),
    el("p", { className: "muted" }, `${event.city} · ${event.venue}`),
    el("p", {}, new Date(event.startsAt).toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    })),
    el("div", { className: "tier-list-heading" }, [
      el("h3", {}, "Ticket tiers"),
      el("ul", { className: "ticket-tier-list" }, tiers.length > 0 ? tiers : [el("li", {}, "No ticket tiers yet.")]),
    ]),
    !canPublish && event.status !== "published"
      ? el("p", { className: "muted" }, "Add at least one tier before publishing.")
      : null,
    el("div", { className: "filter-actions" }, [
      eventEditor(event, onEdit),
      statusButton,
    ]),
    el("details", {}, [
      el("summary", {}, "Add a ticket tier"),
      ticketTierForm(event, onAddTier),
    ]),
  ]);
}

export async function initializeOrganizer(root = document.querySelector("#organizer-page")) {
  if (!root) return;
  observeRevealElements(root);
  const status = root.querySelector("#organizer-status");
  const eventList = root.querySelector("#organizer-events");
  const form = root.querySelector("#event-form");
  const formStatus = root.querySelector("#event-form-status");
  const editingId = root.querySelector("#editing-event-id");
  const saveButton = root.querySelector("#save-event");
  const cancelEdit = root.querySelector("#cancel-edit");
  const cachedSession = getSession();

  if (!getToken() || !cachedSession) {
    status.replaceChildren(
      "Sign in with an organizer account to manage events. ",
      el("a", { href: "/login.html?returnTo=%2Forganizer.html" }, "Sign in"),
    );
    form.hidden = true;
    return;
  }
  if (cachedSession.user.role !== "organizer") {
    status.textContent = "This dashboard is available to organizer accounts only.";
    form.hidden = true;
    return;
  }

  async function refreshEvents(message) {
    status.textContent = "Loading your events…";
    try {
      const { events } = await listOrganizerEvents();
      eventList.replaceChildren(
        ...events.map((event) =>
          eventCard(event, {
            onEdit: beginEdit,
            onAddTier,
            onChangeStatus,
          }),
        ),
      );
      observeRevealElements(eventList);
      status.textContent = message ?? (
        events.length === 0
          ? "You have not created any events yet."
          : `${events.length} event${events.length === 1 ? "" : "s"} found.`
      );
    } catch (error) {
      status.textContent = error.message || "Your events could not be loaded.";
      if (error.code === "UNAUTHENTICATED") redirectToLogin();
    }
  }

  function beginEdit(event) {
    editingId.value = event.id;
    form.elements.title.value = event.title;
    form.elements.city.value = event.city;
    form.elements.venue.value = event.venue;
    form.elements.category.value = event.category ?? "";
    form.elements.description.value = event.description ?? "";
    form.elements.coverImageUrl.value = event.coverImageUrl ?? "";
    form.elements.startsAt.value = localDateTime(event.startsAt);
    root.querySelector("#event-form-heading").textContent = "Edit event details";
    saveButton.textContent = "Save changes";
    cancelEdit.hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetEditor() {
    form.reset();
    editingId.value = "";
    root.querySelector("#event-form-heading").textContent = "Create an event";
    saveButton.textContent = "Create draft event";
    cancelEdit.hidden = true;
    formStatus.textContent = "";
  }

  async function onAddTier(eventId, input) {
    await addTicketTier(eventId, input);
    await refreshEvents("Ticket tier added.");
  }

  async function onChangeStatus(eventId, action) {
    status.textContent = action === "publish" ? "Publishing event…" : "Unpublishing event…";
    try {
      if (action === "publish") await publishEvent(eventId);
      else await unpublishEvent(eventId);
      await refreshEvents(action === "publish" ? "Event published." : "Event unpublished.");
    } catch (error) {
      status.textContent = error.message || "Event status could not be changed.";
    }
  }

  form.addEventListener("submit", async (eventSubmit) => {
    eventSubmit.preventDefault();
    const values = new FormData(form);
    saveButton.disabled = true;
    formStatus.textContent = editingId.value ? "Saving event details…" : "Creating draft event…";
    try {
      const input = {
        title: values.get("title").trim(),
        city: values.get("city").trim(),
        venue: values.get("venue").trim(),
        category: values.get("category").trim(),
        description: values.get("description").trim(),
        coverImageUrl: values.get("coverImageUrl").trim(),
        startsAt: apiDateTime(values.get("startsAt")),
      };
      if (editingId.value) {
        await updateEvent(editingId.value, input);
        resetEditor();
        await refreshEvents("Event details updated.");
      } else {
        await createEvent(input);
        resetEditor();
        await refreshEvents("Draft event created.");
      }
    } catch (error) {
      formStatus.textContent = error.message || "Event could not be saved.";
    } finally {
      saveButton.disabled = false;
    }
  });

  cancelEdit.addEventListener("click", resetEditor);

  try {
    const { user } = await getCurrentUser();
    if (user.role !== "organizer") {
      status.textContent = "This dashboard is available to organizer accounts only.";
      form.hidden = true;
      return;
    }
  } catch (error) {
    status.textContent = error.message || "Your account could not be verified.";
    form.hidden = true;
    if (error.code === "UNAUTHENTICATED") redirectToLogin();
    return;
  }

  await refreshEvents();
}

if (typeof document !== "undefined") {
  void initializeOrganizer();
}
