import { THEME_KEY } from "./progress.js";
import { els } from "./state.js";

export function preferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* ignore */ }
  return "dark";
}

export function applyTheme(mode) {
  const dark = mode !== "light";
  const theme = dark ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (els.themeBtn) {
    els.themeBtn.textContent = dark ? "Light" : "Dark";
    els.themeBtn.setAttribute("aria-pressed", String(dark));
    els.themeBtn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", dark ? "#0B0E14" : "#F8FAFC");
  }
}
