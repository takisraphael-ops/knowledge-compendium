// Small DOM and formatting helpers shared across UI modules (imports only state.js).

import { els, ui } from "./state.js";

export function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

export function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

export function openModal(html) {
  els.modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
  els.modal.hidden = false;
}

export function closeModal() {
  els.modal.hidden = true;
  els.modal.innerHTML = "";
}

export function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3400);
}

export function downloadText(filename, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
