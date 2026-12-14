let observer;
const observedElements = new WeakSet();

export function observeRevealElements(root = document) {
  if (
    typeof window === "undefined" ||
    typeof IntersectionObserver !== "function" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  observer ??= new IntersectionObserver((entries, currentObserver) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        currentObserver.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });

  const elements = [];
  if (root instanceof Element && root.matches("[data-reveal]")) {
    elements.push(root);
  }
  elements.push(...root.querySelectorAll("[data-reveal]"));
  if (elements.length === 0) return;

  document.documentElement.classList.add("reveal-enabled");
  for (const element of elements) {
    if (observedElements.has(element)) continue;
    observedElements.add(element);
    observer.observe(element);
  }
}
