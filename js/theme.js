import { THEME_KEY } from "./progress.js";
import { els } from "./state.js";

export function preferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* ignore */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(mode) {
  const dark = mode === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (els.themeBtn) {
    els.themeBtn.textContent = dark ? "Light" : "Dark";
    els.themeBtn.setAttribute("aria-pressed", String(dark));
  }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", dark ? "#14191f" : "#f3f1ec");
  }
}
