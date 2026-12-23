// Shared test harness, fixtures and source readers for tools/selftest.mjs.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PASS_PCT } from "../js/progress.js";

export const root = dirname(dirname(fileURLToPath(import.meta.url)));

export async function readAppCss() {
  const html = await readFile(join(root, "index.html"), "utf8");
  const hrefs = [...html.matchAll(/<link\s+rel="stylesheet"\s+href="(css\/[^"]+)"/g)].map((m) => m[1]);
  const parts = [];
  for (const href of hrefs) parts.push(await readFile(join(root, href), "utf8"));
  return parts.join("");
}

export const appCss = await readAppCss();

let failed = 0;
export function check(name, cond) {
  if (!cond) {
    console.error("FAIL", name);
    failed += 1;
  } else {
    console.log("ok", name);
  }
}

export function getFailedCount() {
  return failed;
}

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

export function srsCard(over = {}) {
  return {
    ease: 2.5,
    interval: 1,
    reps: 1,
    lapses: 0,
    due: 10,
    last: 1000,
    lastGrade: "good",
    introducedOn: "2026-01-01",
    ...over,
  };
}

export function mockAttempt(over = {}) {
  const correct = over.correct ?? 8;
  const total = over.total ?? 10;
  return {
    id: over.id || "m-1",
    date: over.date || "2026-11-01T00:00:00.000Z",
    examVersion: over.examVersion || "801",
    length: over.length || total,
    total,
    correct,
    pct: Math.round((100 * correct) / total),
    passed: Math.round((100 * correct) / total) >= PASS_PCT,
    durationSec: over.durationSec ?? 90,
    domains: over.domains || [
      { id: "sy0-d1", label: "Concepts", correct: 4, total: 5, pct: 80 },
      { id: "sy0-d2", label: "Threats", correct: 1, total: 5, pct: 20 },
    ],
  };
}

export const MAIN_SPLIT_FILES = [
  "js/main.js",
  "js/state.js",
  "js/theme.js",
  "js/ui-kit.js",
  "js/derived.js",
  "js/map-view.js",
  "js/overview-view.js",
  "js/outline-view.js",
  "js/nav.js",
  "js/router.js",
  "js/search-ui.js",
  "js/glossary-view.js",
  "js/topic-panel.js",
  "js/personal-notes.js",
  "js/editor.js",
  "js/edits-overlay.js",
  "js/progress-io.js",
  "js/diagram-lightbox.js",
  "js/chrome.js",
  "js/unlock.js",
];

export async function readMainSources() {
  const parts = [];
  for (const rel of MAIN_SPLIT_FILES) {
    try { parts.push(await readFile(join(root, rel), "utf8")); } catch { /* not extracted yet */ }
  }
  return parts.join("\n");
}

export const allMainSrc = await readMainSources();
