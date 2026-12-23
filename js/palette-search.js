// Pure multi-source search aggregator for the Command Palette.
// Layering rule: never imports state.js so self-tests can import directly.

import { selectLens } from "./readiness.js";

const DEFAULT_LIMITS = {
  topics: 8,
  pbqs: 5,
  objectives: 5,
  glossary: 6,
};

function norm(s) {
  return String(s || "").trim().toLowerCase();
}

function rankText(text, q) {
  const t = norm(text);
  if (!t || !q) return 0;
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  const wordRe = new RegExp(`(?:^|[\\s(/.,:-])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  if (wordRe.test(t)) return 2;
  if (t.includes(q)) return 1;
  return 0;
}

function shortText(s, max = 100) {
  const clean = String(s || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function pbqTypeLabel(type) {
  switch (String(type || "").toLowerCase()) {
    case "order": return "Order";
    case "match": return "Match";
    case "triage": return "Triage";
    case "config": return "Config";
    default: return type ? String(type) : "Scenario";
  }
}

/**
 * Aggregate Command Palette results across Topics, PBQs, SY0-801 Objectives, and Glossary.
 * `topicHits` is already ranked/filtered by `searchTopics()`.
 */
export function queryPalette({
  query = "",
  topicHits = [],
  pbqs = [],
  lensPack = null,
  glossaryEntries = [],
  limitPerGroup = DEFAULT_LIMITS,
  resolveTopic = null,
  expandAbbr = null,
} = {}) {
  const q = norm(query);
  const expandedTerms = q.length >= 2 && typeof expandAbbr === "function"
    ? [...new Set((expandAbbr(q) || []).map(norm).filter((t) => t && t !== q))]
    : [];
  const scoreField = (text) => {
    const direct = rankText(text, q);
    if (direct > 0) return direct + 0.5;
    let best = 0;
    for (const term of expandedTerms) {
      const s = rankText(text, term);
      if (s > best) best = s;
    }
    return best;
  };
  const limits = { ...DEFAULT_LIMITS, ...(limitPerGroup || {}) };
  const groups = [];
  const flat = [];

  const pushGroup = (id, label, items) => {
    if (!items.length) return;
    const start = flat.length;
    const indexed = items.map((item, i) => ({ ...item, flatIndex: start + i }));
    groups.push({ id, label, items: indexed });
    flat.push(...indexed);
  };

  // 1. Topics (preserves existing searchTopics ranking and filter behavior)
  const topicItems = [];
  const topicCap = Math.max(0, limits.topics);
  for (let i = 0; i < (topicHits || []).length && topicItems.length < topicCap; i++) {
    const hit = topicHits[i];
    if (!hit?.id) continue;
    const meta = typeof resolveTopic === "function" ? resolveTopic(hit) : null;
    topicItems.push({
      kind: "topic",
      id: hit.id,
      title: meta?.title || hit.title || hit.id,
      subtitle: meta?.summary || hit.summary || "",
      badge: meta?.subjectTitle || hit.subjectTitle || "Topic",
      noteMatch: Boolean(hit.noteMatch),
      snippet: hit.snippet || null,
      alt: hit.alt || "",
      hitIndex: i,
    });
  }
  pushGroup("topics", "Topics", topicItems);

  // 2. PBQs
  const pbqCap = Math.max(0, limits.pbqs);
  const pbqList = Array.isArray(pbqs) ? pbqs : [];
  let pbqItems = [];
  if (pbqCap > 0 && pbqList.length) {
    if (!q) {
      pbqItems = pbqList.slice(0, Math.min(3, pbqCap)).map((s) => ({
        kind: "pbq",
        id: s.id,
        title: s.title || s.id,
        subtitle: [s.domain, pbqTypeLabel(s.type)].filter(Boolean).join(" · "),
        badge: "PBQ",
      }));
    } else {
      pbqItems = pbqList
        .map((s) => {
          const score = Math.max(
            scoreField(s.id) * 3,
            scoreField(s.title) * 4,
            scoreField(s.domain) * 2,
            scoreField(s.type) * 2,
            scoreField(s.prompt)
          );
          return { s, score };
        })
        .filter((row) => row.score > 0)
        .sort((a, b) => b.score - a.score || String(a.s.id).localeCompare(String(b.s.id)))
        .slice(0, pbqCap)
        .map(({ s }) => ({
          kind: "pbq",
          id: s.id,
          title: s.title || s.id,
          subtitle: [s.domain, pbqTypeLabel(s.type)].filter(Boolean).join(" · "),
          badge: "PBQ",
        }));
    }
  }
  pushGroup("pbqs", "PBQs", pbqItems);

  // 3. SY0-801 Objectives
  const objCap = Math.max(0, limits.objectives);
  const sy0801 = selectLens(lensPack?.lenses || [], "801");
  let objItems = [];
  if (objCap > 0 && sy0801 && q.length >= 1) {
    const scored = [];
    for (const domain of sy0801.domains || []) {
      for (const obj of domain.objectives || []) {
        const idScore = scoreField(obj.id) * 5;
        const titleScore = scoreField(obj.title) * 4;
        const domScore = scoreField(`${domain.id} ${domain.title}`) * 2;
        const score = Math.max(idScore, titleScore, domScore);
        if (score <= 0) continue;
        scored.push({ obj, domain, score });
      }
    }
    objItems = scored
      .sort((a, b) => b.score - a.score || String(a.obj.id).localeCompare(String(b.obj.id), undefined, { numeric: true }))
      .slice(0, objCap)
      .map(({ obj, domain }) => ({
        kind: "objective",
        id: obj.id,
        lensId: sy0801.id,
        title: `${obj.id} ${obj.title || obj.id}`,
        subtitle: `${domain.id} ${domain.title || ""}`.trim(),
        badge: "SY0-801",
      }));
  }
  pushGroup("objectives", "SY0-801 Objectives", objItems);

  // 4. Glossary terms
  const glossCap = Math.max(0, limits.glossary);
  const glossList = Array.isArray(glossaryEntries) ? glossaryEntries : [];
  let glossItems = [];
  if (glossCap > 0 && q.length >= 2 && glossList.length) {
    glossItems = glossList
      .map((entry) => {
        const firstDef = entry?.senses?.[0]?.def || entry?.def || "";
        const score = Math.max(
          rankText(entry.title, q) * 5,
          rankText(entry.expand, q) * 3,
          rankText(firstDef, q)
        );
        return { entry, firstDef, score };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || String(a.entry.title).localeCompare(String(b.entry.title)))
      .slice(0, glossCap)
      .map(({ entry, firstDef }) => ({
        kind: "glossary",
        id: entry.slug,
        title: entry.title || entry.slug,
        subtitle: shortText(entry.expand || firstDef, 100),
        badge: "Glossary",
      }));
  }
  pushGroup("glossary", "Glossary", glossItems);

  return { groups, flat };
}
