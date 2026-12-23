// Inline diagram enlargement lightbox and keyboard focus trapping.

import { inertExplodedClone } from "./exploded.js";
import { $, ui } from "./state.js";

export function diagramHit(event) {
  if (event.button != null && event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (event.target.closest?.("a, summary, input, textarea, select, label")) return null;
  const zoom = event.target.closest?.(".kc-diagram-zoom");
  if (zoom) {
    const figure = zoom.closest("figure.kc-diagram");
    const plate = figure?.querySelector(".kc-diagram-plate") || zoom.closest(".kc-diagram-plate");
    return plate ? { plate, trigger: zoom } : null;
  }
  if (event.target.closest?.("button")) return null;
  if (event.target.closest?.("figure.kc-exploded [data-part]")) return null;
  const plate = event.target.closest?.(".kc-diagram-plate");
  if (!plate) return null;
  const figure = plate.closest("figure.kc-diagram");
  return { plate, trigger: figure?.querySelector(".kc-diagram-zoom") || plate };
}

export function isDiagramShown(el) {
  if (!el || typeof getComputedStyle !== "function") return false;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (!style) return false;
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  if (el instanceof HTMLElement && el.offsetParent === null) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") return false;
  }
  return true;
}

export function lightboxFocusables() {
  const root = $("diagram-lightbox");
  if (!root || root.hidden) return [];
  return [...root.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((el) => {
    if (el.hidden || el.disabled) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    return true;
  });
}

export function diagramSvg(plate) {
  const figure = plate?.closest?.("figure.kc-diagram") || plate;
  const scrolls = [...(figure?.querySelectorAll(".kc-diagram-scroll") || [])];
  for (const scroll of scrolls) {
    if (!isDiagramShown(scroll)) continue;
    const svg = [...scroll.querySelectorAll("svg")].find((node) => !node.closest(".kc-diagram-zoom") && isDiagramShown(node));
    if (svg) return svg;
  }
  const loose = [...(figure?.querySelectorAll("svg") || [])].filter((node) => !node.closest(".kc-diagram-zoom"));
  return loose.find((node) => isDiagramShown(node)) || null;
}

export function openDiagramLightbox(plate, trigger) {
  const svg = diagramSvg(plate);
  const box = $("diagram-lightbox");
  const body = $("diagram-lightbox-body");
  if (!svg || !box || !body) return;
  body.replaceChildren(inertExplodedClone(svg.cloneNode(true)));
  const caption = plate.closest("figure")?.querySelector("figcaption")?.textContent?.replace(/\s+/g, " ").trim();
  const title = $("diagram-lightbox-title");
  if (title) title.textContent = caption || "Diagram";
  ui.diagramReturnFocus = trigger instanceof HTMLElement ? trigger : document.activeElement;
  const app = $("app");
  const gate = $("gate");
  if (app) app.inert = true;
  if (gate) gate.inert = true;
  box.hidden = false;
  ($("diagram-lightbox-close") || box.querySelector("[data-diagram-close]"))?.focus();
}

export function closeDiagramLightbox() {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  box.hidden = true;
  $("diagram-lightbox-body")?.replaceChildren();
  const app = $("app");
  const gate = $("gate");
  if (app) app.inert = false;
  if (gate) gate.inert = false;
  const back = ui.diagramReturnFocus;
  ui.diagramReturnFocus = null;
  if (back instanceof HTMLElement && document.contains(back)) back.focus();
}

export function onDiagramClick(event) {
  const hit = diagramHit(event);
  if (!hit) return;
  event.preventDefault();
  openDiagramLightbox(hit.plate, hit.trigger);
}

export function onDiagramLightboxClick(event) {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  if (event.target === box || event.target.closest?.("[data-diagram-close]")) closeDiagramLightbox();
}

export function onDiagramLightboxKey(event) {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeDiagramLightbox();
    return;
  }
  if (event.key === "Enter" || event.key === " ") return;
  if (event.key === "Tab") {
    const items = lightboxFocusables();
    if (!items.length) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      last.focus();
    } else if (!event.shiftKey && (active === last || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      first.focus();
    }
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}
