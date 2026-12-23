// Pure, DOM-free study progress, mastery, and outline filter helpers.
// Layering rule: never imports state.js so self-tests can import directly.

import {
  collectTermsForNode,
  keyPointsCardId,
  keyPointsOf,
  parsePracticePairs,
  practiceCardId,
  termCardId,
} from "./cards.js";
import { ancestorIds, subtreeIds } from "./model.js";
import { classifyCard, selectLens, statusForNode } from "./readiness.js";
import { statsForCards } from "./schedule.js";

const CARD_WEIGHT = {
  unseen: 0,
  learning: 55,
  lapsed: 30,
  mature: 100,
};

/** Return card-id stubs for a single topic node (matches topic-panel.js). */
export function cardsForNode(node) {
  if (!node?.id) return [];
  const cards = [];
  if (keyPointsOf(node).length) cards.push({ id: keyPointsCardId(node.id) });
  const practice = parsePracticePairs(node.expanded || "");
  for (const item of practice.items || []) cards.push({ id: practiceCardId(node.id, item.n) });
  for (const term of collectTermsForNode(node)) cards.push({ id: termCardId(node.id, term.slug) });
  return cards;
}

/**
 * Compute aggregate mastery across a subject subtree.
 * `pct` blends unseen/learning/lapsed/mature across all cards (matching readiness.js weights).
 * `maturePct` is strictly mature / total.
 */
export function subjectMastery(index, subjectRootId, records = {}, now = Date.now()) {
  if (!index || !subjectRootId || !index.byId.has(subjectRootId)) {
    return { total: 0, reviewed: 0, mature: 0, due: 0, pct: 0, maturePct: 0 };
  }
  const ids = subtreeIds(index, subjectRootId);
  const cards = [];
  const seen = new Set();
  for (const id of ids) {
    const node = index.byId.get(id);
    if (!node) continue;
    for (const card of cardsForNode(node)) {
      if (!card.id || seen.has(card.id)) continue;
      seen.add(card.id);
      cards.push(card);
    }
  }
  const total = cards.length;
  if (!total) return { total: 0, reviewed: 0, mature: 0, due: 0, pct: 0, maturePct: 0 };
  const safeRecords = records && typeof records === "object" ? records : {};
  const stats = statsForCards({ cards: safeRecords }, cards, now);
  let sum = 0;
  for (const card of cards) {
    const kind = classifyCard(safeRecords[card.id] || null);
    sum += CARD_WEIGHT[kind] ?? 0;
  }
  return {
    total,
    reviewed: stats.reviewed,
    mature: stats.mastered,
    due: stats.due,
    pct: Math.round(sum / total),
    maturePct: Math.round((100 * stats.mastered) / total),
  };
}

/** Map each node ID in a subtree to its rolled-up mastery status. */
export function nodeMasteryMap(index, rootId, records = {}, now = Date.now()) {
  const out = new Map();
  if (!index || !rootId || !index.byId.has(rootId)) return out;
  const safeRecords = records && typeof records === "object" ? records : {};
  for (const id of subtreeIds(index, rootId)) {
    const node = index.byId.get(id);
    if (!node) continue;
    const cards = cardsForNode(node);
    if (!cards.length) {
      out.set(id, "unseen");
      continue;
    }
    const recs = cards.map((card) => safeRecords[card.id] || null);
    const { status } = statusForNode(recs, now);
    out.set(id, status || "unseen");
  }
  return out;
}

/**
 * Filter a subject outline to IDs in `matchSet`, keeping ancestor folders up to `rootId`.
 * Returns `{ keep, matchedCount }`; `keep` is empty when `matchedCount === 0`.
 */
export function filterOutlineIds(index, rootId, matchSet) {
  const keep = new Set();
  if (!index || !rootId || !index.byId.has(rootId) || !matchSet || !matchSet.size) {
    return { keep, matchedCount: 0 };
  }
  const sub = subtreeIds(index, rootId);
  let matchedCount = 0;
  for (const id of sub) {
    if (id === rootId || !matchSet.has(id)) continue;
    matchedCount += 1;
    keep.add(id);
    for (const anc of ancestorIds(index, id)) {
      keep.add(anc);
      if (anc === rootId) break;
    }
  }
  if (matchedCount > 0) keep.add(rootId);
  return { keep, matchedCount };
}

/** Extract the SY0-801 lens and the Set of all node IDs mapped across its objectives. */
export function sy0801NodeSet(lensPack) {
  const lens = selectLens(lensPack?.lenses || [], "801");
  const nodeIds = new Set();
  for (const domain of lens?.domains || []) {
    for (const obj of domain.objectives || []) {
      for (const id of obj.nodeIds || []) {
        if (id) nodeIds.add(String(id));
      }
    }
  }
  return { lens, nodeIds };
}
