const currencyFormatter = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }

    if (key.startsWith("on") && typeof value === "function") {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "htmlFor") {
      element.htmlFor = value;
    } else if (key === "className") {
      element.className = value;
    } else if (key.startsWith("aria-") || key.startsWith("data-")) {
      element.setAttribute(key, String(value));
    } else if (key in element) {
      element[key] = value;
    } else {
      element.setAttribute(key, String(value));
    }
  }

  const append = (child) => {
    if (Array.isArray(child)) {
      child.forEach(append);
    } else if (child instanceof Node) {
      element.append(child);
    } else if (child !== undefined && child !== null && child !== false) {
      element.append(document.createTextNode(String(child)));
    }
  };
  append(children);

  return element;
}

export function formatPrice(priceKobo) {
  if (!Number.isSafeInteger(priceKobo) || priceKobo < 0) {
    throw new TypeError("Price must be a non-negative whole number of kobo");
  }
  return currencyFormatter.format(priceKobo / 100);
}

export function parseNairaToKobo(value) {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) {
    throw new TypeError("Enter a non-negative price with at most two decimals");
  }

  const [nairaText, koboText = ""] = value.trim().split(".");
  const naira = Number(nairaText);
  const kobo = Number(koboText.padEnd(2, "0"));
  const amount = naira * 100 + kobo;
  if (!Number.isSafeInteger(amount)) {
    throw new TypeError("Price is too large");
  }
  return amount;
}
