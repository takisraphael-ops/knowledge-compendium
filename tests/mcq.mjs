import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { check, memoryStorage, root } from "./harness.mjs";
import { b64ToBytes, decryptJson, deriveKey, encryptJson, randomBytes } from "../js/crypto.js";
import {
  MCQ_AAD,
  PASS_SCALED,
  SY0_801_DOMAINS,
  TRAP_TYPES,
  buildExamSession,
  clearExamStore,
  clearMcqCache,
  estimateScaledScore,
  filterQuestions,
  gradeExamSession,
  loadExamStore,
  loadMcqPack,
  mergeExamStore,
  missedQuestionIds,
  normalizeExamTag,
  normalizeMcqPack,
  originalOptionIndex,
  recordExamAttempt,
  recordQuestionOutcome,
  sanitizeExamStore,
  saveExamStore,
  shuffleQuestionOptions,
  weightedSample,
} from "../js/mcq.js";

function sampleQuestions() {
  const specs = [
    ["1.0", "1.1", "Best vs Valid", 2],
    ["1.0", "1.2", "Order of Operations", 2],
    ["2.0", "2.3", "Evidence / Log Reading", 3],
    ["2.0", "2.6", "Concept Look-Alike", 3],
    ["3.0", "3.2", "Constraint / Cost", 2],
    ["3.0", "3.3", "Concept Look-Alike", 2],
    ["4.0", "4.4", "Evidence / Log Reading", 3],
    ["4.0", "4.6", "Order of Operations", 3],
    ["5.0", "5.2", "Constraint / Cost", 2],
  ];
  const out = [];
  let idx = 1;
  for (const [domain, objective, trapType, count] of specs) {
    for (let i = 0; i < count; i++) {
      const answer = (idx - 1) % 4;
      out.push({
        id: `q-${String(idx).padStart(3, "0")}`,
        exams: i === 0 ? ["SY0-801", "cs0-003"] : ["SY0-801"],
        domain,
        objective,
        nodeIds: ["c130"],
        trapType,
        stem: `Scenario ${idx}: choose the **BEST** option.`,
        options: [`Opt A-${idx}`, `Opt B-${idx}`, `Opt C-${idx}`, `Opt D-${idx}`],
        answer,
        rationales: [`Why A-${idx}`, `Why B-${idx}`, `Why C-${idx}`, `Why D-${idx}`],
      });
      idx += 1;
    }
  }
  return out;
}

export async function runMcq() {
  check("MCQ sidecar AAD is mcqs", MCQ_AAD === "mcqs");

  // 1. Committed envelope check
  const committed = JSON.parse(await readFile(join(root, "data/mcqs.enc.json"), "utf8"));
  check(
    "committed mcqs.enc.json is a deflate AES-GCM envelope",
    committed.v === 1 &&
    committed.alg === "AES-GCM" &&
    committed.comp === "deflate" &&
    typeof committed.iv === "string" && committed.iv.length > 0 &&
    typeof committed.ciphertext === "string" && committed.ciphertext.length > 0
  );

  // 2. Round-trip + AAD rejection + caching loader
  const testKey = await deriveKey("mcq test passphrase", randomBytes(16), 1000, true);
  const rawList = sampleQuestions();
  const env = await encryptJson(testKey, { version: 1, questions: rawList }, MCQ_AAD, { compress: true });
  let aadRejected = false;
  try { await decryptJson(testKey, env, "not-mcqs"); } catch { aadRejected = true; }
  check("mcq envelope rejects wrong AAD", aadRejected);

  clearMcqCache();
  let seenAad = "";
  const loaded = await loadMcqPack(testKey, {
    fetchImpl: async () => ({ ok: true, json: async () => env }),
    decrypt: async (k, p, aad) => { seenAad = aad; return decryptJson(k, p, aad); },
  });
  check("loadMcqPack decrypts with AAD mcqs and normalizes all items", seenAad === "mcqs" && loaded.questions.length === rawList.length && loaded.missing === false);

  let fetches = 0;
  const cached = await loadMcqPack(testKey, { fetchImpl: async () => { fetches += 1; return { ok: false }; } });
  check("loadMcqPack stays cached until clearMcqCache", fetches === 0 && cached === loaded);

  clearMcqCache();
  const missing = await loadMcqPack(testKey, { fetchImpl: async () => ({ ok: false, status: 404 }) });
  check("loadMcqPack handles 404 silently with empty pack", missing.questions.length === 0 && missing.missing === true);
  clearMcqCache();

  // 3. Normalization & future exam-tag support
  const normalized = normalizeMcqPack({
    version: 1,
    questions: [
      ...rawList.slice(0, 2),
      { ...rawList[0], stem: "Duplicate should drop" },
      { id: "bad-opts", exams: ["sy0-801"], domain: "1.0", objective: "1.1", stem: "x", options: ["a", "b"], answer: 0, rationales: ["r1", "r2"] },
      { id: "bad-ans", exams: ["sy0-801"], domain: "1.0", objective: "1.1", stem: "x", options: ["a", "b", "c", "d"], answer: 5, rationales: ["1", "2", "3", "4"] },
    ],
  });
  check(
    "normalizeMcqPack drops duplicates/malformed items and keeps future cs0-003 tags",
    normalized.questions.length === 2 &&
    normalized.questions[0].exams.join(",") === "sy0-801,cs0-003" &&
    normalizeExamTag("CS0-003") === "cs0-003" &&
    normalizeExamTag("801") === "sy0-801"
  );

  // 4. Deterministic option shuffling maps answer & rationales accurately
  const q0 = loaded.questions[0];
  const shuf = shuffleQuestionOptions(q0, () => 0.37);
  check(
    "shuffleQuestionOptions preserves exact answer and rationale mapping",
    shuf.options[shuf.correctPos] === q0.options[q0.answer] &&
    shuf.rationales[shuf.correctPos] === q0.rationales[q0.answer] &&
    new Set(shuf.order).size === 4
  );

  // 5. Weighted sampling
  const samp = weightedSample(loaded.questions, 10, SY0_801_DOMAINS, () => 0.5);
  const domSeen = new Set(samp.map((q) => q.domain));
  check(
    "weightedSample returns exact count across all domains without duplicates",
    samp.length === 10 &&
    new Set(samp.map((q) => q.id)).size === 10 &&
    domSeen.size === 5
  );

  // 6. Scaled score math & pass line (750/900)
  check(
    "estimateScaledScore maps 0->100, 100%->900, and applies 750 pass line",
    estimateScaledScore(0, 50) === 100 &&
    estimateScaledScore(50, 50) === 900 &&
    estimateScaledScore(40, 50) === 740 &&
    estimateScaledScore(41, 50) === 756 &&
    PASS_SCALED === 750
  );

  // 7. Grading, domain breakdown, trap breakdown, and originalOptionIndex
  const session = buildExamSession(loaded.questions, { mode: "timed", exam: "sy0-801", count: 8, minutes: 8, seed: 42, now: 1000 });
  session.items.forEach((it, i) => {
    it.pickedPos = i < 6 ? it.correctPos : (it.correctPos + 1) % 4;
    if (i === 7) it.flagged = true;
  });
  const report = gradeExamSession(session);
  const wrongOrig = originalOptionIndex(session.items[6], session.items[6].pickedPos);
  check(
    "gradeExamSession computes scaled score, pass/fail, domain bars, and trap misses",
    report.total === 8 &&
    report.correct === 6 &&
    report.incorrect === 2 &&
    report.flagged === 1 &&
    report.rawPct === 75 &&
    report.scaled === 700 &&
    report.passed === false &&
    report.byDomain.length >= 4 &&
    report.topTrap !== null &&
    report.topTrap.missed >= 1 &&
    wrongOrig !== session.items[6].question.answer
  );

  // 8. kc.exam.v1 persistence, missedOnly filter & graduation
  const stor = memoryStorage();
  let st = loadExamStore(stor);
  st = recordQuestionOutcome(st, "q-001", false, 10);
  st = recordQuestionOutcome(st, "q-002", true, 11);
  st = recordExamAttempt(st, session, report, 2000);
  saveExamStore(stor, st);
  const back = loadExamStore(stor);
  const missed = missedQuestionIds(back.stats);
  const missedFiltered = filterQuestions(loaded.questions, { exam: "sy0-801", missedOnly: true, stats: back.stats });
  check(
    "kc.exam.v1 persists stats/history and missedOnly returns active misses",
    back.history.length === 1 &&
    back.history[0].scaled === 700 &&
    missed.join(",") === "q-001" &&
    missedFiltered.length === 1 && missedFiltered[0].id === "q-001"
  );
  recordQuestionOutcome(back, "q-001", true, 30);
  check("answering a missed question correctly graduates it from missedOnly", missedQuestionIds(back.stats).length === 0);
  clearExamStore(stor);
  check("clearExamStore removes stored history", loadExamStore(stor).history.length === 0);

  const sanitizedBad = sanitizeExamStore({
    stats: {
      __proto__: { attempts: 9, correct: 9, lastCorrect: true, updatedAt: 9 },
      constructor: { attempts: 9, correct: 9, lastCorrect: true, updatedAt: 9 },
      toString: { attempts: 9, correct: 9, lastCorrect: true, updatedAt: 9 },
      "q-ok": { attempts: 2, correct: 1, lastCorrect: true, updatedAt: 50 },
    },
    history: [],
  });
  const manyHist = (prefix, count, baseMs) => Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    date: new Date(baseMs + i * 60000).toISOString(),
    label: "Sprint",
    total: 15,
    correct: 12,
    rawPct: 80,
    scaled: 740,
    passed: false,
    topTrap: "",
  }));
  const mergedExam = mergeExamStore(
    { stats: { "q-001": { attempts: 3, correct: 1, lastCorrect: false, updatedAt: 10 }, "q-002": { attempts: 1, correct: 0, lastCorrect: false, updatedAt: 10 } }, history: manyHist("a", 25, Date.UTC(2026, 0, 1)) },
    { stats: { "q-001": { attempts: 2, correct: 2, lastCorrect: true, updatedAt: 99 }, "q-002": { attempts: 1, correct: 1, lastCorrect: true, updatedAt: 20 } }, history: manyHist("b", 25, Date.UTC(2026, 1, 1)) }
  );
  check(
    "sanitizeExamStore drops prototype keys and mergeExamStore keeps higher attempts, tie-breaks newer, and caps history at 40",
    Object.keys(sanitizedBad.stats).join(",") === "q-ok" &&
    mergedExam.stats["q-001"].attempts === 3 &&
    mergedExam.stats["q-002"].lastCorrect === true &&
    mergedExam.history.length === 40 &&
    mergedExam.history[0].id === "b-24"
  );

  // 9. Real corpus validation (when KC_PASSPHRASE or KC_PASSPHRASE1 is set)
  const pass = process.env.KC_PASSPHRASE1 || process.env.KC_PASSPHRASE || "";
  if (!pass) return;
  const catalog = JSON.parse(await readFile(join(root, "data/index.json"), "utf8"));
  const key = await deriveKey(pass, b64ToBytes(catalog.kdf.salt), catalog.kdf.iterations, false);
  const allNodeIds = new Set();
  for (const b of catalog.branches) {
    const enc = JSON.parse(await readFile(join(root, "data", b.file), "utf8"));
    const decoded = await decryptJson(key, enc, b.id);
    for (const n of Array.isArray(decoded) ? decoded : decoded.nodes) allNodeIds.add(n.id);
  }
  const lensEnc = JSON.parse(await readFile(join(root, "data/lenses.enc.json"), "utf8"));
  const lensPack = await decryptJson(key, lensEnc, "lenses");
  const sy801 = (lensPack.lenses || []).find((l) => l.id === "sy0-801");
  const objDomain = new Map();
  for (const d of sy801?.domains || []) {
    for (const o of d.objectives || []) objDomain.set(o.id, d.id);
  }
  const realPack = normalizeMcqPack(await decryptJson(key, committed, MCQ_AAD));
  const counts = { "1.0": 0, "2.0": 0, "3.0": 0, "4.0": 0, "5.0": 0 };
  const trackCounts = { "sy0-801": 0, physics: 0, ai: 0, chemistry: 0, electrical: 0 };
  let badRefs = 0;
  let ai26 = 0;
  let auto46 = 0;
  for (const q of realPack.questions) {
    for (const e of q.exams) if (e in trackCounts) trackCounts[e] += 1;
    if (q.exams.includes("sy0-801")) {
      counts[q.domain] = (counts[q.domain] || 0) + 1;
      if (objDomain.get(q.objective) !== q.domain) badRefs += 1;
      if (q.objective === "2.6") ai26 += 1;
      if (q.objective === "4.6") auto46 += 1;
    }
    for (const nid of q.nodeIds) if (!allNodeIds.has(nid)) badRefs += 1;
    if (!TRAP_TYPES.includes(q.trapType)) badRefs += 1;
  }
  check(
    "real mcqs.enc.json has 130 verified questions (50 SY0-801 weighted 8/12/10/13/7 + 20 physics + 20 ai + 20 chemistry + 20 electrical) with 0 bad refs",
    realPack.questions.length === 130 &&
    trackCounts["sy0-801"] === 50 &&
    trackCounts.physics === 20 &&
    trackCounts.ai === 20 &&
    trackCounts.chemistry === 20 &&
    trackCounts.electrical === 20 &&
    counts["1.0"] === 8 &&
    counts["2.0"] === 12 &&
    counts["3.0"] === 10 &&
    counts["4.0"] === 13 &&
    counts["5.0"] === 7 &&
    ai26 >= 3 &&
    auto46 >= 1 &&
    badRefs === 0
  );
}
