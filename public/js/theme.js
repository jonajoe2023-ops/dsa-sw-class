const themeStorageKey = "allure-events-theme";
const root = document.documentElement;
const storedTheme = localStorage.getItem(themeStorageKey);

root.dataset.theme = storedTheme === "light" ? "light" : "dark";

function updateThemeButton(button) {
  const theme = root.dataset.theme;
  button.textContent = `${theme === "dark" ? "Dark" : "Light"} mode`;
  button.setAttribute("aria-pressed", String(theme === "dark"));
  button.setAttribute(
    "aria-label",
    `Switch to ${theme === "dark" ? "light" : "dark"} mode`,
  );
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-theme-toggle]").forEach(updateThemeButton);
});

document.addEventListener("click", (event) => {
  const button = event.target.closest?.("[data-theme-toggle]");
  if (!button) return;

  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = theme;
  localStorage.setItem(themeStorageKey, theme);
  updateThemeButton(button);
});
