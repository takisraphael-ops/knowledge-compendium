import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { check, root } from "./harness.mjs";
import { parsePracticePairs } from "../js/cards.js";
import { b64ToBytes, decryptJson, deriveKey } from "../js/crypto.js";
import { buildIndex, diffNode, emptyEdits, materialize, normalizeNode, searchBlob } from "../js/model.js";
import { displayNotes, hasOriginalToggle, originalWording, splitExpanded } from "../js/notes.js";
import { inline, splitRow } from "../js/notes-markup.js";
import { MCQ_AAD, TRAP_TYPES, normalizeMcqPack } from "../js/mcq.js";
import { gradePbq, normalizePbqPack } from "../js/pbq.js";
import { gradePuzzle, parsePuzzle, solvedPlacement } from "../js/puzzle.js";
import { dedupeKeyPoints } from "../js/reader-content.js";
import { LEGACY_SUBJECTS, formatHash, legacySubject, parseHash, sortSubjects } from "../js/route.js";
import { createSearchIndex, searchTopics } from "../js/search.js";

function searchFixture(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return createSearchIndex({ byId, order: nodes.map((node) => node.id) }, {});
}

export async function runSubjects() {
  // --- Redirects & subject ordering ---
  const fixtureNodes = [
    { id: "root", title: "Root", parentId: null },
    { id: "cyber", title: "Cybersecurity", parentId: "root" },
    { id: "s-computers", title: "Computers & hardware", parentId: "root" },
    { id: "net", title: "Networking", parentId: "root" },
    { id: "p2", title: "Biology & nutrition", parentId: "root" },
    { id: "s-logic", title: "Logic, maths & reasoning", parentId: "root" },
    { id: "s-humanities", title: "Humanities", parentId: "root" },
    { id: "s-language", title: "Language & learning", parentId: "root" },
    { id: "s-electrical", title: "Electrical science & circuit theory", parentId: "root" },
    { id: "s-physics", title: "Applied physics & mechanics", parentId: "root" },
    { id: "s-chemistry", title: "Chemistry & materials science", parentId: "root" },
    { id: "s-ai", title: "Artificial intelligence & machine learning", parentId: "root" },
    { id: "s-software", title: "Software engineering & systems", parentId: "root" },
    { id: "p0", title: "Computer hardware", parentId: "s-computers" },
    { id: "p1", title: "Computing fundamentals", parentId: "s-computers" },
    { id: "p4", title: "Logic, reasoning & rhetoric", parentId: "s-logic" },
    { id: "p8", title: "Mathematics", parentId: "s-logic" },
    { id: "p7", title: "History, philosophy & religion", parentId: "s-humanities" },
    { id: "p6", title: "Economics & politics", parentId: "s-humanities" },
    { id: "p3", title: "Language & vocabulary", parentId: "s-language" },
    { id: "p5", title: "Learning & education", parentId: "s-language" },
    { id: "hw-leaf", title: "CPU", parentId: "p0" },
    { id: "cp-leaf", title: "Binary", parentId: "p1" },
    { id: "ma-leaf", title: "Algebra", parentId: "p8" },
    { id: "ec-leaf", title: "Inflation", parentId: "p6" },
    { id: "hi-leaf", title: "Rome", parentId: "p7" },
    { id: "le-leaf", title: "Spaced repetition", parentId: "p5" },
  ];
  const index = buildIndex(fixtureNodes);
  const subjects = [
    { slug: "biology", rootId: "p2", title: "Biology & nutrition" },
    { slug: "language", rootId: "s-language", title: "Language & learning" },
    { slug: "humanities", rootId: "s-humanities", title: "Humanities" },
    { slug: "logic", rootId: "s-logic", title: "Logic, maths & reasoning" },
    { slug: "ai", rootId: "s-ai", title: "Artificial intelligence & machine learning" },
    { slug: "chemistry", rootId: "s-chemistry", title: "Chemistry & materials science" },
    { slug: "physics", rootId: "s-physics", title: "Applied physics & mechanics" },
    { slug: "electrical", rootId: "s-electrical", title: "Electrical science & circuit theory" },
    { slug: "software", rootId: "s-software", title: "Software engineering & systems" },
    { slug: "networking", rootId: "net", title: "Networking" },
    { slug: "hardware", rootId: "s-computers", title: "Computers & hardware" },
    { slug: "cybersecurity", rootId: "cyber", title: "Cybersecurity" },
  ];
  const ctx = { index, subjects, redirects: {} };
  const rootBySlug = (slug) => subjects.find((s) => s.slug === slug)?.rootId || null;
  const canonical = (hash) => {
    const p = parseHash(hash, ctx);
    return formatHash({ ...p, subjectRootId: rootBySlug(p.slug) });
  };

  const computingRoot = parseHash("#/computing", ctx);
  check(
    "legacy #/computing redirects to hardware focused on p1",
    computingRoot.mode === "subject" &&
    computingRoot.slug === "hardware" &&
    computingRoot.focusId === "p1" &&
    computingRoot.selectedId === null &&
    formatHash({ ...computingRoot, subjectRootId: "s-computers" }) === "#/hardware/p1/"
  );
  check(
    "legacy #/computing/<leaf> preserves sub-branch focus",
    canonical("#/computing/cp-leaf") === "#/hardware/p1/cp-leaf"
  );
  check(
    "legacy #/computing/p1/<leaf> resolves into hardware/p1",
    canonical("#/computing/p1/cp-leaf") === "#/hardware/p1/cp-leaf"
  );
  check(
    "all other retired subjects redirect to their nested sub-branch",
    canonical("#/mathematics") === "#/logic/p8/" &&
    canonical("#/mathematics/ma-leaf") === "#/logic/p8/ma-leaf" &&
    canonical("#/economics") === "#/humanities/p6/" &&
    canonical("#/economics/ec-leaf") === "#/humanities/p6/ec-leaf" &&
    canonical("#/history") === "#/humanities/p7/" &&
    canonical("#/history/hi-leaf") === "#/humanities/p7/hi-leaf" &&
    canonical("#/learning") === "#/language/p5/" &&
    canonical("#/learning/le-leaf") === "#/language/p5/le-leaf"
  );
  const hw = parseHash("#/hardware", ctx);
  check("subject #/hardware focuses s-computers", hw.mode === "subject" && hw.slug === "hardware" && hw.focusId === "s-computers");
  check("#/hardware/<p0leaf> still works", canonical("#/hardware/hw-leaf") === "#/hardware/hw-leaf");
  check("legacy #<p1leaf> resolves to hardware", parseHash("#cp-leaf", ctx).slug === "hardware" && parseHash("#cp-leaf", ctx).selectedId === "cp-leaf");
  check("unknown #/nope falls back to overview", parseHash("#/nope", ctx).mode === "overview");
  check(
    "glossary branch sense maps retired slug to merged slug",
    parseHash("#/glossary/x/computing", ctx).glossBranch === "hardware" &&
    legacySubject("toString") === null
  );
  check(
    "sortSubjects orders the twelve subjects canonically",
    sortSubjects(subjects).map((s) => s.slug).join() === "cybersecurity,hardware,networking,software,electrical,physics,chemistry,ai,biology,logic,humanities,language"
  );

  // --- Catalog integrity ---
  const dataDir = join(root, "data");
  const catalog = JSON.parse(await readFile(join(dataDir, "index.json"), "utf8"));
  const branchIds = (catalog.branches || []).map((b) => b.id);
  const expectedBranches = ["tree", "biology", "cybersecurity", "hardware", "humanities", "language", "logic", "networking", "electrical", "physics", "ai", "chemistry", "software"];
  check(
    "data/index.json lists exactly the thirteen branch files",
    branchIds.join() === expectedBranches.join()
  );
  const retired = Object.keys(LEGACY_SUBJECTS);
  check(
    "retired subject .enc.json files are absent and lenses/pbqs exist",
    retired.every((slug) => !existsSync(join(dataDir, `${slug}.enc.json`))) &&
    existsSync(join(dataDir, "lenses.enc.json")) &&
    existsSync(join(dataDir, "pbqs.enc.json"))
  );
  check(
    "every LEGACY_SUBJECTS target slug exists in data/index.json",
    Object.values(LEGACY_SUBJECTS).every((m) => branchIds.includes(m.slug))
  );

  // --- text -> tidy fallback ---
  check("normalizeNode fills absent text from tidy", normalizeNode({ id: "a", tidy: "T" }).text === "T");
  check("normalizeNode fills empty text from tidy", normalizeNode({ id: "a", text: "", tidy: "T" }).text === "T");
  check("normalizeNode keeps distinct original text", normalizeNode({ id: "a", text: "O", tidy: "T" }).text === "O");
  check(
    "displayNotes and originalWording fall back to tidy when text is absent",
    displayNotes({ tidy: "T" }, false) === "T" &&
    displayNotes({ tidy: "T" }, true) === "T" &&
    originalWording({ tidy: "T" }) === "T"
  );
  check(
    "hasOriginalToggle hides when text is absent or identical and shows when distinct",
    hasOriginalToggle({ tidy: "T" }) === false &&
    hasOriginalToggle({ text: "T", tidy: "T" }) === false &&
    hasOriginalToggle({ text: "O", tidy: "T" }) === true
  );
  check(
    "diffNode treats omitted text and identical text as unchanged",
    Object.keys(diffNode(normalizeNode({ id: "a", tidy: "T" }), normalizeNode({ id: "a", text: "T", tidy: "T" }))).length === 0
  );
  const mat = materialize(
    [{ id: "root", title: "Root", parentId: null }, { id: "a", title: "A", parentId: "root", tidy: "X" }],
    { ...emptyEdits(), changed: { a: { tidy: "Y" } } }
  );
  const matA = mat.find((n) => n.id === "a");
  check(
    "editing tidy on a deduped node preserves original X and enables toggle",
    matA.text === "X" && matA.tidy === "Y" && hasOriginalToggle(matA) === true
  );
  const tidyOnlyHits = searchTopics(searchFixture([{ id: "n1", title: "Topic", summary: "", tidy: "quasarword" }]), { query: "quasarword" });
  const bothHits = searchTopics(searchFixture([{ id: "n1", title: "Topic", summary: "", text: "quasarword", tidy: "quasarword" }]), { query: "quasarword" });
  check(
    "search finds tidy-only wording identically to duplicated text+tidy",
    tidyOnlyHits.length === 1 &&
    bothHits.length === 1 &&
    tidyOnlyHits[0].id === bothHits[0].id &&
    tidyOnlyHits[0].field === bothHits[0].field &&
    tidyOnlyHits[0].rank === bothHits[0].rank &&
    searchBlob({ title: "", summary: "", tidy: "quasarword" }).includes("quasarword")
  );

  // --- Full decrypted topic preservation (skipped in CI without passphrase) ---
  const pass = process.env.KC_PASSPHRASE1;
  if (!pass) {
    console.log("skip: decrypted topic preservation check (KC_PASSPHRASE1 not set)");
    return;
  }
  const key = await deriveKey(pass, b64ToBytes(catalog.kdf.salt), catalog.kdf.iterations, false);
  const byId = new Map();
  let duplicateIds = 0;
  let remainingDups = 0;
  for (const b of catalog.branches) {
    const enc = JSON.parse(await readFile(join(dataDir, b.file), "utf8"));
    const decoded = await decryptJson(key, enc, b.id);
    const list = Array.isArray(decoded) ? decoded : decoded.nodes;
    for (const node of list) {
      if (byId.has(node.id)) duplicateIds += 1;
      byId.set(node.id, node);
      if (typeof node.text === "string" && node.text.length > 0 && node.text === node.tidy) {
        remainingDups += 1;
      }
    }
  }
  let unresolvedParents = 0;
  for (const node of byId.values()) {
    if (node.id === "root") continue;
    if (!byId.has(node.parentId)) unresolvedParents += 1;
  }
  const rootKids = [...byId.values()].filter((n) => n.parentId === "root").map((n) => n.id).sort();
  const expectedParents = {
    p0: "s-computers",
    p1: "s-computers",
    p4: "s-logic",
    p8: "s-logic",
    p7: "s-humanities",
    p6: "s-humanities",
    p3: "s-language",
    p5: "s-language",
  };
  const parentsOk = Object.entries(expectedParents).every(([id, p]) => byId.get(id)?.parentId === p);

  const pbqsEnc = JSON.parse(await readFile(join(dataDir, "pbqs.enc.json"), "utf8"));
  const pbqs = normalizePbqPack(await decryptJson(key, pbqsEnc, "pbqs"));
  const pbqById = new Map(pbqs.scenarios.map((s) => [s.id, s]));
  let missingPbqRefs = 0;
  let pbqSelfGradeOk = true;
  for (const s of pbqs.scenarios) {
    for (const rid of s.relatedNodeIds || []) {
      if (!byId.has(rid)) missingPbqRefs += 1;
    }
    const g = gradePbq(s, s.answer);
    if (!g.exact || g.score !== g.total) pbqSelfGradeOk = false;
  }

  const lensesEnc = JSON.parse(await readFile(join(dataDir, "lenses.enc.json"), "utf8"));
  const lenses = await decryptJson(key, lensesEnc, "lenses");
  let missingLensIds = 0;
  let missingLensPbqs = 0;
  for (const lens of lenses.lenses || []) {
    for (const dom of lens.domains || []) {
      for (const obj of dom.objectives || []) {
        for (const nid of obj.nodeIds || []) {
          if (!byId.has(nid)) missingLensIds += 1;
        }
        for (const pid of obj.pbqIds || []) {
          if (!pbqById.has(pid)) missingLensPbqs += 1;
        }
      }
    }
  }

  const batch1Parents = {
    c44d: "c363",
    c44e: "c363",
    c44f: "c363",
    c450: "c363",
    c451: "c363",
    c452: "c365",
    c453: "c416",
    c454: "c1",
    c455: "c1c2",
    c456: "cdf",
    c457: "c309",
    c458: "c254",
    c459: "c364",
  };
  const batch1Ok = Object.entries(batch1Parents).every(([id, parentId]) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parentId) return false;
    return parsePracticePairs(n.expanded).ok;
  });

  const batch2Parents = {
    c45a: "c1bb",
    c45b: "c1bb",
    c45c: "c1bb",
    c45d: "c1bb",
    c45e: "c318",
    c45f: "c318",
    c460: "c318",
    c461: "c318",
    c462: "c162",
    c463: "c327",
    c464: "c35f",
  };
  const batch2Ok = Object.entries(batch2Parents).every(([id, parentId]) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parentId) return false;
    return parsePracticePairs(n.expanded).ok;
  });

  const sy801 = (lenses.lenses || []).find((l) => l.id === "sy0-801");
  const find801 = (objId) => {
    for (const d of sy801?.domains || []) {
      const o = (d.objectives || []).find((x) => x.id === objId);
      if (o) return o;
    }
    return null;
  };
  const lensCountsOk =
    (find801("2.6")?.nodeIds?.length || 0) >= 9 &&
    (find801("2.4")?.nodeIds?.length || 0) >= 39 &&
    (find801("4.2")?.nodeIds?.length || 0) >= 6 &&
    (find801("4.3")?.nodeIds?.length || 0) >= 7 &&
    (find801("4.4")?.nodeIds?.length || 0) >= 30 &&
    (find801("4.8")?.nodeIds?.length || 0) >= 19 &&
    (find801("5.3")?.nodeIds?.length || 0) >= 6 &&
    (find801("5.5")?.nodeIds?.length || 0) >= 10 &&
    (find801("1.2")?.pbqIds || []).includes("pbq-14-change-management") &&
    (find801("4.3")?.pbqIds || []).includes("pbq-12-vuln-triage") &&
    (find801("4.5")?.pbqIds || []).includes("pbq-11-iam-hardening") &&
    (find801("4.6")?.pbqIds || []).includes("pbq-13-soar-ai-guardrails") &&
    (find801("5.6")?.pbqIds || []).includes("pbq-15-security-awareness");

  const lookAlikeIds = ["c471", "c472", "c473", "c474", "c475", "c476", "c477", "c478"];
  const lookAlikesOk =
    byId.get("c470")?.parentId === "cyber" &&
    lookAlikeIds.every((id) => {
      const n = byId.get(id);
      return Boolean(n && n.parentId === "c470" && !("text" in n) && parsePracticePairs(n.expanded).ok && parsePracticePairs(n.expanded).items.length === 3);
    });
  const backfillIds = [
    "c5", "c309", "c30f", "c1f2", "c1f6", "c1d5", "c1da", "c64", "c5b", "c327",
    "c365", "c35e", "c2", "c449", "cf5", "c129", "cd6", "c12a", "ce7", "c216",
    "c202", "c281", "c197", "c1b3", "c290",
  ];
  const backfillOk = backfillIds.every((id) => {
    const n = byId.get(id);
    return Boolean(n && /### Worked example/i.test(n.expanded || "") && parsePracticePairs(n.expanded).ok && parsePracticePairs(n.expanded).items.length === 3);
  });

  const hwLookAlikeIds = ["hw327", "hw328", "hw329", "hw330", "hw331", "hw332", "hw333", "hw334"];
  const hwLookAlikesOk =
    byId.get("hw326")?.parentId === "s-computers" &&
    !("text" in (byId.get("hw326") || {})) &&
    hwLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "hw326" || "text" in n) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length > 0;
    });
  const hwBackfillIds = [
    "hw65", "hw128", "hw129", "hw130", "hw298", "cmp7", "hw220", "hw224", "hw134", "hw135",
    "hw203", "hw204", "hw167", "hw169", "hw148", "hw214", "hw215", "hw218", "hw229", "hw230",
    "hw231", "hw237", "hw280", "hw305", "hw302", "hw299", "cmp12",
  ];
  const hwBackfillOk = hwBackfillIds.every((id) => {
    const n = byId.get(id);
    if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && dk.items.length > 0;
  });
  const hw215Children = [...byId.values()].filter((n) => n.parentId === "hw215");
  const hwReparentOk =
    byId.get("hw216")?.parentId === "hw213" &&
    byId.get("hw141")?.parentId === "hw20" &&
    hw215Children.length === 0 &&
    parsePracticePairs(byId.get("hw215")?.expanded || "").ok &&
    parsePracticePairs(byId.get("hw215")?.expanded || "").items.length === 3;

  const hwDeepDiveIds = ["hw336", "hw337", "hw338", "hw339", "hw340", "hw341", "hw342"];
  const hwDeepDivesOk =
    byId.get("hw335")?.parentId === "s-computers" &&
    !("text" in (byId.get("hw335") || {})) &&
    hwDeepDiveIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "hw335" || "text" in n) return false;
      if (!/### Worked example/i.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const netReparentOk =
    byId.get("nm4-flags")?.parentId === "nproto" &&
    byId.get("nm7-zones")?.parentId === "nproto" &&
    byId.get("naddr-portsheet")?.parentId === "naddr" &&
    ["nm4", "nm7", "nm6"].every((id) => {
      const kids = [...byId.values()].filter((n) => n.parentId === id);
      const p = parsePracticePairs(byId.get(id)?.expanded || "");
      return kids.length === 0 && p.ok && p.items.length === 3;
    }) &&
    /:::diagram/.test(byId.get("nm4")?.expanded || "");
  const netBackfillIds = [
    "naddr-v4", "naddr-special", "naddr-v6", "nm4-flags", "nm5", "nm7-zones", "nm16-relay", "nm33",
    "nm35", "nm30-ndp", "nproto-icmp", "nsw-eth", "nsw-fwd", "nsw-vlan", "nsw-ivl", "nsw-stp",
    "nsw-lag", "nrt-static", "nrt-ospf", "nrt-bgp", "nrt-fhrp", "nsvc-nat", "nwifi-bands",
    "nts-ping", "nts-host", "nts-dns", "nts-pcap", "nts-symptoms", "nm4", "nm7", "nm6",
  ];
  const netBackfillOk = netBackfillIds.every((id) => {
    const n = byId.get(id);
    if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
  });
  const netLookAlikeIds = ["nlook-media", "nlook-l2", "nlook-ip", "nlook-routing", "nlook-transport", "nlook-wifi", "nlook-telemetry", "nlook-cli"];
  const netLookAlikesOk =
    byId.get("nlook")?.parentId === "net" &&
    !("text" in (byId.get("nlook") || {})) &&
    netLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "nlook" || "text" in n) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const netDeepDiveIds = ["ndeep-show", "ndeep-wireshark", "ndeep-cli", "ndeep-quic", "ndeep-evpn", "ndeep-optical"];
  const netDeepDivesOk =
    byId.get("ndeep")?.parentId === "net" &&
    !("text" in (byId.get("ndeep") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("ndeep")?.expanded || "") &&
    netDeepDiveIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "ndeep" || "text" in n) return false;
      if (!/### Worked example/i.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const logicReparentOk =
    byId.get("log163")?.parentId === "log159" &&
    byId.get("log175")?.parentId === "log172" &&
    byId.get("log155")?.parentId === "log150" &&
    byId.get("log187")?.parentId === "log181" &&
    ["log162", "log174", "log154", "log186"].every((id) => {
      const kids = [...byId.values()].filter((n) => n.parentId === id);
      const p = parsePracticePairs(byId.get(id)?.expanded || "");
      return kids.length === 0 && p.ok && p.items.length === 3;
    }) &&
    /:::diagram/.test(byId.get("log162")?.expanded || "") &&
    /:::diagram/.test(byId.get("log174")?.expanded || "");
  const logicBackfillIds = [
    "log9", "log10", "log11", "log12", "log13", "log14", "log216", "log217", "log218",
    "log215", "log162", "log174", "log175", "log177", "log168", "log219", "log84", "log154", "log186",
    "log7", "log95", "log184", "log185", "log220", "log221", "log222", "log191", "log203",
  ];
  const logicBackfillOk = logicBackfillIds.every((id) => {
    const n = byId.get(id);
    if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
  });
  const logicLookAlikeIds = [
    "llook-validity", "llook-conditionals", "llook-reasoning",
    "llook-connectives", "llook-fallacies", "llook-stats", "llook-biases",
  ];
  const logicLookAlikesOk =
    byId.get("llook")?.parentId === "p4" &&
    !("text" in (byId.get("llook") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("llook")?.expanded || "") &&
    logicLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "llook" || "text" in n) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });
  let logicUnclosedParens = 0;
  for (const n of byId.values()) {
    let cur = n;
    let inLogic = false;
    while (cur) {
      if (cur.id === "s-logic") { inLogic = true; break; }
      cur = byId.get(cur.parentId);
    }
    if (!inLogic) continue;
    for (const kp of n.keyPoints || []) {
      const s = String(kp);
      if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) logicUnclosedParens += 1;
    }
  }
  const logicHygieneOk =
    (byId.get("log70")?.title || "").length <= 60 &&
    logicUnclosedParens === 0;

  const logicDeepDiveIds = [
    "ldeep-boolean", "ldeep-proofs", "ldeep-causal", "ldeep-prob", "ldeep-bayes",
    "ldeep-ev", "ldeep-paradox", "ldeep-fallacies", "ldeep-biases", "ldeep-gametheory",
  ];
  const logicDeepDivesOk =
    byId.get("ldeep")?.parentId === "p4" &&
    !("text" in (byId.get("ldeep") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("ldeep")?.expanded || "") &&
    logicDeepDiveIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "ldeep" || "text" in n) return false;
      if (!/### Worked example/i.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  // --- Humanities PR 1 guards (reparentings, hygiene, 28 backfills, 8 Look-Alikes) ---
  const humChildren = new Map();
  for (const n of byId.values()) {
    if (!humChildren.has(n.parentId)) humChildren.set(n.parentId, []);
    humChildren.get(n.parentId).push(n.id);
  }
  const humReparents = {
    his10: "his2", his31: "his29", his36: "his29", his39: "his37", his45: "his37", his53: "his46", his72: "his66",
    eco29: "eco1", eco39: "eco35", eco42: "eco35", eco48: "eco35", eco54: "eco50", eco56: "eco50", eco62: "eco57",
    eco69: "eco64", eco74: "eco71", eco76: "eco71",
  };
  const humUnlocked = [
    "his9", "his30", "his35", "his38", "his44", "his52", "his71",
    "eco28", "eco38", "eco41", "eco47", "eco53", "eco55", "eco61", "eco68", "eco73", "eco75",
  ];
  const humReparentOk =
    Object.entries(humReparents).every(([cid, pid]) => byId.get(cid)?.parentId === pid) &&
    humUnlocked.every((id) => {
      const n = byId.get(id);
      if (!n || (humChildren.get(id) || []).length !== 0) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length > 0 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  let humStarLeaks = 0;
  let humBadKps = 0;
  for (const n of byId.values()) {
    let cur = n;
    let inHum = false;
    while (cur) {
      if (cur.id === "s-humanities") { inHum = true; break; }
      cur = byId.get(cur.parentId);
    }
    if (!inHum) continue;
    for (const field of ["text", "tidy", "expanded"]) {
      const lines = String(n[field] || "").replace(/\r\n/g, "\n").split("\n");
      let inFence = false;
      let inBlock = false;
      for (const raw of lines) {
        const s = raw.trim();
        if (/^```/.test(s)) { inFence = !inFence; continue; }
        if (!inFence && /^:::\s*\w+/.test(s)) { inBlock = true; continue; }
        if (!inFence && inBlock && s === ":::") { inBlock = false; continue; }
        if (inFence || inBlock) continue;
        if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").includes("**")) humStarLeaks += 1;
      }
    }
    if (n.summary && inline(n.summary).replace(/<code[\s\S]*?<\/code>/g, "").includes("**")) humStarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      const s = String(kp);
      if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) humBadKps += 1;
      if ((s.match(/\*\*/g) || []).length % 2 !== 0) humBadKps += 1;
      if (inline(s).replace(/<code[\s\S]*?<\/code>/g, "").includes("**")) humStarLeaks += 1;
    }
  }
  const humHygieneOk =
    humStarLeaks === 0 &&
    humBadKps === 0 &&
    (byId.get("his89")?.title || "").length <= 60 &&
    ["his158", "his159", "his160", "his161", "his162", "his163", "his164"].every((id) => !/:\s*$/.test(byId.get(id)?.title || "")) &&
    byId.get("his166")?.title !== byId.get("his204")?.title;

  const humBackfillIds = [
    "eco4", "eco5", "eco8", "eco19", "eco21", "eco22", "eco23", "eco28", "eco34", "eco38",
    "eco41", "eco68", "eco79", "eco80", "eco81", "eco82", "eco83",
    "his228", "his44", "his49", "his59", "his71", "his101", "his106", "his111", "his116", "his231", "his233",
  ];
  const humDiagramIds = ["eco4", "eco5", "eco19", "eco22", "eco23", "eco79", "eco80", "eco81", "his228"];
  const humBackfillOk =
    humDiagramIds.every((id) => /^:::\s*diagram\b/m.test(byId.get(id)?.expanded || "")) &&
    humBackfillIds.every((id) => {
      const n = byId.get(id);
      if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length > 0 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const humLookAlikeIds = [
    "hlook-value", "hlook-micro", "hlook-trade", "hlook-class",
    "hlook-strategy", "hlook-history", "hlook-scripture",
  ];
  const humLookAlikesOk =
    byId.get("hlook")?.parentId === "s-humanities" &&
    !("text" in (byId.get("hlook") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("hlook")?.expanded || "") &&
    humLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "hlook" || "text" in n) return false;
      if (!/^\|.*\|/m.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded);
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length > 0 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const humDeepEIds = ["edeep-macro", "edeep-monetary", "edeep-schools", "edeep-politics", "edeep-ir"];
  const humDeepHIds = ["hdeep-ancient", "hdeep-modern", "hdeep-ethics", "hdeep-stoic", "hdeep-religions"];
  const checkDeepContainer = (id, parent) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parent || "text" in n) return false;
    if (/^###\s+Practice\b/im.test(n.expanded || "")) return false;
    if (!/^\|.*\|/m.test(n.expanded || "")) return false;
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return n.keyPoints?.length >= 2 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
  };
  const checkDeepLeaf = (id, parent) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parent || "text" in n) return false;
    if (!/### Worked example/i.test(n.expanded || "") || !/^\|.*\|/m.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
  };
  const humDeepDivesOk =
    checkDeepContainer("edeep", "p6") &&
    checkDeepContainer("hdeep", "p7") &&
    humDeepEIds.every((id) => checkDeepLeaf(id, "edeep")) &&
    humDeepHIds.every((id) => checkDeepLeaf(id, "hdeep"));

  // --- Biology PR 1: 20 reparentings, hygiene, 28 worked examples, 8 blook* Look-Alikes ---
  const bioReparents = [
    ["bio8", "bio7", "bio5"], ["bio23", "bio22", "bio20"], ["bio28", "bio25", "bio20"], ["bio32", "bio31", "bio20"],
    ["bio35", "bio34", "bio33"], ["bio44", "bio43", "bio33"], ["bio48", "bio47", "bio46"], ["bio51", "bio50", "bio46"],
    ["bio61", "bio60", "bio46"], ["bio63", "bio62", "bio46"], ["bio75", "bio74", "bio66"], ["bio82", "bio81", "bio79"],
    ["bio90", "bio89", "bio88"], ["bio94", "bio93", "bio88"], ["bio113", "bio112", "bio96"], ["bio115", "bio114", "bio96"],
    ["bio128", "bio127", "bio125"], ["bio131", "bio130", "bio125"], ["bio136", "bio135", "bio125"], ["bio141", "bio140", "bio138"],
  ];
  const bioChildren = new Map();
  for (const n of byId.values()) {
    if (!bioChildren.has(n.parentId)) bioChildren.set(n.parentId, []);
    bioChildren.get(n.parentId).push(n.id);
  }
  const bioNodes = [...byId.values()].filter((n) => n.id === "p2" || /^bio\d/.test(n.id) || n.id === "blook" || n.id.startsWith("blook-"));
  const bioSingleChildCount = bioNodes.filter((n) => (bioChildren.get(n.id) || []).length === 1).length;
  const bioReparentOk =
    bioSingleChildCount === 0 &&
    (bioChildren.get("bio51") || []).length === 6 &&
    bioReparents.every(([child, unlocked, newParent]) => {
      const c = byId.get(child);
      const u = byId.get(unlocked);
      if (!c || c.parentId !== newParent || !u || (bioChildren.get(unlocked) || []).length !== 0) return false;
      const p = parsePracticePairs(u.expanded || "");
      const dk = dedupeKeyPoints(u.keyPoints, splitExpanded(u.expanded || "").exam);
      return p.ok && p.items.length === 3 && u.keyPoints?.length >= 3 && dk.items.length === u.keyPoints.length && dk.droppedExam === 0;
    });

  let bioStarLeaks = 0;
  let bioBadKps = 0;
  for (const n of bioNodes) {
    for (const field of ["text", "tidy", "expanded"]) {
      const lines = String(n[field] || "").replace(/\r\n/g, "\n").split("\n");
      let inFence = false;
      let inBlock = false;
      for (const raw of lines) {
        const s = raw.trim();
        if (/^```/.test(s)) { inFence = !inFence; continue; }
        if (!inFence && /^:::\s*\w+/.test(s)) { inBlock = true; continue; }
        if (!inFence && inBlock && s === ":::") { inBlock = false; continue; }
        if (inFence || inBlock) continue;
        const stripped = inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "");
        if (stripped.includes("*")) bioStarLeaks += 1;
      }
    }
    if (n.summary && inline(n.summary).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) {
      bioStarLeaks += 1;
    }
    for (const kp of n.keyPoints || []) {
      const s = String(kp);
      if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) bioBadKps += 1;
      if ((s.match(/\*\*/g) || []).length % 2 !== 0) bioBadKps += 1;
      if (inline(s).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) bioStarLeaks += 1;
    }
  }
  const bioHygieneOk =
    bioStarLeaks === 0 &&
    bioBadKps === 0 &&
    ["bio115", "bio131", "bio195", "bio196"].every((id) => {
      const t = byId.get(id)?.title || "";
      return t.length > 0 && t.length <= 60 && !/:\s*$/.test(t);
    });

  const bioBackfillIds = [
    "bio220", "bio222", "bio224", "bio231", "bio235", "bio237",
    "bio146", "bio155", "bio158", "bio176", "bio183", "bio193",
    "bio130", "bio134", "bio210", "bio214", "bio277", "bio279", "bio112", "bio208",
    "bio297", "bio298", "bio291", "bio311", "bio316", "bio327", "bio25", "bio37",
  ];
  const bioDiagCounts = [["bio220", 2], ["bio297", 1], ["bio316", 1]];
  const bioBackfillOk =
    bioDiagCounts.every(([id, cnt]) => ((byId.get(id)?.expanded || "").match(/:::\s*diagram[\s\S]*?^:::/gm) || []).length === cnt) &&
    bioBackfillIds.every((id) => {
      const n = byId.get(id);
      if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded || "");
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length >= 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  const bioLookAlikeIds = [
    "blook-cells", "blook-neuro", "blook-hormones", "blook-acidbase",
    "blook-immune", "blook-metabolism", "blook-nutrition",
  ];
  const bioLookAlikesOk =
    byId.get("blook")?.parentId === "p2" &&
    !("text" in (byId.get("blook") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("blook")?.expanded || "") &&
    /^\|.*\|/m.test(byId.get("blook")?.expanded || "") &&
    (byId.get("blook")?.keyPoints?.length || 0) >= 2 &&
    dedupeKeyPoints(byId.get("blook")?.keyPoints, splitExpanded(byId.get("blook")?.expanded || "").exam).droppedExam === 0 &&
    bioLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "blook" || "text" in n) return false;
      if (!/^\|.*\|/m.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded || "");
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length >= 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  // --- Language & Learning PR 1: reparentings, hygiene, 28 worked examples, 8 langlook* ---
  const langChildren = new Map();
  for (const n of byId.values()) {
    if (!langChildren.has(n.parentId)) langChildren.set(n.parentId, []);
    langChildren.get(n.parentId).push(n.id);
  }
  const langNodes = [...byId.values()].filter(
    (n) => n.id === "s-language" || n.id === "p3" || n.id === "p5" || /^(?:lang|lrn)\d/.test(n.id) || n.id === "langlook" || n.id.startsWith("langlook-")
  );
  const langSingleChildCount = langNodes.filter((n) => (langChildren.get(n.id) || []).length === 1).length;
  const lang168 = byId.get("lang168");
  const lang168P = parsePracticePairs(lang168?.expanded || "");
  const lang168Dk = dedupeKeyPoints(lang168?.keyPoints, splitExpanded(lang168?.expanded || "").exam);
  const langReparentOk =
    langSingleChildCount === 0 &&
    byId.get("lang169")?.parentId === "lang162" &&
    (langChildren.get("lang168") || []).length === 0 &&
    lang168P.ok && lang168P.items.length === 3 &&
    lang168?.keyPoints?.length >= 3 && lang168Dk.items.length === lang168.keyPoints.length && lang168Dk.droppedExam === 0 &&
    byId.get("lang97")?.parentId === "lang1" &&
    (langChildren.get("lang97") || []).sort().join(",") === "lang98,lang99";

  const langBackfillIds = [
    "lang179", "lang180", "lang2", "lang3", "lang4", "lang5", "lang6", "lang7",
    "lang181", "lang182", "lang183", "lang184", "lang8", "lang168",
    "lrn2", "lrn5", "lrn6", "lrn9", "lrn10", "lrn12", "lrn14", "lrn15",
    "lrn18", "lrn19", "lrn20", "lrn21", "lrn22", "lrn23",
  ];
  const langLookAlikeIds = [
    "langlook-clauses", "langlook-verbs", "langlook-modifiers", "langlook-semantics",
    "langlook-vocab", "langlook-clt", "langlook-study",
  ];
  const langTouchedAndNew = new Set([
    "lang169", "lang97", "lang98", "lang17", "langlook",
    ...langBackfillIds, ...langLookAlikeIds,
    "lang13", "lang20", "lang26", "lang27", "lang30", "lang32", "lang34", "lang52",
    "lang66", "lang70", "lang73", "lang78", "lang84", "lang90", "lang106",
    "lang111", "lang115", "lang116", "lang117", "lang138", "lang140", "lang141", "lang146",
    "lang157", "lang166", "lang172", "lang173", "lang174", "lang175", "lrn16",
  ]);
  let langDblLeaks = 0;
  let langSglLeaksTouched = 0;
  let langBadKps = 0;
  const danglingRe = /(?:\b(?:a|an|the|of|to|in|on|at|by|for|with|from|into|as|and|or|but|that|which|who|where|when|while|because|if|than|between|is|are|was|were|be|has|have|had|can|could|may|might|must|will|would|not|no|its|their|this|these|those|such|even|his|her|our|your)|[,;:\-–—(])$/i;
  for (const n of langNodes) {
    const checkSingle = langTouchedAndNew.has(n.id);
    for (const field of ["text", "tidy", "expanded"]) {
      const lines = String(n[field] || "").replace(/\r\n/g, "\n").split("\n");
      let inFence = false;
      let inBlock = false;
      for (const raw of lines) {
        const s = raw.trim();
        if (/^```/.test(s)) { inFence = !inFence; continue; }
        if (!inFence && /^:::\s*\w+/.test(s)) { inBlock = true; continue; }
        if (!inFence && inBlock && s === ":::") { inBlock = false; continue; }
        if (inFence || inBlock) continue;
        const html = inline(raw).replace(/<code[\s\S]*?<\/code>/g, "");
        if (html.includes("**")) langDblLeaks += 1;
        if (checkSingle && html.replace(/<[^>]+>/g, "").includes("*")) langSglLeaksTouched += 1;
      }
    }
    if (n.summary) {
      const html = inline(n.summary).replace(/<code[\s\S]*?<\/code>/g, "");
      if (html.includes("**")) langDblLeaks += 1;
      if (checkSingle && html.replace(/<[^>]+>/g, "").includes("*")) langSglLeaksTouched += 1;
    }
    for (const kp of n.keyPoints || []) {
      const s = String(kp).trim();
      const html = inline(s).replace(/<code[\s\S]*?<\/code>/g, "");
      if (html.includes("**")) langDblLeaks += 1;
      if (checkSingle && html.replace(/<[^>]+>/g, "").includes("*")) langSglLeaksTouched += 1;
      if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) langBadKps += 1;
      if ((s.match(/\*\*/g) || []).length % 2 !== 0) langBadKps += 1;
      if (danglingRe.test(s)) langBadKps += 1;
    }
  }
  const t98 = byId.get("lang98")?.title || "";
  const langHygieneOk =
    t98.length > 0 && t98.length <= 60 && !/:\s*$/.test(t98) &&
    langDblLeaks === 0 && langSglLeaksTouched === 0 && langBadKps === 0;

  const langBackfillOk = langBackfillIds.every((id) => {
    const n = byId.get(id);
    if (!n || !/### Worked example/i.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded || "");
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length >= 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
  });

  const langLookAlikesOk =
    byId.get("langlook")?.parentId === "s-language" &&
    !("text" in (byId.get("langlook") || {})) &&
    !/^###\s+Practice\b/im.test(byId.get("langlook")?.expanded || "") &&
    /^\|.*\|/m.test(byId.get("langlook")?.expanded || "") &&
    byId.get("langlook")?.keyPoints?.length === 3 &&
    dedupeKeyPoints(byId.get("langlook")?.keyPoints, splitExpanded(byId.get("langlook")?.expanded || "").exam).droppedExam === 0 &&
    langLookAlikeIds.every((id) => {
      const n = byId.get(id);
      if (!n || n.parentId !== "langlook" || "text" in n) return false;
      if (!/^\|.*\|/m.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded || "");
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length >= 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0;
    });

  // --- Language & Learning PR 2: langdeep + 5 langdeep-* under p3, lrndeep + 5 lrndeep-* under p5 ---
  const langDeepP3Ids = ["langdeep-craft", "langdeep-phonetics", "langdeep-morphology", "langdeep-syntax", "langdeep-pragmatics"];
  const langDeepP5Ids = ["lrndeep-memory", "lrndeep-metacog", "lrndeep-practice", "lrndeep-transfer", "lrndeep-reading"];
  const checkLangDeepContainer = (id, parent) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parent || "text" in n) return false;
    if (/^###\s+Practice\b/im.test(n.expanded || "") || !/^\|.*\|/m.test(n.expanded || "")) return false;
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  };
  const checkLangDeepLeaf = (id, parent) => {
    const n = byId.get(id);
    if (!n || n.parentId !== parent || "text" in n) return false;
    if (!/### Worked example/i.test(n.expanded || "") || !/^\|.*\|/m.test(n.expanded || "")) return false;
    const p = parsePracticePairs(n.expanded || "");
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  };
  let langDeepStarLeaks = 0;
  for (const id of ["langdeep", "lrndeep", ...langDeepP3Ids, ...langDeepP5Ids]) {
    const n = byId.get(id);
    if (!n) { langDeepStarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inFence = false;
    for (const raw of lines) {
      if (/^```/.test(raw.trim())) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) langDeepStarLeaks += 1;
    }
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) langDeepStarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) langDeepStarLeaks += 1;
    }
  }
  const langDeepDivesOk =
    langDeepStarLeaks === 0 &&
    checkLangDeepContainer("langdeep", "p3") &&
    checkLangDeepContainer("lrndeep", "p5") &&
    langDeepP3Ids.every((id) => checkLangDeepLeaf(id, "langdeep")) &&
    langDeepP5Ids.every((id) => checkLangDeepLeaf(id, "lrndeep"));

  // --- Biology PR 2: 12 strictly additive bdeep-* leaves (2 per thin sub-pillar) ---
  const bioDeepParents = {
    "bdeep-lipids-transport": "bio206",
    "bdeep-lipids-betaox": "bio206",
    "bdeep-hpa-feedback": "bio209",
    "bdeep-hpa-labs": "bio209",
    "bdeep-thyroid-synth": "bio212",
    "bdeep-thyroid-labs": "bio212",
    "bdeep-ach-receptors": "bio203",
    "bdeep-ach-clinical": "bio203",
    "bdeep-ne-receptors": "bio200",
    "bdeep-ne-clinical": "bio200",
    "bdeep-adh-countercurrent": "bio215",
    "bdeep-adh-disorders": "bio215",
  };
  const bioDeepContainers = ["bio206", "bio209", "bio212", "bio203", "bio200", "bio215"];
  const bioDeepContainersOk = bioDeepContainers.every(
    (cid) => [...byId.values()].filter((n) => n.parentId === cid).length === 4
  );
  let bioDeepStarLeaks = 0;
  for (const id of Object.keys(bioDeepParents)) {
    const n = byId.get(id);
    if (!n) { bioDeepStarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inFence = false;
    for (const raw of lines) {
      if (/^```/.test(raw.trim())) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) bioDeepStarLeaks += 1;
    }
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) bioDeepStarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) bioDeepStarLeaks += 1;
    }
  }
  const bioDeepDivesOk =
    bioDeepContainersOk &&
    bioDeepStarLeaks === 0 &&
    Object.entries(bioDeepParents).every(([id, parent]) => {
      const n = byId.get(id);
      if (!n || n.parentId !== parent || "text" in n) return false;
      if (!/### Worked example/i.test(n.expanded || "") || !/^\|.*\|/m.test(n.expanded || "")) return false;
      const p = parsePracticePairs(n.expanded || "");
      const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(n.expanded || "").exam);
      return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
    });

  // --- Mathematics (p8) upgrade: mat1-mat17 worked examples/100% KP + mdeep + 6 mdeep-* ---
  const matLeafIds = Array.from({ length: 17 }, (_, i) => `mat${i + 1}`);
  const mdeepLeafIds = ["mdeep-units", "mdeep-logs", "mdeep-vectors", "mdeep-phasors", "mdeep-calculus", "mdeep-matrices"];
  const matLeavesOk = matLeafIds.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== "p8") return false;
    const exp = n.expanded || "";
    if (!/### Worked example/i.test(exp)) return false;
    if ((id === "mat15" || id === "mat17") && !/:::diagram\b/.test(exp)) return false;
    if (id === "mat14" && !/:::puzzle\b/.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    const kpsOk = (n.keyPoints || []).every((kp) => (
      (kp.match(/\(/g) || []).length === (kp.match(/\)/g) || []).length &&
      ((kp.match(/\*\*/g) || []).length % 2) === 0
    ));
    return p.ok && p.items.length === 3 && n.keyPoints?.length >= 3 && dk.items.length === n.keyPoints.length && dk.droppedExam === 0 && kpsOk;
  });
  const mdeepNode = byId.get("mdeep");
  const mdeepContainerOk = Boolean(
    mdeepNode &&
    mdeepNode.parentId === "p8" &&
    !("text" in mdeepNode) &&
    !/^###\s+Practice\b/im.test(mdeepNode.expanded || "") &&
    /^\|.*\|/m.test(mdeepNode.expanded || "") &&
    mdeepNode.keyPoints?.length === 3 &&
    dedupeKeyPoints(mdeepNode.keyPoints, splitExpanded(mdeepNode.expanded || "").exam).items.length === 3 &&
    dedupeKeyPoints(mdeepNode.keyPoints, splitExpanded(mdeepNode.expanded || "").exam).droppedExam === 0
  );
  const mdeepLeavesOk = mdeepLeafIds.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== "mdeep" || "text" in n) return false;
    const exp = n.expanded || "";
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let mathStarLeaks = 0;
  for (const id of [...matLeafIds.filter((x) => x !== "mat14"), "mdeep", ...mdeepLeafIds]) {
    const n = byId.get(id);
    if (!n) { mathStarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inF = false, inD = false;
    for (const raw of lines) {
      const s = raw.trim();
      if (/^```/.test(s)) { inF = !inF; continue; }
      if (!inF && /^:::\s*\w+/.test(s)) { inD = true; continue; }
      if (!inF && inD && s === ":::") { inD = false; continue; }
      if (inF || inD) continue;
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) mathStarLeaks += 1;
    }
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) mathStarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) mathStarLeaks += 1;
    }
  }
  const mathUpgradeOk = matLeavesOk && mdeepContainerOk && mdeepLeavesOk && mathStarLeaks === 0;

  // --- Electrical Science & Circuit Theory 8th branch regression guard ---
  const elecContainers = ["s-electrical", "elec-fund", "elec-dc", "elec-ac", "elec-uk", "elook"];
  const elecLeaves = [
    "elec-charge", "elec-quantities", "elec-ohm-watt",
    "elec-series", "elec-parallel", "elec-combo",
    "elec-ac-rms", "elec-reactive", "elec-impedance",
    "elec-earthing", "elec-protection", "elec-cables",
    "elook-quantities", "elook-ac-uk",
  ];
  const elecAllIds = [...elecContainers, ...elecLeaves, "s-electrical-gloss"];
  const elecParentMap = {
    "s-electrical": "root",
    "elec-fund": "s-electrical", "elec-charge": "elec-fund", "elec-quantities": "elec-fund", "elec-ohm-watt": "elec-fund",
    "elec-dc": "s-electrical", "elec-series": "elec-dc", "elec-parallel": "elec-dc", "elec-combo": "elec-dc",
    "elec-ac": "s-electrical", "elec-ac-rms": "elec-ac", "elec-reactive": "elec-ac", "elec-impedance": "elec-ac",
    "elec-uk": "s-electrical", "elec-earthing": "elec-uk", "elec-protection": "elec-uk", "elec-cables": "elec-uk",
    elook: "s-electrical", "elook-quantities": "elook", "elook-ac-uk": "elook",
    "s-electrical-gloss": "s-electrical",
  };
  const elecNoSingleChild = elecContainers.every((cid) => [...byId.values()].filter((x) => x.parentId === cid).length >= 2);
  const elecContainersOk = elecContainers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== elecParentMap[id] || n.text !== undefined) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const elecLeavesOk = elecLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== elecParentMap[id] || n.text !== undefined) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const elecGloss = byId.get("s-electrical-gloss");
  const elecGlossOk = Boolean(
    elecGloss && elecGloss.parentId === "s-electrical" && elecGloss.text === undefined &&
    (() => { const p = parsePracticePairs(String(elecGloss.expanded || "")); return !p.ok || p.items.length === 0; })()
  );
  let elecStarLeaks = 0, elecDeadLinks = 0;
  for (const id of elecAllIds) {
    const n = byId.get(id);
    if (!n) { elecStarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inF = false, inD = false;
    for (const raw of lines) {
      const s = raw.trim();
      if (/^```/.test(s)) { inF = !inF; continue; }
      if (!inF && /^:::\s*\w+/.test(s)) { inD = true; continue; }
      if (!inF && inD && s === ":::") { inD = false; continue; }
      if (inF || inD) continue;
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecStarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) elecDeadLinks += 1;
      }
    }
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecStarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecStarLeaks += 1;
    }
  }
  const elecBranchOk = elecNoSingleChild && elecContainersOk && elecLeavesOk && elecGlossOk && elecStarLeaks === 0 && elecDeadLinks === 0;

  // --- Electrical Science PR 2 regression guard (+11 nodes, 7 SVG :::diagram blocks) ---
  const elecPr2Containers = ["elec-machines", "elec-semi"];
  const elecPr2Leaves = [
    "elec-magnetism", "elec-transformers", "elec-threephase", "elec-motors", "elec-generators",
    "elec-diodes", "elec-rectifiers", "elec-switching", "elec-diagnostics",
  ];
  const elecPr2DiagramIds = [
    "elec-magnetism", "elec-transformers", "elec-threephase", "elec-motors",
    "elec-diodes", "elec-rectifiers", "elec-switching",
  ];
  const elecPr2Parents = {
    "elec-machines": "s-electrical",
    "elec-magnetism": "elec-machines", "elec-transformers": "elec-machines",
    "elec-threephase": "elec-machines", "elec-motors": "elec-machines", "elec-generators": "elec-machines",
    "elec-semi": "s-electrical",
    "elec-diodes": "elec-semi", "elec-rectifiers": "elec-semi", "elec-switching": "elec-semi", "elec-diagnostics": "elec-semi",
  };
  const elecAllContainers = [...elecContainers, ...elecPr2Containers];
  const elecAllNoSingleChild = elecAllContainers.every((cid) => [...byId.values()].filter((x) => x.parentId === cid).length >= 2);
  const elecPr2ContainersOk = elecPr2Containers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== elecPr2Parents[id] || n.text !== undefined) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const elecPr2LeavesOk = elecPr2Leaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== elecPr2Parents[id] || n.text !== undefined) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const elecPr2DiagramsOk = elecPr2DiagramIds.every((id) => {
    const exp = String(byId.get(id)?.expanded || "");
    const ds = exp.match(/:::diagram[\s\S]*?:::/g) || [];
    return ds.length === 1 && /<svg\b[^>]*viewBox="[^"]+"/.test(ds[0]) && /<\/svg>/.test(ds[0]) && !/\bstyle\s*=|<style\b/i.test(ds[0]);
  });
  let elecPr2StarLeaks = 0, elecPr2DeadLinks = 0, elecPr2BadTables = 0;
  for (const id of [...elecPr2Containers, ...elecPr2Leaves]) {
    const n = byId.get(id);
    if (!n) { elecPr2StarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inF = false, inD = false, tRows = [];
    const flushT = () => {
      if (tRows.length >= 2) {
        const ws = tRows.map((r) => splitRow(r).length);
        if (!ws.every((x) => x === ws[0])) elecPr2BadTables += 1;
      }
      tRows = [];
    };
    for (const raw of lines) {
      const s = raw.trim();
      if (/^```/.test(s)) { inF = !inF; flushT(); continue; }
      if (!inF && /^:::\s*diagram\b/.test(s)) { inD = true; flushT(); continue; }
      if (!inF && inD && s === ":::") { inD = false; continue; }
      if (inF || inD) continue;
      if (/^\|.*\|$/.test(s)) tRows.push(s);
      else flushT();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecPr2StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) elecPr2DeadLinks += 1;
      }
    }
    flushT();
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecPr2StarLeaks += 1;
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecPr2StarLeaks += 1;
    }
  }
  const elecPr2Ok = elecAllNoSingleChild && elecPr2ContainersOk && elecPr2LeavesOk && elecPr2DiagramsOk && elecPr2StarLeaks === 0 && elecPr2DeadLinks === 0 && elecPr2BadTables === 0;

  // --- Electrical Science PR 3 regression guard (+6 nodes, 4 interactive :::puzzle drills, synced s-electrical/elook) ---
  const elookKids = [...byId.values()].filter((x) => x.parentId === "elook").map((x) => x.id).sort();
  const elecTriageLeaves = ["elec-triage-dc", "elec-triage-ac-machines", "elec-triage-uk-power", "elec-triage-semi"];
  const elecTriageKids = [...byId.values()].filter((x) => x.parentId === "elec-triage").map((x) => x.id).sort();
  const elecTriageNode = byId.get("elec-triage");
  const elecTriageOk = Boolean(
    elecTriageNode && elecTriageNode.parentId === "s-electrical" && elecTriageNode.text === undefined &&
    elecTriageLeaves.every((id) => elecTriageKids.includes(id)) &&
    (() => {
      const exp = String(elecTriageNode.expanded || "");
      const p = parsePracticePairs(exp);
      const dk = dedupeKeyPoints(elecTriageNode.keyPoints, splitExpanded(exp).exam);
      return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && elecTriageNode.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
    })()
  );
  const elecPr3NewLeaves = ["elook-machines-semi", ...elecTriageLeaves];
  const elecPr3LeavesOk = elecPr3NewLeaves.every((id) => {
    const n = byId.get(id);
    const expectParent = id === "elook-machines-semi" ? "elook" : "elec-triage";
    if (!n || n.parentId !== expectParent || n.text !== undefined) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const elecPr3PuzzlesOk = elecTriageLeaves.every((id) => {
    const exp = String(byId.get(id)?.expanded || "");
    const ms = exp.match(/:::puzzle\s*\n([\s\S]*?)\n:::/g) || [];
    if (ms.length !== 1) return false;
    const inner = ms[0].replace(/^:::puzzle\s*\n/, "").replace(/\n:::$/, "");
    const parsed = parsePuzzle(inner);
    if (!parsed.ok) return false;
    const g = gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle));
    return g.solved && g.score === g.total;
  });
  const sElecExp = String(byId.get("s-electrical")?.expanded || "");
  const sElecLinksOk = ["elec-fund", "elec-dc", "elec-ac", "elec-uk", "elec-machines", "elec-semi", "elec-triage", "elook", "s-electrical-gloss"].every((id) => sElecExp.includes(`(#${id})`));
  const elookLinksOk = ["elook-ac-uk", "elook-machines-semi", "elook-quantities"].every((id) => elookKids.includes(id)) && String(byId.get("elook")?.expanded || "").includes("(#elook-machines-semi)");
  let elecPr3StarLeaks = 0, elecPr3DeadLinks = 0, elecPr3BadTables = 0;
  for (const id of ["elec-triage", ...elecPr3NewLeaves]) {
    const n = byId.get(id);
    if (!n) { elecPr3StarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inF = false, inP = false, tRows = [];
    const flushT = () => {
      if (tRows.length >= 2) {
        const ws = tRows.map((r) => splitRow(r).length);
        if (!ws.every((x) => x === ws[0])) elecPr3BadTables += 1;
      }
      tRows = [];
    };
    for (const raw of lines) {
      const s = raw.trim();
      if (/^```/.test(s) && !inP) { inF = !inF; flushT(); continue; }
      if (!inF && /^:::puzzle\b/.test(s)) { inP = true; flushT(); continue; }
      if (!inF && inP && s === ":::") { inP = false; continue; }
      if (inF || inP) continue;
      if (/^\|.*\|$/.test(s)) tRows.push(s);
      else flushT();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecPr3StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) elecPr3DeadLinks += 1;
      }
    }
    flushT();
    if (inline(n.summary || "").replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecPr3StarLeaks += 1;
  }
  const elecPr3Ok = elecTriageOk && elecPr3LeavesOk && elecPr3PuzzlesOk && sElecLinksOk && elookLinksOk && elecPr3StarLeaks === 0 && elecPr3DeadLinks === 0 && elecPr3BadTables === 0;

  // --- Corpus-wide legacy hygiene regression guard (all 2,845 nodes) ---
  const kpDanglingRe = /(?:\b(?:a|an|the|of|to|in|on|at|by|for|with|from|into|as|and|or|but|that|which|who|where|when|while|because|if|than|between|is|are|was|were|be|has|have|had|can|could|may|might|must|will|would|not|no|its|their|this|these|those|such|even|his|her|our|your|via|per|under|over|among|using|including|e\.g\.|i\.e\.|vs\.?)|[,;:\-–—(/]|\.\.\.|…)$/i;
  const childCountsAll = new Map();
  for (const n of byId.values()) {
    if (n.parentId) childCountsAll.set(n.parentId, (childCountsAll.get(n.parentId) || 0) + 1);
  }
  let colonTitlesAll = 0, unclosedParenKpAll = 0, oddBoldKpAll = 0, kpStarLeaksAll = 0, truncKpAll = 0, substantiveNoPracticeAll = 0;
  for (const n of byId.values()) {
    if (/:\s*$/.test(n.title || "")) colonTitlesAll += 1;
    for (const kp of n.keyPoints || []) {
      const t = kp.trim();
      if ((kp.match(/\(/g) || []).length !== (kp.match(/\)/g) || []).length) unclosedParenKpAll += 1;
      if ((kp.replace(/`[^`]*`/g, "").match(/\*\*/g) || []).length % 2 !== 0) oddBoldKpAll += 1;
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) kpStarLeaksAll += 1;
      let prefixCut = false;
      if (t.length >= 90 && !/[.!?)"'”’\]`]$/.test(t)) {
        const norm = t.replace(/\s+/g, " ");
        const exp = String(n.expanded || "").replace(/\s+/g, " ");
        const idx = exp.indexOf(norm);
        if (idx !== -1 && idx + norm.length < exp.length && /[A-Za-z0-9]/.test(exp[idx + norm.length])) prefixCut = true;
      }
      if (kpDanglingRe.test(t) || prefixCut) truncKpAll += 1;
    }
    const isLeaf = (childCountsAll.get(n.id) || 0) === 0 && n.id !== "root";
    if (isLeaf && !n.id.endsWith("-gloss") && !/^glossary\b|^course \d+\s*[–-]/i.test(n.title || "")) {
      const p = parsePracticePairs(n.expanded || "");
      if (!p.ok || p.items.length === 0) substantiveNoPracticeAll += 1;
    }
  }
  const c44aPractice = parsePracticePairs(byId.get("c44a")?.expanded || "");
  const corpusHygieneOk = (
    colonTitlesAll === 0 &&
    unclosedParenKpAll === 0 &&
    oddBoldKpAll === 0 &&
    kpStarLeaksAll === 0 &&
    truncKpAll === 0 &&
    substantiveNoPracticeAll === 0 &&
    c44aPractice.ok &&
    c44aPractice.items.length === 3
  );

  // --- Hardware p0 tree rescue regression guard ---
  const hwRescueParents = {
    hw145: "hw131", hw62: "hw49", hw38: "hw20", hw122: "hw120",
    hw9: "hw2", hw27: "hw21", hw82: "hw79", hw84: "hw79",
    hw88: "hw86", hw90: "hw86", hw97: "hw95", hw99: "hw95",
    hw124: "hw85", hw140: "hw137", hw194: "hw188", hw229: "hw227", hw233: "hw227",
  };
  const hwRescueLeaves = [
    "hw8", "hw26", "hw37", "hw61", "hw81", "hw83", "hw87", "hw89", "hw96",
    "hw98", "hw121", "hw123", "hw139", "hw144", "hw193", "hw228", "hw232",
  ];
  const hw120Kids = [...byId.values()].filter((n) => n.parentId === "hw120").map((n) => n.id).sort();
  const hwRescueParentsOk =
    Object.entries(hwRescueParents).every(([id, p]) => byId.get(id)?.parentId === p) &&
    hw120Kids.join() === "hw121,hw122";
  const hwRescueLeavesOk = hwRescueLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || (childCountsAll.get(id) || 0) !== 0) return false;
    const p = parsePracticePairs(n.expanded || "");
    if (!p.ok || p.items.length !== 3) return false;
    let inF = false, inB = false;
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (/^```/.test(s) && !inB) { inF = !inF; continue; }
      if (!inF && /^:::\s*\w+/.test(s)) { inB = true; continue; }
      if (!inF && inB && s === ":::") { inB = false; continue; }
      if (inF || inB) continue;
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) return false;
    }
    return true;
  });
  const isUnderComputers = (id) => {
    let cur = byId.get(id);
    const seen = new Set();
    while (cur && !seen.has(cur.id)) {
      if (cur.id === "s-computers") return true;
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
    }
    return false;
  };
  const hwSingleChildP0 = [];
  const hwSingleChildAll = new Set();
  for (const n of byId.values()) {
    if (n.id === "s-computers" || !isUnderComputers(n.id)) continue;
    if ((childCountsAll.get(n.id) || 0) === 1) {
      hwSingleChildAll.add(n.id);
      const p = parsePracticePairs(n.expanded || "");
      if (!p.ok || p.items.length === 0) hwSingleChildP0.push(n.id);
    }
  }
  hwSingleChildP0.sort();
  let hwChains = 0;
  for (const id of hwSingleChildAll) {
    if (hwSingleChildAll.has(byId.get(id)?.parentId)) hwChains += 1;
  }
  const hwTreeRescueOk =
    hwRescueParentsOk &&
    hwRescueLeavesOk &&
    hwSingleChildP0.join() === "cmp3,cmp6,cmp8,hw111" &&
    hwChains === 0;

  // --- Final corpus polish regression guard (traps, italics, SVGs) ---
  const c10dKids = [...byId.values()].filter((n) => n.parentId === "c10d").map((n) => n.id).sort();
  const fpAllSingleChild = new Set();
  const fpTrap1ByRoot = new Map();
  const fpTrap1All = [];
  const rootOfNode = (id) => {
    let cur = byId.get(id);
    const seen = new Set();
    while (cur && cur.parentId && cur.parentId !== "root" && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
    }
    return cur?.id || "root";
  };
  for (const n of byId.values()) {
    if (n.id === "root") continue;
    if ((childCountsAll.get(n.id) || 0) === 1) {
      fpAllSingleChild.add(n.id);
      const p = parsePracticePairs(n.expanded || "");
      if (!p.ok || p.items.length === 0) {
        fpTrap1All.push(n.id);
        const r = rootOfNode(n.id);
        fpTrap1ByRoot.set(r, (fpTrap1ByRoot.get(r) || 0) + 1);
      }
    }
  }
  let fpChains = 0;
  for (const id of fpAllSingleChild) {
    if (fpAllSingleChild.has(byId.get(id)?.parentId)) fpChains += 1;
  }
  const fpPracticeIds = [
    "log39", "log75", "log77", "log94", "log117", "log146", "log179", "log22", "log28", "log81",
    "c10e", "cad", "ccb", "c329", "cfc", "c145", "c1ef", "c236", "c295",
  ];
  const fpPracticeOk = fpPracticeIds.every((id) => {
    const p = parsePracticePairs(byId.get(id)?.expanded || "");
    return p.ok && p.items.length === 3;
  });
  const fpStarNodes = [];
  let fpDiagTotal = 0, fpDiagOk = 0, fpDiagStyle = 0;
  for (const n of byId.values()) {
    let hasStar = false;
    const chkStar = (raw) => {
      const r = inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "");
      if (!r.includes("**") && r.includes("*")) hasStar = true;
    };
    chkStar(n.summary || "");
    for (const kp of n.keyPoints || []) chkStar(kp);
    let inF = false, inB = false, bType = "", dBuf = [];
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          fpDiagTotal += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          if (/<style\b/i.test(svg) || /\sstyle\s*=/i.test(svg)) fpDiagStyle += 1;
          const hasVb = Boolean(svg && /\bviewBox\s*=/i.test(svg.match(/<svg\b[^>]*>/i)?.[0] || ""));
          const st = [];
          let balanced = hasVb;
          const clean = svg.replace(/<!--[\s\S]*?-->/g, "");
          for (const tm of clean.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") {
              if (!st.length || st.pop() !== tm[2]) { balanced = false; break; }
            } else st.push(tm[2]);
          }
          if (balanced && st.length === 0) fpDiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      chkStar(raw);
    }
    if (hasStar) fpStarNodes.push(n.id);
  }
  fpStarNodes.sort();
  const fpCybTraps = fpTrap1All.filter((id) => rootOfNode(id) === "cyber").sort();
  const fpHwTraps = fpTrap1All.filter((id) => rootOfNode(id) === "s-computers").sort();
  const finalPolishOk =
    c10dKids.join() === "c10e,c10f" &&
    fpChains === 0 &&
    fpTrap1All.length === 18 &&
    (fpTrap1ByRoot.get("s-logic") || 0) === 0 &&
    fpHwTraps.join() === "cmp3,cmp6,cmp8,hw111" &&
    fpCybTraps.join() === "c13e,c16,c17f,c18b,c18e,c190,c1ae,c1ce,c1d3,c1ed,c25f,c27b,c2af,c2e1" &&
    fpPracticeOk &&
    fpStarNodes.join() === "c185-gloss,c449,lang57" &&
    fpDiagTotal === 118 &&
    fpDiagOk === 118 &&
    fpDiagStyle === 0;

  // --- Applied Physics & Mechanics 9th branch guard (15 nodes, 3 SVG schematics) ---
  const phyContainers = ["s-physics", "phy-mech", "phy-thermo", "phylook"];
  const phyLeaves = [
    "phy-kinematics", "phy-energy", "phy-rotation", "phy-oscillations",
    "phy-heat-laws", "phy-heat-transfer", "phy-gases", "phy-engines",
    "phylook-mech", "phylook-thermo",
  ];
  const phyAllIds = [...phyContainers, ...phyLeaves, "s-physics-gloss"];
  const phyParentMap = {
    "s-physics": "root",
    "phy-mech": "s-physics", "phy-kinematics": "phy-mech", "phy-energy": "phy-mech",
    "phy-rotation": "phy-mech", "phy-oscillations": "phy-mech",
    "phy-thermo": "s-physics", "phy-heat-laws": "phy-thermo", "phy-heat-transfer": "phy-thermo",
    "phy-gases": "phy-thermo", "phy-engines": "phy-thermo",
    phylook: "s-physics", "phylook-mech": "phylook", "phylook-thermo": "phylook",
    "s-physics-gloss": "s-physics",
  };
  const phyDiagramSet = new Set(["phy-rotation", "phy-heat-transfer", "phy-engines"]);
  const phyNoSingleChild = phyContainers.every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const phyContainersOk = phyContainers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== phyParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const phyLeavesOk = phyLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== phyParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const phyGloss = byId.get("s-physics-gloss");
  const phyGlossOk = Boolean(
    phyGloss && phyGloss.parentId === "s-physics" && phyGloss.text === undefined &&
    !String(phyGloss.summary || "").includes("*") &&
    (() => { const p = parsePracticePairs(String(phyGloss.expanded || "")); return !p.ok || p.items.length === 0; })()
  );
  let phyStarLeaks = 0, phyDeadLinks = 0, phyBadTables = 0, phyDiagCount = 0, phyDiagOk = 0;
  for (const id of phyAllIds) {
    const n = byId.get(id);
    if (!n) { phyStarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", dBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) phyBadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          phyDiagCount += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = phyDiagramSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) phyDiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) phyStarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) phyDeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) phyStarLeaks += 1;
    }
  }
  const phyBranchOk =
    phyNoSingleChild && phyContainersOk && phyLeavesOk && phyGlossOk &&
    phyDiagCount === 3 && phyDiagOk === 3 &&
    phyBadTables === 0 && phyStarLeaks === 0 && phyDeadLinks === 0;

  // --- Applied Physics PR 2 regression guard (+16 nodes -> 31 Physics nodes, 8 SVGs, 4 puzzles, 51 corpus puzzles) ---
  const phyPr2Containers = ["phy-waves", "phy-fluids", "phy-triage"];
  const phyPr2WavesLeaves = ["phy-wave-basics", "phy-acoustics", "phy-optics", "phy-em-waves"];
  const phyPr2FluidsLeaves = ["phy-hydrostatics", "phy-bernoulli", "phy-viscosity", "phy-drag-power"];
  const phyPr2TriageLeaves = ["phy-triage-mech", "phy-triage-thermo", "phy-triage-waves", "phy-triage-fluids"];
  const phyPr2Leaves = [...phyPr2WavesLeaves, ...phyPr2FluidsLeaves, ...phyPr2TriageLeaves, "phylook-waves-fluids"];
  const phyPr2AllIds = [...phyPr2Containers, ...phyPr2Leaves];
  const phyPr2Parents = {
    "phy-waves": "s-physics",
    "phy-wave-basics": "phy-waves", "phy-acoustics": "phy-waves", "phy-optics": "phy-waves", "phy-em-waves": "phy-waves",
    "phy-fluids": "s-physics",
    "phy-hydrostatics": "phy-fluids", "phy-bernoulli": "phy-fluids", "phy-viscosity": "phy-fluids", "phy-drag-power": "phy-fluids",
    "phy-triage": "s-physics",
    "phy-triage-mech": "phy-triage", "phy-triage-thermo": "phy-triage", "phy-triage-waves": "phy-triage", "phy-triage-fluids": "phy-triage",
    "phylook-waves-fluids": "phylook",
  };
  const phyPr2DiagSet = new Set(["phy-wave-basics", "phy-optics", "phy-em-waves", "phy-bernoulli", "phy-viscosity"]);
  const phyPr2PuzzleModes = {
    "phy-triage-mech": "slots",
    "phy-triage-thermo": "slots",
    "phy-triage-waves": "sort",
    "phy-triage-fluids": "slots",
  };
  const phyAllNodes = [...byId.values()].filter((n) => rootOfNode(n.id) === "s-physics");
  const phyNoSingleChildAll = [...phyContainers, ...phyPr2Containers].every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const phyKidsCountsOk =
    phyAllNodes.length === 31 &&
    (childCountsAll.get("phy-waves") || 0) === 4 &&
    (childCountsAll.get("phy-fluids") || 0) === 4 &&
    (childCountsAll.get("phy-triage") || 0) === 4 &&
    (childCountsAll.get("phylook") || 0) === 3;
  const phyPr2ContainersOk = phyPr2Containers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== phyPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const phyPr2LeavesOk = phyPr2Leaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== phyPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let phyPr2StarLeaks = 0, phyPr2DeadLinks = 0, phyPr2BadTables = 0;
  let phyPr2DiagCount = 0, phyPr2DiagOk = 0, phyPr2PuzzleCount = 0, phyPr2PuzzleOk = 0;
  for (const id of phyPr2AllIds) {
    const n = byId.get(id);
    if (!n) { phyPr2StarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", bBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) phyPr2BadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); bBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          phyPr2DiagCount += 1;
          const svg = bBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = phyPr2DiagSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) phyPr2DiagOk += 1;
        } else if (bType === "puzzle") {
          phyPr2PuzzleCount += 1;
          const parsed = parsePuzzle(bBuf.join("\n"));
          if (parsed.ok && parsed.puzzle.mode === phyPr2PuzzleModes[id]) {
            const g = gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle));
            if (g.solved && g.score === g.total) phyPr2PuzzleOk += 1;
          }
        }
        inB = false; bType = ""; bBuf = []; continue;
      }
      if (inB) { bBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) phyPr2StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) phyPr2DeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) phyPr2StarLeaks += 1;
    }
  }
  const sPhyExp = String(byId.get("s-physics")?.expanded || "");
  const sPhySyncedOk = ["phy-mech", "phy-thermo", "phy-waves", "phy-fluids", "phy-triage", "phylook", "s-physics-gloss"].every((id) => sPhyExp.includes(`(#${id})`));
  const phyLookSyncedOk = String(byId.get("phylook")?.expanded || "").includes("(#phylook-waves-fluids)");
  let corpusPuzzlesTotal = 0, corpusPuzzlesOk = 0;
  for (const n of byId.values()) {
    for (const m of String(n.expanded || "").matchAll(/:::puzzle\s*\n([\s\S]*?)\n:::/g)) {
      corpusPuzzlesTotal += 1;
      const p = parsePuzzle(m[1]);
      if (p.ok && gradePuzzle(p.puzzle, solvedPlacement(p.puzzle)).solved) corpusPuzzlesOk += 1;
    }
  }
  const phyPr2Ok =
    phyNoSingleChildAll && phyKidsCountsOk && phyPr2ContainersOk && phyPr2LeavesOk &&
    (phyDiagCount + phyPr2DiagCount) === 8 && (phyDiagOk + phyPr2DiagOk) === 8 &&
    phyPr2PuzzleCount === 4 && phyPr2PuzzleOk === 4 &&
    corpusPuzzlesTotal === 61 && corpusPuzzlesOk === 61 &&
    sPhySyncedOk && phyLookSyncedOk &&
    phyPr2BadTables === 0 && phyPr2StarLeaks === 0 && phyPr2DeadLinks === 0;

  // --- Artificial Intelligence & Machine Learning 10th branch guard (15 nodes, 3 SVG schematics) ---
  const aiContainers = ["s-ai", "ai-foundations", "ai-workflow", "ailook"];
  const aiLeaves = [
    "ai-learning-paradigms", "ai-optimisation", "ai-neural-nets", "ai-embeddings",
    "ai-context-eng", "ai-coding-workflows", "ai-model-selection", "ai-integration",
    "ailook-ml-core", "ailook-usage-models",
  ];
  const aiAllIds = [...aiContainers, ...aiLeaves, "s-ai-gloss"];
  const aiParentMap = {
    "s-ai": "root",
    "ai-foundations": "s-ai",
    "ai-learning-paradigms": "ai-foundations", "ai-optimisation": "ai-foundations",
    "ai-neural-nets": "ai-foundations", "ai-embeddings": "ai-foundations",
    "ai-workflow": "s-ai",
    "ai-context-eng": "ai-workflow", "ai-coding-workflows": "ai-workflow",
    "ai-model-selection": "ai-workflow", "ai-integration": "ai-workflow",
    ailook: "s-ai", "ailook-ml-core": "ailook", "ailook-usage-models": "ailook",
    "s-ai-gloss": "s-ai",
  };
  const aiDiagramSet = new Set(["ai-optimisation", "ai-embeddings", "ai-context-eng"]);
  const aiNoSingleChild = aiContainers.every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const aiContainersOk = aiContainers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const aiLeavesOk = aiLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const aiGloss = byId.get("s-ai-gloss");
  const aiGlossOk = Boolean(
    aiGloss && aiGloss.parentId === "s-ai" && aiGloss.text === undefined &&
    !String(aiGloss.summary || "").includes("*") &&
    (() => { const p = parsePracticePairs(String(aiGloss.expanded || "")); return !p.ok || p.items.length === 0; })()
  );
  let aiStarLeaks = 0, aiDeadLinks = 0, aiBadTables = 0, aiDiagCount = 0, aiDiagOk = 0;
  for (const id of aiAllIds) {
    const n = byId.get(id);
    if (!n) { aiStarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", dBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) aiBadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          aiDiagCount += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = aiDiagramSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) aiDiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiStarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) aiDeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiStarLeaks += 1;
    }
  }
  const aiBranchOk =
    aiNoSingleChild && aiContainersOk && aiLeavesOk && aiGlossOk &&
    aiDiagCount === 3 && aiDiagOk === 3 &&
    aiBadTables === 0 && aiStarLeaks === 0 && aiDeadLinks === 0;

  // --- Artificial Intelligence PR 2 regression guard (+10 nodes -> 25 AI nodes, 6 SVGs, synced s-ai) ---
  const aiPr2Containers = ["ai-transformers", "ai-systems"];
  const aiPr2TransLeaves = ["ai-attention", "ai-transformer-arch", "ai-training-alignment", "ai-multimodal-gen"];
  const aiPr2SysLeaves = ["ai-inference-kv", "ai-quantisation", "ai-adaptation", "ai-serving-ops"];
  const aiPr2Leaves = [...aiPr2TransLeaves, ...aiPr2SysLeaves];
  const aiPr2AllIds = [...aiPr2Containers, ...aiPr2Leaves];
  const aiPr2Parents = {
    "ai-transformers": "s-ai",
    "ai-attention": "ai-transformers", "ai-transformer-arch": "ai-transformers",
    "ai-training-alignment": "ai-transformers", "ai-multimodal-gen": "ai-transformers",
    "ai-systems": "s-ai",
    "ai-inference-kv": "ai-systems", "ai-quantisation": "ai-systems",
    "ai-adaptation": "ai-systems", "ai-serving-ops": "ai-systems",
  };
  const aiPr2DiagSet = new Set(["ai-attention", "ai-inference-kv", "ai-quantisation"]);
  const aiAllNodes = [...byId.values()].filter((n) => rootOfNode(n.id) === "s-ai");
  const aiNoSingleChildAll = [...aiContainers, ...aiPr2Containers].every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const aiKidsCountsOk =
    aiAllNodes.length >= 25 &&
    (childCountsAll.get("ai-transformers") || 0) === 4 &&
    (childCountsAll.get("ai-systems") || 0) === 4;
  const aiPr2ContainersOk = aiPr2Containers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const aiPr2LeavesOk = aiPr2Leaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let aiPr2StarLeaks = 0, aiPr2DeadLinks = 0, aiPr2BadTables = 0, aiPr2DiagCount = 0, aiPr2DiagOk = 0;
  for (const id of aiPr2AllIds) {
    const n = byId.get(id);
    if (!n) { aiPr2StarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", dBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) aiPr2BadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          aiPr2DiagCount += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = aiPr2DiagSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) aiPr2DiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiPr2StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) aiPr2DeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiPr2StarLeaks += 1;
    }
  }
  const sAiExp = String(byId.get("s-ai")?.expanded || "");
  const sAiSyncedOk = ["ai-foundations", "ai-workflow", "ai-transformers", "ai-systems", "ailook", "s-ai-gloss"].every((id) => sAiExp.includes(`(#${id})`));
  const aiPr2Ok =
    aiNoSingleChildAll && aiKidsCountsOk && aiPr2ContainersOk && aiPr2LeavesOk &&
    (aiDiagCount + aiPr2DiagCount) === 6 && (aiDiagOk + aiPr2DiagOk) === 6 &&
    sAiSyncedOk &&
    aiPr2BadTables === 0 && aiPr2StarLeaks === 0 && aiPr2DeadLinks === 0;

  // --- Artificial Intelligence PR 3 regression guard (+11 nodes -> 36 AI nodes, 8 SVGs, 4 puzzles, 55 corpus puzzles) ---
  const aiPr3Containers = ["ai-engineering", "ai-triage"];
  const aiPr3EngLeaves = ["ai-rag", "ai-agents", "ai-evals", "ai-security"];
  const aiPr3TriageLeaves = ["ai-triage-workflow", "ai-triage-inference", "ai-triage-rag-agents", "ai-triage-security"];
  const aiPr3Leaves = [...aiPr3EngLeaves, ...aiPr3TriageLeaves, "ailook-systems-agents"];
  const aiPr3AllIds = [...aiPr3Containers, ...aiPr3Leaves];
  const aiPr3Parents = {
    "ai-engineering": "s-ai",
    "ai-rag": "ai-engineering", "ai-agents": "ai-engineering",
    "ai-evals": "ai-engineering", "ai-security": "ai-engineering",
    "ai-triage": "s-ai",
    "ai-triage-workflow": "ai-triage", "ai-triage-inference": "ai-triage",
    "ai-triage-rag-agents": "ai-triage", "ai-triage-security": "ai-triage",
    "ailook-systems-agents": "ailook",
  };
  const aiPr3DiagSet = new Set(["ai-rag", "ai-agents"]);
  const aiPr3PuzzleModes = {
    "ai-triage-workflow": "slots",
    "ai-triage-inference": "slots",
    "ai-triage-rag-agents": "sort",
    "ai-triage-security": "slots",
  };
  const aiNoSingleChildPr3 = [...aiContainers, ...aiPr2Containers, ...aiPr3Containers].every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const aiPr3CountsOk =
    aiAllNodes.length === 36 &&
    (childCountsAll.get("ai-engineering") || 0) === 4 &&
    (childCountsAll.get("ai-triage") || 0) === 4 &&
    (childCountsAll.get("ailook") || 0) === 3;
  const aiPr3ContainersOk = aiPr3Containers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiPr3Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const aiPr3LeavesOk = aiPr3Leaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== aiPr3Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let aiPr3StarLeaks = 0, aiPr3DeadLinks = 0, aiPr3BadTables = 0;
  let aiPr3DiagCount = 0, aiPr3DiagOk = 0, aiPr3PuzzleCount = 0, aiPr3PuzzleOk = 0;
  for (const id of aiPr3AllIds) {
    const n = byId.get(id);
    if (!n) { aiPr3StarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", bBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) aiPr3BadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); bBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          aiPr3DiagCount += 1;
          const svg = bBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = aiPr3DiagSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) aiPr3DiagOk += 1;
        } else if (bType === "puzzle") {
          aiPr3PuzzleCount += 1;
          const parsed = parsePuzzle(bBuf.join("\n"));
          if (parsed.ok && parsed.puzzle.mode === aiPr3PuzzleModes[id]) {
            const g = gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle));
            if (g.solved && g.score === g.total) aiPr3PuzzleOk += 1;
          }
        }
        inB = false; bType = ""; bBuf = []; continue;
      }
      if (inB) { bBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiPr3StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) aiPr3DeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) aiPr3StarLeaks += 1;
    }
  }
  const sAiPr3SyncedOk = ["ai-foundations", "ai-workflow", "ai-transformers", "ai-systems", "ai-engineering", "ai-triage", "ailook", "s-ai-gloss"].every((id) => sAiExp.includes(`(#${id})`));
  const aiLookSyncedOk = String(byId.get("ailook")?.expanded || "").includes("(#ailook-systems-agents)");
  const aiPr3Ok =
    aiNoSingleChildPr3 && aiPr3CountsOk && aiPr3ContainersOk && aiPr3LeavesOk &&
    (aiDiagCount + aiPr2DiagCount + aiPr3DiagCount) === 8 && (aiDiagOk + aiPr2DiagOk + aiPr3DiagOk) === 8 &&
    aiPr3PuzzleCount === 4 && aiPr3PuzzleOk === 4 &&
    corpusPuzzlesTotal === 61 && corpusPuzzlesOk === 61 &&
    sAiPr3SyncedOk && aiLookSyncedOk &&
    aiPr3BadTables === 0 && aiPr3StarLeaks === 0 && aiPr3DeadLinks === 0;

  // --- Chemistry & Materials Science 11th branch guard (15 nodes, 3 SVG schematics) ---
  const chemContainers = ["s-chemistry", "chem-bonding", "chem-energetics", "chemlook"];
  const chemLeaves = [
    "chem-atoms-periodicity", "chem-bonding-types", "chem-imf", "chem-stoichiometry",
    "chem-thermochem", "chem-kinetics", "chem-equilibrium", "chem-acids-buffers",
    "chemlook-bonding", "chemlook-energetics",
  ];
  const chemAllIds = [...chemContainers, ...chemLeaves, "s-chemistry-gloss"];
  const chemParentMap = {
    "s-chemistry": "root",
    "chem-bonding": "s-chemistry",
    "chem-atoms-periodicity": "chem-bonding", "chem-bonding-types": "chem-bonding",
    "chem-imf": "chem-bonding", "chem-stoichiometry": "chem-bonding",
    "chem-energetics": "s-chemistry",
    "chem-thermochem": "chem-energetics", "chem-kinetics": "chem-energetics",
    "chem-equilibrium": "chem-energetics", "chem-acids-buffers": "chem-energetics",
    chemlook: "s-chemistry", "chemlook-bonding": "chemlook", "chemlook-energetics": "chemlook",
    "s-chemistry-gloss": "s-chemistry",
  };
  const chemDiagramSet = new Set(["chem-bonding-types", "chem-imf", "chem-thermochem"]);
  const chemNoSingleChild = chemContainers.every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const chemContainersOk = chemContainers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== chemParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const chemLeavesOk = chemLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== chemParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const chemGloss = byId.get("s-chemistry-gloss");
  const chemGlossOk = Boolean(
    chemGloss && chemGloss.parentId === "s-chemistry" && chemGloss.text === undefined &&
    !String(chemGloss.summary || "").includes("*") &&
    (() => { const p = parsePracticePairs(String(chemGloss.expanded || "")); return !p.ok || p.items.length === 0; })()
  );
  let chemStarLeaks = 0, chemDeadLinks = 0, chemBadTables = 0, chemDiagCount = 0, chemDiagOk = 0;
  for (const id of chemAllIds) {
    const n = byId.get(id);
    if (!n) { chemStarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", dBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) chemBadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          chemDiagCount += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = chemDiagramSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) chemDiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) chemStarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) chemDeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) chemStarLeaks += 1;
    }
  }
  const chemBranchOk =
    chemNoSingleChild && chemContainersOk && chemLeavesOk && chemGlossOk &&
    chemDiagCount === 3 && chemDiagOk === 3 &&
    chemBadTables === 0 && chemStarLeaks === 0 && chemDeadLinks === 0;

  // --- Chemistry & Materials Science PR 2 regression guard (+16 nodes -> 31 Chemistry nodes, 8 SVGs, 4 puzzles, 59 corpus puzzles) ---
  const chemPr2Containers = ["chem-electrochem", "chem-materials", "chem-triage"];
  const chemPr2ElecLeaves = ["chem-redox", "chem-cells", "chem-batteries", "chem-corrosion"];
  const chemPr2MatLeaves = ["chem-crystals-bands", "chem-doping", "chem-dielectrics-polymers", "chem-alloys-thermal"];
  const chemPr2TriageLeaves = ["chem-triage-bonding", "chem-triage-energetics", "chem-triage-batteries", "chem-triage-materials"];
  const chemPr2Leaves = [...chemPr2ElecLeaves, ...chemPr2MatLeaves, ...chemPr2TriageLeaves, "chemlook-electrochem-materials"];
  const chemPr2AllIds = [...chemPr2Containers, ...chemPr2Leaves];
  const chemPr2Parents = {
    "chem-electrochem": "s-chemistry",
    "chem-redox": "chem-electrochem", "chem-cells": "chem-electrochem",
    "chem-batteries": "chem-electrochem", "chem-corrosion": "chem-electrochem",
    "chem-materials": "s-chemistry",
    "chem-crystals-bands": "chem-materials", "chem-doping": "chem-materials",
    "chem-dielectrics-polymers": "chem-materials", "chem-alloys-thermal": "chem-materials",
    "chem-triage": "s-chemistry",
    "chem-triage-bonding": "chem-triage", "chem-triage-energetics": "chem-triage",
    "chem-triage-batteries": "chem-triage", "chem-triage-materials": "chem-triage",
    "chemlook-electrochem-materials": "chemlook",
  };
  const chemPr2DiagSet = new Set(["chem-cells", "chem-batteries", "chem-crystals-bands", "chem-doping", "chem-dielectrics-polymers"]);
  const chemPr2PuzzleModes = {
    "chem-triage-bonding": "slots",
    "chem-triage-energetics": "sort",
    "chem-triage-batteries": "slots",
    "chem-triage-materials": "slots",
  };
  const chemAllNodes = [...byId.values()].filter((n) => rootOfNode(n.id) === "s-chemistry");
  const chemNoSingleChildPr2 = [...chemContainers, ...chemPr2Containers].every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const chemPr2CountsOk =
    chemAllNodes.length === 31 &&
    (childCountsAll.get("chem-electrochem") || 0) === 4 &&
    (childCountsAll.get("chem-materials") || 0) === 4 &&
    (childCountsAll.get("chem-triage") || 0) === 4 &&
    (childCountsAll.get("chemlook") || 0) === 3;
  const chemPr2ContainersOk = chemPr2Containers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== chemPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const chemPr2LeavesOk = chemPr2Leaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== chemPr2Parents[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let chemPr2StarLeaks = 0, chemPr2DeadLinks = 0, chemPr2BadTables = 0;
  let chemPr2DiagCount = 0, chemPr2DiagOk = 0, chemPr2PuzzleCount = 0, chemPr2PuzzleOk = 0;
  for (const id of chemPr2AllIds) {
    const n = byId.get(id);
    if (!n) { chemPr2StarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", bBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) chemPr2BadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); bBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          chemPr2DiagCount += 1;
          const svg = bBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = chemPr2DiagSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) chemPr2DiagOk += 1;
        } else if (bType === "puzzle") {
          chemPr2PuzzleCount += 1;
          const parsed = parsePuzzle(bBuf.join("\n"));
          if (parsed.ok && parsed.puzzle.mode === chemPr2PuzzleModes[id]) {
            const g = gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle));
            if (g.solved && g.score === g.total) chemPr2PuzzleOk += 1;
          }
        }
        inB = false; bType = ""; bBuf = []; continue;
      }
      if (inB) { bBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) chemPr2StarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) chemPr2DeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) chemPr2StarLeaks += 1;
    }
  }
  const sChemExp = String(byId.get("s-chemistry")?.expanded || "");
  const sChemPr2SyncedOk = ["chem-bonding", "chem-energetics", "chem-electrochem", "chem-materials", "chem-triage", "chemlook", "s-chemistry-gloss"].every((id) => sChemExp.includes(`(#${id})`));
  const chemLookSyncedOk = String(byId.get("chemlook")?.expanded || "").includes("(#chemlook-electrochem-materials)");
  const corpusPuzzleModes = {};
  for (const n of byId.values()) {
    for (const m of String(n.expanded || "").matchAll(/:::puzzle\s*\n([\s\S]*?)\n:::/g)) {
      const p = parsePuzzle(m[1]);
      if (p.ok) corpusPuzzleModes[p.puzzle.mode] = (corpusPuzzleModes[p.puzzle.mode] || 0) + 1;
    }
  }
  const chemPr2Ok =
    chemNoSingleChildPr2 && chemPr2CountsOk && chemPr2ContainersOk && chemPr2LeavesOk &&
    (chemDiagCount + chemPr2DiagCount) === 8 && (chemDiagOk + chemPr2DiagOk) === 8 &&
    chemPr2PuzzleCount === 4 && chemPr2PuzzleOk === 4 &&
    corpusPuzzlesTotal === 61 && corpusPuzzlesOk === 61 &&
    corpusPuzzleModes.sort === 33 && corpusPuzzleModes.order === 9 && corpusPuzzleModes.slots === 19 &&
    sChemPr2SyncedOk && chemLookSyncedOk &&
    chemPr2BadTables === 0 && chemPr2StarLeaks === 0 && chemPr2DeadLinks === 0;

  // --- Electrical Signals, Digital & Control expansion guard (+9 nodes -> 47 Electrical, 11 SVGs, 6 puzzles) ---
  const elecSignalsNewIds = [
    "elec-signals-control",
    "elec-opamps", "elec-filters-fourier", "elec-adc-nyquist", "elec-digital-timing", "elec-pid-control",
    "elook-signals-control",
    "elec-triage-signals", "elec-triage-digital-control",
  ];
  const elecSignalsLeaves = elecSignalsNewIds.slice(1);
  const elecSignalsSvgLeaves = ["elec-opamps", "elec-filters-fourier", "elec-adc-nyquist", "elec-pid-control"];
  const elecSignalsTriageLeaves = ["elec-triage-signals", "elec-triage-digital-control"];
  const elecAllNodes = [...byId.values()].filter((n) => {
    let cur = n;
    while (cur) {
      if (cur.id === "s-electrical") return true;
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
    return false;
  });
  const elecSignalsNoSingleChild = elecAllNodes.every((n) => {
    const kids = [...byId.values()].filter((x) => x.parentId === n.id);
    return kids.length !== 1;
  });
  const elecSignalsContainer = byId.get("elec-signals-control");
  const elecSignalsKids = [...byId.values()].filter((x) => x.parentId === "elec-signals-control").map((x) => x.id).sort();
  const elecSignalsContainerOk = Boolean(
    elecSignalsContainer && elecSignalsContainer.parentId === "s-electrical" && elecSignalsContainer.text === undefined &&
    !String(elecSignalsContainer.summary || "").includes("*") &&
    elecSignalsKids.join() === "elec-adc-nyquist,elec-digital-timing,elec-filters-fourier,elec-opamps,elec-pid-control" &&
    (() => {
      const exp = String(elecSignalsContainer.expanded || "");
      const p = parsePracticePairs(exp);
      const dk = dedupeKeyPoints(elecSignalsContainer.keyPoints, splitExpanded(exp).exam);
      return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) &&
        elecSignalsContainer.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
    })()
  );
  const elecSignalsLeavesOk = elecSignalsLeaves.every((id) => {
    const n = byId.get(id);
    const expectParent = id === "elook-signals-control"
      ? "elook"
      : elecSignalsTriageLeaves.includes(id)
        ? "elec-triage"
        : "elec-signals-control";
    if (!n || n.parentId !== expectParent || n.text !== undefined) return false;
    if (String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  let elecTotalSvgs = 0, elecTotalSvgsOk = 0, elecNewSvgsOk = 0;
  for (const n of elecAllNodes) {
    for (const m of String(n.expanded || "").matchAll(/:::diagram[^\n]*\n([\s\S]*?)\n:::/g)) {
      elecTotalSvgs += 1;
      const svg = m[1];
      const ok = /<svg\b[^>]*viewBox\s*=\s*"0 0 720 340"/.test(svg) &&
        !/\bstyle\s*=/.test(svg) && !/<style\b/i.test(svg) && /<\/svg>\s*$/.test(svg.trim());
      if (ok) {
        elecTotalSvgsOk += 1;
        if (elecSignalsSvgLeaves.includes(n.id)) elecNewSvgsOk += 1;
      }
    }
  }
  let elecTotalPuzzles = 0, elecTotalPuzzlesOk = 0;
  for (const n of elecAllNodes) {
    for (const m of String(n.expanded || "").matchAll(/:::puzzle\s*\n([\s\S]*?)\n:::/g)) {
      elecTotalPuzzles += 1;
      const parsed = parsePuzzle(m[1]);
      if (parsed.ok && gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle)).solved) elecTotalPuzzlesOk += 1;
    }
  }
  const elecSignalsNewPuzzlesOk = elecSignalsTriageLeaves.every((id) => {
    const exp = String(byId.get(id)?.expanded || "");
    const ms = exp.match(/:::puzzle\s*\n([\s\S]*?)\n:::/g) || [];
    if (ms.length !== 1) return false;
    const inner = ms[0].replace(/^:::puzzle\s*\n/, "").replace(/\n:::$/, "");
    const parsed = parsePuzzle(inner);
    if (!parsed.ok) return false;
    const expectMode = id === "elec-triage-signals" ? "slots" : "sort";
    const g = gradePuzzle(parsed.puzzle, solvedPlacement(parsed.puzzle));
    return parsed.puzzle.mode === expectMode && g.solved && g.score === g.total;
  });
  let elecSignalsStarLeaks = 0, elecSignalsDeadLinks = 0, elecSignalsBadTables = 0;
  for (const id of [...elecSignalsNewIds, "s-electrical", "elook", "elec-triage"]) {
    const n = byId.get(id);
    if (!n) { elecSignalsStarLeaks += 1; continue; }
    const lines = String(n.expanded || "").replace(/\r\n/g, "\n").split("\n");
    let inF = false, inBlk = false, tRows = [];
    const flushT = () => {
      if (tRows.length >= 2) {
        const ws = tRows.map((r) => splitRow(r).length);
        if (!ws.every((x) => x === ws[0])) elecSignalsBadTables += 1;
      }
      tRows = [];
    };
    for (const raw of lines) {
      const s = raw.trim();
      if (/^```/.test(s) && !inBlk) { inF = !inF; flushT(); continue; }
      if (!inF && /^:::(?:diagram|puzzle)\b/.test(s)) { inBlk = true; flushT(); continue; }
      if (!inF && inBlk && s === ":::") { inBlk = false; continue; }
      if (inF || inBlk) continue;
      if (/^\|.*\|$/.test(s)) tRows.push(s);
      else flushT();
      const plain = inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "");
      if (plain.includes("*")) elecSignalsStarLeaks += 1;
      for (const m of raw.matchAll(/\]\(#([a-z0-9][a-z0-9_-]*)\)/gi)) {
        if (!byId.has(m[1])) elecSignalsDeadLinks += 1;
      }
    }
    flushT();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecSignalsStarLeaks += 1;
    }
  }
  const elecSignalsParentsSyncedOk =
    sElecExp.includes("(#elec-signals-control)") &&
    String(byId.get("elook")?.expanded || "").includes("(#elook-signals-control)") &&
    elookKids.length === 4 &&
    String(byId.get("elec-triage")?.expanded || "").includes("(#elec-triage-signals)") &&
    String(byId.get("elec-triage")?.expanded || "").includes("(#elec-triage-digital-control)") &&
    elecTriageKids.length === 6;
  const elecSignalsOk =
    elecAllNodes.length === 47 &&
    elecSignalsNoSingleChild &&
    elecSignalsContainerOk &&
    elecSignalsLeavesOk &&
    elecTotalSvgs === 11 && elecTotalSvgsOk === 11 && elecNewSvgsOk === 4 &&
    elecTotalPuzzles === 6 && elecTotalPuzzlesOk === 6 && elecSignalsNewPuzzlesOk &&
    elecSignalsParentsSyncedOk &&
    elecSignalsBadTables === 0 && elecSignalsStarLeaks === 0 && elecSignalsDeadLinks === 0;

  // --- Software Engineering & Systems 12th branch guard (15 nodes, 3 SVG schematics) ---
  const sweContainers = ["s-software", "swe-core", "swe-concurrency-data", "swelook"];
  const sweLeaves = [
    "swe-complexity", "swe-data-structures", "swe-memory-runtime", "swe-design-patterns",
    "swe-processes-async", "swe-relational-sql", "swe-transactions-acid", "swe-storage-caching",
    "swelook-core", "swelook-concurrency-data",
  ];
  const sweAllIds = [...sweContainers, ...sweLeaves, "s-software-gloss"];
  const sweParentMap = {
    "s-software": "root",
    "swe-core": "s-software",
    "swe-complexity": "swe-core", "swe-data-structures": "swe-core",
    "swe-memory-runtime": "swe-core", "swe-design-patterns": "swe-core",
    "swe-concurrency-data": "s-software",
    "swe-processes-async": "swe-concurrency-data", "swe-relational-sql": "swe-concurrency-data",
    "swe-transactions-acid": "swe-concurrency-data", "swe-storage-caching": "swe-concurrency-data",
    swelook: "s-software", "swelook-core": "swelook", "swelook-concurrency-data": "swelook",
    "s-software-gloss": "s-software",
  };
  const sweDiagramSet = new Set(["swe-complexity", "swe-data-structures", "swe-processes-async"]);
  const sweNoSingleChild = sweContainers.every((cid) => (childCountsAll.get(cid) || 0) >= 2);
  const sweContainersOk = sweContainers.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== sweParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return /^\|.*\|/m.test(exp) && (!p.ok || p.items.length === 0) && n.keyPoints?.length === 3 && dk.items.length === 3 && dk.droppedExam === 0;
  });
  const sweLeavesOk = sweLeaves.every((id) => {
    const n = byId.get(id);
    if (!n || n.parentId !== sweParentMap[id] || n.text !== undefined || String(n.summary || "").includes("*")) return false;
    const exp = String(n.expanded || "");
    if (!/### Worked example/i.test(exp) || !/^\|.*\|/m.test(exp)) return false;
    const p = parsePracticePairs(exp);
    const dk = dedupeKeyPoints(n.keyPoints, splitExpanded(exp).exam);
    return p.ok && p.items.length === 3 && n.keyPoints?.length === 4 && dk.items.length === 4 && dk.droppedExam === 0;
  });
  const sweGloss = byId.get("s-software-gloss");
  const sweGlossOk = Boolean(
    sweGloss && sweGloss.parentId === "s-software" && sweGloss.text === undefined &&
    !String(sweGloss.summary || "").includes("*") &&
    (() => { const p = parsePracticePairs(String(sweGloss.expanded || "")); return !p.ok || p.items.length === 0; })()
  );
  let sweStarLeaks = 0, sweDeadLinks = 0, sweBadTables = 0, sweDiagCount = 0, sweDiagOk = 0;
  for (const id of sweAllIds) {
    const n = byId.get(id);
    if (!n) { sweStarLeaks += 1; continue; }
    let inF = false, inB = false, bType = "", dBuf = [], tbl = [];
    const flushTbl = () => {
      if (tbl.length) {
        const expected = splitRow(tbl[0]).length;
        if (tbl.length < 2 || tbl.some((r) => splitRow(r).length !== expected)) sweBadTables += 1;
        tbl = [];
      }
    };
    for (const raw of String(n.expanded || "").replace(/\r\n/g, "\n").split("\n")) {
      const s = raw.trim();
      if (!inB && /^```/.test(s)) { flushTbl(); inF = !inF; continue; }
      if (!inF && !inB) {
        const dm = s.match(/^:::\s*(\w+)/);
        if (dm) { flushTbl(); inB = true; bType = dm[1].toLowerCase(); dBuf = []; continue; }
      } else if (inB && s === ":::") {
        if (bType === "diagram") {
          sweDiagCount += 1;
          const svg = dBuf.join("\n").match(/<svg\b[\s\S]*<\/svg>/i)?.[0] || "";
          const open = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
          const st = [];
          let bal = sweDiagramSet.has(id) &&
            /viewBox\s*=\s*"0 0 720 340"/i.test(open) &&
            !/<style\b/i.test(svg) &&
            !/\sstyle\s*=/i.test(svg) &&
            /<title\b/i.test(svg) &&
            /<desc\b/i.test(svg);
          for (const tm of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
            if (tm[4] === "/") continue;
            if (tm[1] === "/") { if (!st.length || st.pop() !== tm[2]) { bal = false; break; } }
            else st.push(tm[2]);
          }
          if (bal && st.length === 0) sweDiagOk += 1;
        }
        inB = false; bType = ""; dBuf = []; continue;
      }
      if (inB) { if (bType === "diagram") dBuf.push(raw); continue; }
      if (inF) continue;
      if (/^\|.*\|/.test(s)) tbl.push(s); else flushTbl();
      if (inline(raw).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) sweStarLeaks += 1;
      for (const m of raw.matchAll(/\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g)) {
        if (!byId.has(m[1])) sweDeadLinks += 1;
      }
    }
    flushTbl();
    for (const kp of n.keyPoints || []) {
      if (inline(kp).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) sweStarLeaks += 1;
    }
  }
  const sweBranchOk =
    sweNoSingleChild && sweContainersOk && sweLeavesOk && sweGlossOk &&
    sweDiagCount === 3 && sweDiagOk === 3 &&
    sweBadTables === 0 && sweStarLeaks === 0 && sweDeadLinks === 0;

  check(
    "decrypted data preserves all 2,921 unique nodes with valid parents and twelve subjects",
    byId.size === 2921 &&
    duplicateIds === 0 &&
    unresolvedParents === 0 &&
    rootKids.join() === "cyber,net,p2,s-ai,s-chemistry,s-computers,s-electrical,s-humanities,s-language,s-logic,s-physics,s-software" &&
    parentsOk
  );
  check("decrypted data has zero non-empty text===tidy duplicates", remainingDups === 0);
  check("every lens nodeId and pbqId resolves cleanly", missingLensIds === 0 && missingLensPbqs === 0);
  check("SY0-801 Batch 1 nodes (c44d-c459) exist under expected parents with valid practice pairs", batch1Ok);
  check("SY0-801 Batch 2 nodes (c45a-c464) exist under expected parents with valid practice pairs", batch2Ok);
  check("SY0-801 Look-Alikes cluster (c470 + c471-c478) exists under cyber with valid 3-pair practice blocks", lookAlikesOk);
  check("SY0-801 25 backfilled legacy nodes have worked examples and valid 3-pair practice blocks", backfillOk);
  check("Hardware reparentings (hw216->hw213, hw141->hw20) leave hw215 as a leaf with 3 practice pairs", hwReparentOk);
  check("Hardware Look-Alikes cluster (hw326 + hw327-hw334) omits text with valid 3-pair practice blocks and keyPoints", hwLookAlikesOk);
  check("Hardware 27 backfilled legacy nodes have worked examples, 3 practice pairs, and non-empty keyPoints", hwBackfillOk);
  check("Hardware deep-dive pillar (hw335 + hw336-hw342) omits text with worked examples, 3 practice pairs, and 100% keyPoints", hwDeepDivesOk);
  check("Networking reparentings leave nm4 (with diagram), nm7, and nm6 as leaves with 3 practice pairs", netReparentOk);
  check("Networking 31 backfilled leaves have worked examples, 3 practice pairs, and 100% keyPoints", netBackfillOk);
  check("Networking Look-Alikes cluster (nlook + 8 nlook-*) omits text with 3 practice pairs and 100% keyPoints", netLookAlikesOk);
  check("Networking deep-dive pillar (ndeep + 6 ndeep-*) omits text with worked examples, 3 practice pairs, and 100% keyPoints", netDeepDivesOk);
  check("Logic reparentings leave log162, log174 (with diagrams), log154, and log186 as leaves with 3 practice pairs", logicReparentOk);
  check("Logic 28 backfilled leaves have worked examples, 3 practice pairs, and 100% keyPoints", logicBackfillOk);
  check("Logic Look-Alikes cluster (llook + 7 llook-*) omits text with 3 practice pairs and 100% keyPoints", logicLookAlikesOk);
  check("Logic hygiene repairs shorten log70 title and leave 0 unclosed-paren keyPoints", logicHygieneOk);
  check("Logic deep-dive pillar (ldeep + 10 ldeep-*) omits text with worked examples, 3 practice pairs, and 100% keyPoints", logicDeepDivesOk);
  check("Humanities reparentings unlock all 17 single-child traps as leaves with 3 practice pairs and 100% keyPoints", humReparentOk);
  check("Humanities hygiene leaves 0 literal ** leaks, 0 malformed keyPoints, clean his89/his158-164 titles, and distinct his166/his204", humHygieneOk);
  check("Humanities 28 backfilled leaves preserve all 9 diagrams with worked examples, 3 practice pairs, and 100% keyPoints", humBackfillOk);
  check("Humanities Look-Alikes cluster (hlook + 7 hlook-*) omits text with tables, 3 practice pairs, and 100% keyPoints", humLookAlikesOk);
  check("Humanities deep-dive pillars (edeep + 5 edeep-*, hdeep + 5 hdeep-*) omit text with worked examples, 3 practice pairs, and 100% keyPoints", humDeepDivesOk);
  check("Biology reparentings unlock all 20 single-child traps (leaving bio51 with 6 kids) with 3 practice pairs and 100% keyPoints", bioReparentOk);
  check("Biology hygiene leaves 0 literal * or ** leaks, 0 malformed keyPoints, and clean bio115/bio131/bio195/bio196 titles", bioHygieneOk);
  check("Biology 28 backfilled leaves preserve all 4 diagrams with worked examples, 3 practice pairs, and 100% keyPoints", bioBackfillOk);
  check("Biology Look-Alikes cluster (blook + 7 blook-*) omits text with tables, 3 practice pairs, and 100% keyPoints", bioLookAlikesOk);
  check("Language reparentings unlock lang168 (lang169->lang162) and relocate lang97->lang1 with 0 single-child traps", langReparentOk);
  check("Language hygiene cleans lang98 title and leaves 0 literal ** leaks, 0 touched * leaks, and 0 broken/dangling keyPoints", langHygieneOk);
  check("Language 28 backfilled leaves (14 p3 + 14 p5) have worked examples, 3 practice pairs, and 100% keyPoints", langBackfillOk);
  check("Language Look-Alikes cluster (langlook + 7 langlook-*) omits text with tables, 3 practice pairs, and 100% keyPoints", langLookAlikesOk);
  check("Language deep-dive pillars (langdeep + 5 langdeep-*, lrndeep + 5 lrndeep-*) omit text with worked examples, 3 practice pairs, and 100% keyPoints, and 0 star leaks", langDeepDivesOk);
  check("Biology deep-dive leaves (12 bdeep-* across 6 sub-pillars of 4 kids) omit text with worked examples, 3 practice pairs, and 100% keyPoints, and 0 star leaks", bioDeepDivesOk);
  check("Mathematics p8 upgrade (mat1-mat17 worked examples/100% KP + mdeep + 6 mdeep-*) preserves diagrams/puzzle with 0 star leaks", mathUpgradeOk);
  check("Electrical Science 8th branch (21 nodes: s-electrical, 5 containers, 14 leaves, glossary) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 star leaks, and 0 dead links", elecBranchOk);
  check("Electrical Science PR 2 (11 nodes: elec-machines + 5, elec-semi + 4, 7 SVG diagrams) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", elecPr2Ok);
  check("Electrical Science PR 3 (elook-machines-semi + elec-triage + 4 interactive :::puzzle leaves + synced s-electrical/elook)", elecPr3Ok);
  check("corpus-wide hygiene across all 2,921 nodes: 0 colon titles, 0 unclosed-paren/odd-bold/truncated/star-leak keyPoints, 100% Practice on substantive leaves (incl. c44a)", corpusHygieneOk);
  check("Hardware p0 tree rescue: 17 reparentings, 17 Practice-backfilled leaves, 4 remaining single-child P=0 nodes, 0 chains", hwTreeRescueOk);
  check("Final corpus polish: 0 stacked chains, trap1=18 (logic=0), 19 Practice backfills, starLk=3, 118/118 style-free balanced SVGs", finalPolishOk);
  check("Applied Physics 9th branch (15 nodes: s-physics, 3 containers, 10 leaves, glossary, 3 SVG schematics) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", phyBranchOk);
  check("Applied Physics PR 2 (+16 nodes -> 31 Physics nodes: phy-waves, phy-fluids, phylook-waves-fluids, phy-triage + 4 puzzles, 8/8 Physics SVGs, 61/61 corpus puzzles, synced s-physics/phylook)", phyPr2Ok);
  check("Artificial Intelligence 10th branch (15 nodes: s-ai, 3 containers, 10 leaves, glossary, 3 SVG schematics) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", aiBranchOk);
  check("Artificial Intelligence PR 2 (+10 nodes -> 25+ AI nodes: ai-transformers + 4, ai-systems + 4, 6/6 PR1-2 AI SVGs, synced s-ai) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", aiPr2Ok);
  check("Artificial Intelligence PR 3 (+11 nodes -> 36 AI nodes: ai-engineering + 4, ailook-systems-agents, ai-triage + 4 puzzles, 8/8 AI SVGs, 61/61 corpus puzzles, synced s-ai/ailook)", aiPr3Ok);
  check("Chemistry & Materials Science 11th branch (15 nodes: s-chemistry, 3 containers, 10 leaves, glossary, 3 SVG schematics) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", chemBranchOk);
  check("Chemistry & Materials Science PR 2 (+16 nodes -> 31 Chemistry nodes: chem-electrochem + 4, chem-materials + 4, chemlook-electrochem-materials, chem-triage + 4 puzzles, 8/8 Chemistry SVGs, 61/61 corpus puzzles [33/9/19], synced s-chemistry/chemlook)", chemPr2Ok);
  check("Electrical Signals, Digital & Control (+9 nodes -> 47 Electrical nodes: elec-signals-control + 5, elook-signals-control, 2 triage puzzles, 11/11 Electrical SVGs, 6/6 Electrical puzzles, synced s-electrical/elook/elec-triage)", elecSignalsOk);
  check("Software Engineering & Systems 12th branch (15 nodes: s-software, 3 containers, 10 leaves, glossary, 3 SVG schematics) omits text with worked examples, 3 practice pairs, 100% keyPoints, 0 bad tables, 0 star leaks, and 0 dead links", sweBranchOk);
  // --- STEM & AI Exam Sidecar Pack regression guard (+60 MCQs -> 110, +6 PBQs -> 21) ---
  const mcqsEnc = JSON.parse(await readFile(join(dataDir, "mcqs.enc.json"), "utf8"));
  const mcqsRaw = await decryptJson(key, mcqsEnc, MCQ_AAD);
  const mcqsNorm = normalizeMcqPack(mcqsRaw);
  const stemMcqSubjects = ["physics", "ai", "chemistry"];
  const stemMcqCounts = { physics: 0, ai: 0, chemistry: 0 };
  const stemMcqIds = new Set();
  let stemMcqDupes = 0, stemMcqDead = 0, stemMcqBad = 0, stemMcqStarLeaks = 0;
  const stemAnsDist = { physics: [0, 0, 0, 0], ai: [0, 0, 0, 0], chemistry: [0, 0, 0, 0] };
  for (const q of mcqsNorm.questions) {
    if (stemMcqIds.has(q.id)) stemMcqDupes += 1;
    stemMcqIds.add(q.id);
    const subj = stemMcqSubjects.find((s) => q.exams.includes(s));
    if (!subj) continue;
    stemMcqCounts[subj] += 1;
    stemAnsDist[subj][q.answer] += 1;
    if (!TRAP_TYPES.includes(q.trapType) || q.options.length !== 4 || q.rationales.length !== 4 || !q.nodeIds.length) stemMcqBad += 1;
    for (const opt of q.options) if (/\b(all|none)\s+of\s+the\s+above\b/i.test(opt)) stemMcqBad += 1;
    for (const nid of q.nodeIds) if (!byId.has(nid)) stemMcqDead += 1;
    for (const txt of [q.stem, ...q.options, ...q.rationales]) {
      if (inline(txt).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) stemMcqStarLeaks += 1;
    }
  }
  const stemPbqIds = [
    "pbq-16-physics-thermal-fluid",
    "pbq-17-physics-waves-optics-em",
    "pbq-18-ai-gpu-inference-sizing",
    "pbq-19-ai-rag-agent-security",
    "pbq-20-chem-energetics-kinetics-buffers",
    "pbq-21-chem-battery-corrosion-materials",
  ];
  const stemPbqCounts = { PHYSICS: 0, AI: 0, CHEMISTRY: 0 };
  let stemPbqPerturbOk = true;
  let stemPbqOptionClean = true;
  for (const s of pbqs.scenarios) {
    for (const e of s.exams || []) if (e in stemPbqCounts) stemPbqCounts[e] += 1;
    let wrongResp;
    if (s.type === "order") wrongResp = s.answer.slice().reverse();
    else if (s.type === "triage" || s.type === "select") wrongResp = [];
    else {
      wrongResp = { ...s.answer };
      const k0 = Object.keys(wrongResp)[0];
      const pool = s.type === "config" ? (s.items.find((it) => it.id === k0)?.options || []) : (s.options || []);
      const alt = pool.find((o) => o.id !== wrongResp[k0]);
      wrongResp[k0] = alt ? alt.id : "__wrong__";
    }
    const gBad = gradePbq(s, wrongResp);
    if (gBad.exact || gBad.pct >= 100) stemPbqPerturbOk = false;
    if (stemPbqIds.includes(s.id)) {
      for (const it of s.items || []) {
        for (const o of it.options || []) {
          if (String(o.label).includes("`") || String(o.label).includes("*")) stemPbqOptionClean = false;
        }
      }
    }
  }
  const stemExamPackOk =
    (mcqsRaw.questions || []).length >= 110 &&
    mcqsNorm.questions.length >= 110 &&
    stemMcqCounts.physics === 20 &&
    stemMcqCounts.ai === 20 &&
    stemMcqCounts.chemistry === 20 &&
    stemMcqSubjects.every((s) => stemAnsDist[s].every((n) => n === 5)) &&
    stemMcqDupes === 0 && stemMcqDead === 0 && stemMcqBad === 0 && stemMcqStarLeaks === 0 &&
    pbqs.scenarios.length >= 21 &&
    stemPbqCounts.PHYSICS === 2 &&
    stemPbqCounts.AI === 2 &&
    stemPbqCounts.CHEMISTRY === 2 &&
    stemPbqIds.every((id) => pbqById.has(id)) &&
    missingPbqRefs === 0 && pbqSelfGradeOk && stemPbqPerturbOk && stemPbqOptionClean;

  // --- Electrical Science Exam Sidecar Pack regression guard (+20 MCQs -> 130, +2 PBQs -> 23) ---
  const elecMcqs = mcqsNorm.questions.filter((q) => q.exams.includes("electrical"));
  const elecAnsDist = [0, 0, 0, 0];
  const elecDomCounts = { "1.0": 0, "2.0": 0, "3.0": 0, "4.0": 0 };
  const elecCoveredNodes = new Set();
  let elecMcqDead = 0, elecMcqBad = 0, elecMcqStarLeaks = 0, elecMcqSkewed = 0;
  for (const q of elecMcqs) {
    elecAnsDist[q.answer] += 1;
    if (q.domain in elecDomCounts) elecDomCounts[q.domain] += 1;
    if (!TRAP_TYPES.includes(q.trapType) || q.options.length !== 4 || q.rationales.length !== 4 || !q.nodeIds.length) elecMcqBad += 1;
    const lens = q.options.map((o) => o.length);
    const sorted = lens.slice().sort((a, b) => b - a);
    if (lens[q.answer] === sorted[0] && sorted[0] / sorted[1] > 1.35) elecMcqSkewed += 1;
    for (const opt of q.options) if (/\b(all|none)\s+of\s+the\s+above\b/i.test(opt)) elecMcqBad += 1;
    for (const nid of q.nodeIds) {
      if (!byId.has(nid) || rootOfNode(nid) !== "s-electrical") elecMcqDead += 1;
      elecCoveredNodes.add(nid);
    }
    for (const txt of [q.stem, ...q.options, ...q.rationales]) {
      if (inline(txt).replace(/<code[\s\S]*?<\/code>/g, "").replace(/<[^>]+>/g, "").includes("*")) elecMcqStarLeaks += 1;
    }
  }
  const elecPbqIds = [
    "pbq-22-elec-circuits-ac-cables",
    "pbq-23-elec-protection-semiconductors-triage",
  ];
  const elecPbqs = pbqs.scenarios.filter((s) => s.exams?.includes("ELECTRICAL"));
  let elecPbqOptionClean = true;
  for (const s of elecPbqs) {
    for (const rid of s.relatedNodeIds || []) {
      if (!byId.has(rid) || rootOfNode(rid) !== "s-electrical") elecMcqDead += 1;
      elecCoveredNodes.add(rid);
    }
    for (const it of s.items || []) {
      for (const o of it.options || []) {
        if (String(o.label).includes("`") || String(o.label).includes("*")) elecPbqOptionClean = false;
      }
    }
  }
  const elecSubLeaves = [...byId.values()]
    .filter((n) => rootOfNode(n.id) === "s-electrical" && (childCountsAll.get(n.id) || 0) === 0 && !n.id.endsWith("-gloss") && !elecSignalsLeaves.includes(n.id))
    .map((n) => n.id);
  const electricalExamPackOk =
    (mcqsRaw.questions || []).length === 130 &&
    mcqsNorm.questions.length === 130 &&
    elecMcqs.length === 20 &&
    elecMcqs.every((q, i) => q.id === `mcq-elec-${String(i + 1).padStart(3, "0")}`) &&
    elecAnsDist.every((n) => n === 5) &&
    Object.values(elecDomCounts).every((n) => n === 5) &&
    elecSubLeaves.length === 28 &&
    elecSubLeaves.every((id) => elecCoveredNodes.has(id)) &&
    elecMcqDead === 0 && elecMcqBad === 0 && elecMcqStarLeaks === 0 && elecMcqSkewed === 0 &&
    pbqs.scenarios.length === 23 &&
    elecPbqs.length === 2 &&
    elecPbqIds.every((id) => pbqById.has(id)) &&
    missingPbqRefs === 0 && pbqSelfGradeOk && stemPbqPerturbOk && elecPbqOptionClean;

  check(
    "pbqs.enc.json has 23 valid self-grading scenarios including Batch 1, Batch 2, STEM/AI & Electrical PBQs",
    pbqs.scenarios.length === 23 &&
    missingPbqRefs === 0 &&
    pbqSelfGradeOk &&
    pbqById.has("pbq-11-iam-hardening") &&
    pbqById.has("pbq-12-vuln-triage") &&
    pbqById.has("pbq-13-soar-ai-guardrails") &&
    pbqById.has("pbq-14-change-management") &&
    pbqById.has("pbq-15-security-awareness") &&
    stemPbqIds.every((id) => pbqById.has(id)) &&
    elecPbqIds.every((id) => pbqById.has(id))
  );
  check(
    "STEM & AI Exam Sidecar Pack: +60 MCQs (20 physics/20 ai/20 chemistry) & +6 PBQs (2 each, exact + negative grade) with 0 dupes, 0 dead links, and 0 star leaks",
    stemExamPackOk
  );
  check(
    "Electrical Science Exam Sidecar Pack: +20 MCQs (130 total, 28/28 leaf coverage, 5/5/5/5 balance, 0 skewed) & +2 PBQs (23/23 exact + negative grade) with 0 dead links and 0 star leaks",
    electricalExamPackOk
  );
  const malformedTables = [];
  for (const node of byId.values()) {
    for (const field of ["text", "tidy", "expanded"]) {
      const lines = String(node[field] || "").replace(/\r\n/g, "\n").split("\n");
      let inFence = false;
      let inBlock = false;
      for (let i = 0; i < lines.length; i += 1) {
        const s = lines[i].trim();
        if (/^```/.test(s)) { inFence = !inFence; continue; }
        if (!inFence && /^:::\s*\w+/.test(s)) { inBlock = true; continue; }
        if (!inFence && inBlock && s === ":::") { inBlock = false; continue; }
        if (inFence || inBlock) continue;
        if (s.startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
          const rows = [];
          let j = i;
          while (j < lines.length && lines[j].trim().startsWith("|")) {
            const cells = splitRow(lines[j]);
            const sep = cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s/g, "")));
            rows.push({ cells, sep });
            j += 1;
          }
          const nonSep = rows.filter((r) => !r.sep);
          const colSet = new Set(nonSep.map((r) => r.cells.length));
          const emptyHeaderTail = nonSep.length > 0 && nonSep[0].cells.at(-1) === "";
          const emptyTrailRows = nonSep.filter((r) => r.cells.at(-1) === "").length;
          if (colSet.size > 1 || emptyHeaderTail || emptyTrailRows >= 3) {
            malformedTables.push(`${node.id}.${field}@L${i + 1}`);
          }
          i = j - 1;
        }
      }
    }
  }
  check("decrypted corpus has zero malformed or merged Markdown tables", malformedTables.length === 0);
  check("SY0-801 lens reflects Batch 1 & 2 objective node and PBQ mappings", lensCountsOk);
}
