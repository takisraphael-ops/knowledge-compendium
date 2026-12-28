/**
 * Scenario MCQ bank loader, session builder, shuffler, grader, and local history store.
 * Pure module: imports only ./crypto.js (never state.js or DOM modules) so self-tests
 * can import it directly. Supports future exam tracks (e.g. cs0-003) via `exams[]`.
 */
import { decryptJson } from "./crypto.js";

export const MCQ_FILE = "mcqs.enc.json";
export const MCQ_AAD = "mcqs";
export const EXAM_STORAGE_KEY = "kc.exam.v1";
export const PASS_SCALED = 750;
export const MIN_SCALED = 100;
export const MAX_SCALED = 900;

export const TRAP_TYPES = [
  "Order of Operations",
  "Best vs Valid",
  "Concept Look-Alike",
  "Evidence / Log Reading",
  "Constraint / Cost",
];

export const SY0_801_DOMAINS = [
  { id: "1.0", title: "General Security Concepts", weight: 16 },
  { id: "2.0", title: "Threats, Vulnerabilities, and Attacks", weight: 24 },
  { id: "3.0", title: "Security Architecture", weight: 19 },
  { id: "4.0", title: "Security Operations", weight: 27 },
  { id: "5.0", title: "Security Program Management and Oversight", weight: 14 },
];

export const EXAM_TRACKS = [
  { id: "sy0-801", label: "SY0-801", title: "CompTIA Security+ (SY0-801)", domains: SY0_801_DOMAINS },
  {
    id: "physics",
    label: "Physics",
    title: "Applied Physics & Mechanics",
    domains: [
      { id: "1.0", title: "Mechanics & Oscillations", weight: 25 },
      { id: "2.0", title: "Thermodynamics & Heat Transfer", weight: 25 },
      { id: "3.0", title: "Waves, Acoustics & Optics", weight: 25 },
      { id: "4.0", title: "Fluid Mechanics & Power", weight: 25 },
    ],
  },
  {
    id: "ai",
    label: "AI & ML",
    title: "AI & Machine Learning",
    domains: [
      { id: "1.0", title: "ML Foundations & Embeddings", weight: 20 },
      { id: "2.0", title: "Practical AI Workflows", weight: 20 },
      { id: "3.0", title: "Transformers & Alignment", weight: 20 },
      { id: "4.0", title: "Inference, GPU & Quantisation", weight: 20 },
      { id: "5.0", title: "RAG, Agents, Evals & Security", weight: 20 },
    ],
  },
  {
    id: "chemistry",
    label: "Chemistry",
    title: "Chemistry & Materials Science",
    domains: [
      { id: "1.0", title: "Bonding, IMF & Stoichiometry", weight: 25 },
      { id: "2.0", title: "Energetics, Kinetics & pH", weight: 25 },
      { id: "3.0", title: "Electrochemistry & Batteries", weight: 25 },
      { id: "4.0", title: "Semiconductors & Materials", weight: 25 },
    ],
  },
  {
    id: "electrical",
    label: "Electrical",
    title: "Electrical Science & Circuit Theory",
    domains: [
      { id: "1.0", title: "DC Circuits & Core Quantities", weight: 25 },
      { id: "2.0", title: "AC Theory, Three-Phase & Machines", weight: 25 },
      { id: "3.0", title: "UK Power, Earthing & Cable Sizing", weight: 25 },
      { id: "4.0", title: "Power Electronics & Fault Diagnostics", weight: 25 },
    ],
  },
];

export function examTrackMeta(exam) {
  const tag = normalizeExamTag(exam) || "sy0-801";
  return EXAM_TRACKS.find((t) => t.id === tag) || EXAM_TRACKS[0];
}

export function examDomainsFor(exam) {
  return examTrackMeta(exam).domains;
}

export const EXAM_PRESETS = [
  { id: "sprint-15", label: "15Q Sprint", count: 15, minutes: 15 },
  { id: "full-50", label: "Full Bank", count: 50, minutes: 50 },
];

const ID_RE = /^[a-zA-Z0-9:_./-]+$/;
const DATA_BASE = new URL("../data/", import.meta.url);
const TRAP_SET = new Set(TRAP_TYPES);

let cached = null;
let pending = null;
let generation = 0;

function emptyPack(missing = false) {
  return { version: 1, questions: [], missing: Boolean(missing) };
}

export function clearMcqCache() {
  generation += 1;
  cached = null;
  pending = null;
}

/**
 * Fetch and decrypt data/mcqs.enc.json once per unlock session.
 * A 404, bad JSON, or wrong AAD yields an empty pack silently.
 */
export async function loadMcqPack(key, deps = {}) {
  if (cached) return cached;
  if (pending) return pending;
  const gen = generation;
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const decrypt = deps.decrypt || decryptJson;
  pending = (async () => {
    try {
      if (!key || typeof fetchImpl !== "function") return emptyPack(true);
      const res = await fetchImpl(new URL(MCQ_FILE, DATA_BASE), { cache: "no-cache" });
      if (!res || !res.ok) return emptyPack(true);
      let payload;
      try {
        payload = await res.json();
      } catch {
        return emptyPack(true);
      }
      if (!payload || typeof payload !== "object") return emptyPack(true);
      const data = await decrypt(key, payload, MCQ_AAD);
      return normalizeMcqPack(data);
    } catch {
      return emptyPack(true);
    }
  })().then((pack) => {
    if (gen === generation) cached = pack;
    if (gen === generation) pending = null;
    return pack;
  });
  return pending;
}

const FORBIDDEN_IDS = new Set(["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString"]);

function asId(v, max = 120) {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (!s || s.length > max || !ID_RE.test(s) || FORBIDDEN_IDS.has(s)) return "";
  return s;
}

function cleanText(v, max = 4000) {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

/** Normalize exam tags (e.g. "SY0-801", "801" -> "sy0-801"; preserves future "cs0-003"). */
export function normalizeExamTag(raw) {
  const s = String(raw ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  if (s === "801" || s === "sy0801" || s === "sy0-801") return "sy0-801";
  if (s === "701" || s === "sy0701" || s === "sy0-701") return "sy0-701";
  if (s === "003" || s === "cs0003" || s === "cs0-003") return "cs0-003";
  return ID_RE.test(s) ? s.slice(0, 40) : "";
}

/** Canonical domain code: "1.0" ... "5.0". */
export function normalizeDomain(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const m = s.match(/^(?:domain\s*|sy0-d|d)?([1-5])(?:\.0)?(?:\b|$)/i);
  return m ? `${m[1]}.0` : "";
}

export function normalizeQuestion(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = asId(raw.id, 80);
  if (!id) return null;
  const domain = normalizeDomain(raw.domain);
  const objective = asId(raw.objective, 40);
  const stem = cleanText(raw.stem, 4000);
  if (!domain || !objective || !stem) return null;

  const examsRaw = Array.isArray(raw.exams) ? raw.exams : raw.exam ? [raw.exam] : [];
  const exams = [];
  const seenExams = new Set();
  for (const item of examsRaw) {
    const tag = normalizeExamTag(item);
    if (!tag || seenExams.has(tag)) continue;
    seenExams.add(tag);
    exams.push(tag);
  }
  if (!exams.length) return null;

  const nodeIds = [];
  const seenNodes = new Set();
  for (const item of Array.isArray(raw.nodeIds) ? raw.nodeIds : []) {
    const nid = asId(item, 80);
    if (!nid || seenNodes.has(nid)) continue;
    seenNodes.add(nid);
    nodeIds.push(nid);
    if (nodeIds.length >= 6) break;
  }

  const trapType = TRAP_SET.has(raw.trapType) ? raw.trapType : "Best vs Valid";
  const options = Array.isArray(raw.options) ? raw.options.map((o) => cleanText(o, 800)) : [];
  const rationales = Array.isArray(raw.rationales) ? raw.rationales.map((r) => cleanText(r, 1200)) : [];
  const answer = Number(raw.answer);
  if (options.length !== 4 || options.some((o) => !o)) return null;
  if (rationales.length !== 4 || rationales.some((r) => !r)) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer > 3) return null;

  return { id, exams, domain, objective, nodeIds, trapType, stem, options, answer, rationales };
}

export function normalizeMcqPack(raw) {
  const pack = emptyPack(false);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return pack;
  const list = Array.isArray(raw.questions) ? raw.questions : [];
  const seen = new Set();
  for (const item of list) {
    const q = normalizeQuestion(item);
    if (!q || seen.has(q.id)) continue;
    seen.add(q.id);
    pack.questions.push(q);
  }
  return pack;
}

/** Deterministic PRNG (Mulberry32) when seed is provided, else Math.random. */
export function makeRng(seed) {
  if (seed == null || !Number.isFinite(Number(seed))) return () => Math.random();
  let t = Number(seed) >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWith(list, rng = Math.random) {
  const copy = (list || []).slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/** Shuffle a question's 4 options and map the correct index & rationales cleanly. */
export function shuffleQuestionOptions(question, rng = Math.random) {
  const order = shuffleWith([0, 1, 2, 3], rng);
  return {
    order,
    options: order.map((origIdx) => question.options[origIdx]),
    rationales: order.map((origIdx) => question.rationales[origIdx]),
    correctPos: order.indexOf(question.answer),
  };
}

/** Filter questions by exam tag, domain, objective, and/or currently missed status. */
export function filterQuestions(questions, {
  exam = "sy0-801",
  domain = "all",
  objective = "",
  missedOnly = false,
  stats = null,
} = {}) {
  const wantExam = normalizeExamTag(exam) || "sy0-801";
  const wantDomain = domain && domain !== "all" ? normalizeDomain(domain) : "";
  const wantObj = String(objective || "").trim();
  const missedSet = missedOnly ? new Set(missedQuestionIds(stats)) : null;
  return (Array.isArray(questions) ? questions : []).filter((q) => {
    if (!q?.exams?.includes(wantExam)) return false;
    if (wantDomain && q.domain !== wantDomain) return false;
    if (wantObj && q.objective !== wantObj) return false;
    if (missedSet && !missedSet.has(q.id)) return false;
    return true;
  });
}

/**
 * Sample up to `count` questions weighted proportionally by domain weight
 * using largest-remainder allocation with shortfall redistribution.
 */
export function weightedSample(questions, count, domains = SY0_801_DOMAINS, rng = Math.random) {
  const pool = Array.isArray(questions) ? questions : [];
  const target = Math.max(0, Math.min(pool.length, Math.floor(Number(count) || 0)));
  if (!target) return [];
  if (target >= pool.length) return shuffleWith(pool, rng);

  const buckets = new Map();
  for (const d of domains) buckets.set(d.id, []);
  const extras = [];
  for (const q of pool) {
    if (buckets.has(q.domain)) buckets.get(q.domain).push(q);
    else extras.push(q);
  }
  for (const [id, list] of buckets) buckets.set(id, shuffleWith(list, rng));

  const activeDomains = domains.filter((d) => (buckets.get(d.id) || []).length > 0);
  const weightSum = activeDomains.reduce((sum, d) => sum + (Number(d.weight) || 0), 0);
  if (!activeDomains.length || weightSum <= 0) return shuffleWith(pool, rng).slice(0, target);

  const alloc = activeDomains.map((d) => {
    const exact = (target * (Number(d.weight) || 0)) / weightSum;
    const base = Math.min(buckets.get(d.id).length, Math.floor(exact));
    return { id: d.id, take: base, rem: exact - Math.floor(exact), cap: buckets.get(d.id).length };
  });
  let used = alloc.reduce((s, a) => s + a.take, 0);

  // Distribute remainder slots to highest fractional remainders with spare capacity.
  const byRem = alloc.slice().sort((a, b) => b.rem - a.rem || a.id.localeCompare(b.id));
  let guard = 0;
  while (used < target && guard < target * 4) {
    let added = false;
    for (const slot of byRem) {
      if (used >= target) break;
      if (slot.take < slot.cap) {
        slot.take += 1;
        used += 1;
        added = true;
      }
    }
    if (!added) break;
    guard += 1;
  }

  const picked = [];
  for (const slot of alloc) picked.push(...buckets.get(slot.id).slice(0, slot.take));
  if (picked.length < target && extras.length) {
    picked.push(...shuffleWith(extras, rng).slice(0, target - picked.length));
  }
  return shuffleWith(picked, rng);
}

/** Build a Coach or Timed MCQ session with per-session shuffled option order. */
export function buildExamSession(questions, {
  mode = "coach",
  exam = "sy0-801",
  domain = "all",
  objective = "",
  missedOnly = false,
  stats = null,
  count = 0,
  minutes = 0,
  label = "",
  presetId = "",
  domains = null,
  seed = null,
  now = Date.now(),
} = {}) {
  const rng = makeRng(seed);
  const activeDomains = Array.isArray(domains) && domains.length ? domains : examDomainsFor(exam);
  const filtered = filterQuestions(questions, { exam, domain, objective, missedOnly, stats });
  const wanted = count > 0 ? Math.min(count, filtered.length) : filtered.length;
  const chosen = (mode === "timed" && domain === "all" && !missedOnly && !objective)
    ? weightedSample(filtered, wanted, activeDomains, rng)
    : shuffleWith(filtered, rng).slice(0, wanted);

  const items = chosen.map((q) => {
    const shuf = shuffleQuestionOptions(q, rng);
    return {
      question: q,
      order: shuf.order,
      correctPos: shuf.correctPos,
      pickedPos: null,
      locked: false,
      flagged: false,
      struck: [],
      noteLogged: false,
    };
  });

  const durMin = mode === "timed" ? (minutes > 0 ? minutes : items.length) : 0;
  return {
    id: `exam-${now}-${Math.floor(rng() * 100000)}`,
    mode: mode === "timed" ? "timed" : "coach",
    exam: normalizeExamTag(exam) || "sy0-801",
    domain: domain || "all",
    objective: objective || "",
    missedOnly: Boolean(missedOnly),
    presetId: presetId || "",
    label: label || (mode === "timed" ? `${items.length}Q Timed Exam` : "Coach Mode"),
    items,
    cursor: 0,
    startedAt: now,
    endsAt: mode === "timed" ? now + durMin * 60 * 1000 : 0,
    minutes: durMin,
    finishedAt: 0,
    endedBecause: null,
    confirmSubmit: false,
    saved: false,
  };
}

/** Estimate CompTIA scaled score (100–900, pass >= 750). */
export function estimateScaledScore(correct, total) {
  const t = Number(total) || 0;
  if (t <= 0) return MIN_SCALED;
  const c = Math.max(0, Math.min(t, Number(correct) || 0));
  return Math.max(MIN_SCALED, Math.min(MAX_SCALED, Math.round(MIN_SCALED + (800 * c) / t)));
}

/** Return the original option index (0-3) for a displayed position (0-3). */
export function originalOptionIndex(item, displayPos) {
  if (!item || !Array.isArray(item.order) || displayPos == null) return -1;
  const idx = item.order[displayPos];
  return Number.isInteger(idx) ? idx : -1;
}

/** Grade a completed (or in-progress) exam session. */
export function gradeExamSession(session, domains = null) {
  const activeDomains = Array.isArray(domains) && domains.length ? domains : examDomainsFor(session?.exam);
  const items = Array.isArray(session?.items) ? session.items : [];
  const total = items.length;
  let correct = 0;
  let incorrect = 0;
  let unanswered = 0;
  let flagged = 0;

  const domainMap = new Map();
  for (const d of activeDomains) domainMap.set(d.id, { id: d.id, title: d.title, weight: d.weight, correct: 0, total: 0, pct: 0 });
  const trapMap = new Map();
  for (const t of TRAP_TYPES) trapMap.set(t, { trapType: t, total: 0, missed: 0, missPct: 0 });

  const reviewItems = items.map((item, idx) => {
    const q = item.question;
    const isAnswered = item.pickedPos != null && Number.isInteger(item.pickedPos);
    const isCorrect = isAnswered && item.pickedPos === item.correctPos;
    if (isCorrect) correct += 1;
    else if (isAnswered) incorrect += 1;
    else unanswered += 1;
    if (item.flagged) flagged += 1;

    if (domainMap.has(q.domain)) {
      const dr = domainMap.get(q.domain);
      dr.total += 1;
      if (isCorrect) dr.correct += 1;
    }
    if (!trapMap.has(q.trapType)) trapMap.set(q.trapType, { trapType: q.trapType, total: 0, missed: 0, missPct: 0 });
    const tr = trapMap.get(q.trapType);
    tr.total += 1;
    if (!isCorrect) tr.missed += 1;

    return {
      index: idx,
      item,
      isAnswered,
      isCorrect,
      isFlagged: Boolean(item.flagged),
      pickedOrig: originalOptionIndex(item, item.pickedPos),
    };
  });

  const byDomain = [...domainMap.values()]
    .filter((d) => d.total > 0)
    .map((d) => ({ ...d, pct: Math.round((100 * d.correct) / d.total) }));

  const byTrap = [...trapMap.values()]
    .filter((t) => t.total > 0)
    .map((t) => ({ ...t, missPct: Math.round((100 * t.missed) / t.total) }))
    .sort((a, b) => b.missed - a.missed || b.missPct - a.missPct || a.trapType.localeCompare(b.trapType));

  const topTrap = byTrap.find((t) => t.missed > 0) || null;
  const rawPct = total ? Math.round((100 * correct) / total) : 0;
  const scaled = estimateScaledScore(correct, total);
  return {
    total,
    correct,
    incorrect,
    unanswered,
    missed: incorrect + unanswered,
    flagged,
    rawPct,
    scaled,
    passed: total > 0 && scaled >= PASS_SCALED,
    byDomain,
    byTrap,
    topTrap,
    reviewItems,
  };
}

// --- Lightweight localStorage persistence (kc.exam.v1) ---

export function emptyExamStore() {
  return { version: 1, stats: {}, history: [] };
}

function sanitizeStats(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, rec] of Object.entries(raw)) {
    if (!asId(id, 80) || !rec || typeof rec !== "object") continue;
    const attempts = Math.max(0, Math.floor(Number(rec.attempts) || 0));
    const misses = Math.max(0, Math.floor(Number(rec.misses) || 0));
    const correct = Math.max(0, Math.floor(Number(rec.correct) || 0));
    const streak = Math.max(0, Math.floor(Number(rec.streak) || 0));
    const lastCorrect = typeof rec.lastCorrect === "boolean" ? rec.lastCorrect : null;
    const updatedAt = Math.max(0, Math.floor(Number(rec.updatedAt) || 0));
    out[id] = { attempts, correct, misses, streak, lastCorrect, updatedAt };
  }
  return out;
}

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const total = Math.max(0, Math.floor(Number(row.total) || 0));
    if (!total) continue;
    const correct = Math.max(0, Math.min(total, Math.floor(Number(row.correct) || 0)));
    const rawPct = Math.max(0, Math.min(100, Math.round(Number(row.rawPct) || 0)));
    const scaled = Math.max(MIN_SCALED, Math.min(MAX_SCALED, Math.round(Number(row.scaled) || MIN_SCALED)));
    out.push({
      id: cleanText(row.id, 80) || `att-${out.length}`,
      date: cleanText(row.date, 40),
      exam: normalizeExamTag(row.exam) || "sy0-801",
      label: cleanText(row.label, 80) || "Timed Exam",
      total,
      correct,
      rawPct,
      scaled,
      passed: Boolean(row.passed),
      durationSec: Math.max(0, Math.round(Number(row.durationSec) || 0)),
      topTrap: cleanText(row.topTrap, 60),
    });
    if (out.length >= 40) break;
  }
  return out;
}

export function sanitizeExamStore(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyExamStore();
  return {
    version: 1,
    stats: sanitizeStats(raw.stats),
    history: sanitizeHistory(raw.history),
  };
}

export function mergeExamStore(localRaw, incomingRaw) {
  const local = sanitizeExamStore(localRaw);
  const inc = sanitizeExamStore(incomingRaw);
  const stats = { ...local.stats };
  for (const [id, rec] of Object.entries(inc.stats)) {
    const prev = Object.prototype.hasOwnProperty.call(stats, id) ? stats[id] : null;
    if (!prev || rec.attempts > prev.attempts || (rec.attempts === prev.attempts && rec.updatedAt > prev.updatedAt)) {
      stats[id] = rec;
    }
  }
  const byId = new Map();
  for (const row of [...local.history, ...inc.history]) {
    const key = row.id || row.date;
    const prev = byId.get(key);
    const curMs = Date.parse(row.date || "") || 0;
    const prevMs = prev ? (Date.parse(prev.date || "") || 0) : -1;
    if (!prev || curMs > prevMs) byId.set(key, row);
  }
  const history = [...byId.values()]
    .sort((a, b) => (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0))
    .slice(0, 40);
  return { version: 1, stats, history };
}

export function loadExamStore(storage) {
  try {
    const raw = storage?.getItem?.(EXAM_STORAGE_KEY);
    if (!raw) return emptyExamStore();
    return sanitizeExamStore(JSON.parse(raw));
  } catch {
    return emptyExamStore();
  }
}

export function saveExamStore(storage, data) {
  try {
    const clean = sanitizeExamStore(data);
    storage?.setItem?.(EXAM_STORAGE_KEY, JSON.stringify(clean));
    return clean;
  } catch {
    return null;
  }
}

/** Update per-question mastery/miss counters for a single answered item. */
export function recordQuestionOutcome(store, questionId, isCorrect, now = Date.now()) {
  const next = store && typeof store === "object" ? store : emptyExamStore();
  if (!next.stats || typeof next.stats !== "object") next.stats = {};
  const id = asId(questionId, 80);
  if (!id) return next;
  const prev = next.stats[id] || { attempts: 0, correct: 0, misses: 0, streak: 0, lastCorrect: null, updatedAt: 0 };
  const ok = Boolean(isCorrect);
  next.stats[id] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (ok ? 1 : 0),
    misses: prev.misses + (ok ? 0 : 1),
    streak: ok ? prev.streak + 1 : 0,
    lastCorrect: ok,
    updatedAt: now,
  };
  return next;
}

/** Append a completed timed exam summary to history (newest first, capped at 40). */
export function recordExamAttempt(store, session, report, now = Date.now()) {
  const next = store && typeof store === "object" ? store : emptyExamStore();
  if (!Array.isArray(next.history)) next.history = [];
  if (!report?.total) return next;
  const entry = {
    id: session?.id || `exam-${now}`,
    date: new Date(now).toISOString(),
    exam: normalizeExamTag(session?.exam) || "sy0-801",
    label: session?.label || "Timed Exam",
    total: report.total,
    correct: report.correct,
    rawPct: report.rawPct,
    scaled: report.scaled,
    passed: report.passed,
    durationSec: Math.max(0, Math.round((now - (session?.startedAt || now)) / 1000)),
    topTrap: report.topTrap ? report.topTrap.trapType : "",
  };
  next.history = [entry, ...next.history.filter((h) => h.id !== entry.id)].slice(0, 40);
  return next;
}

/** Question IDs whose most recent attempt was missed (graduates when answered correctly). */
export function missedQuestionIds(stats) {
  if (!stats || typeof stats !== "object") return [];
  return Object.entries(stats)
    .filter(([, rec]) => rec && rec.misses > 0 && rec.lastCorrect === false)
    .map(([id]) => id);
}

export function clearExamStore(storage) {
  try { storage?.removeItem?.(EXAM_STORAGE_KEY); } catch { /* ignore */ }
  return emptyExamStore();
}
