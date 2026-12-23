// Self-tests for UI Overhaul Part 2: study metrics, outline filters, command palette, and real c45a accordions.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { check, root, srsCard } from "./harness.mjs";
import { keyPointsCardId, parsePracticePairs } from "../js/cards.js";
import { b64ToBytes, decryptJson, deriveKey } from "../js/crypto.js";
import { buildIndex } from "../js/model.js";
import { renderStudyLayers } from "../js/notes.js";
import { queryPalette } from "../js/palette-search.js";
import { filterOutlineIds, lensNodeSet, nodeMasteryMap, resolveActiveLens, subjectMastery, sy0801NodeSet } from "../js/study-metrics.js";

export async function runUxPart2() {
  // 1. Command Palette multi-source matching
  const sampleLensPack = {
    version: 1,
    lenses: [
      {
        id: "sy0-801",
        exam: "SY0-801",
        title: "Security+ SY0-801",
        domains: [
          {
            id: "2.0",
            title: "Threats, Vulnerabilities, and Attacks",
            weight: 24,
            objectives: [
              { id: "2.6", title: "AI and ML Threats", nodeIds: ["c44c"], pbqIds: [] },
              { id: "4.5", title: "Identity and Access Management (IAM)", nodeIds: ["c123"], pbqIds: ["pbq-11-iam-hardening"] },
            ],
          },
        ],
      },
    ],
  };
  const samplePbqs = [
    { id: "pbq-11-iam-hardening", title: "IAM Hardening & Passkeys", domain: "4.0", type: "config", prompt: "Configure phishing-resistant MFA." },
    { id: "pbq-12-vuln-triage", title: "Vulnerability Scan Triage", domain: "4.0", type: "triage", prompt: "Prioritize KEV findings." },
  ];
  const sampleGlossary = [
    { slug: "iam", title: "IAM", expand: "Identity and Access Management", senses: [{ def: "Framework of policies and controls." }] },
    { slug: "kev", title: "KEV", expand: "Known Exploited Vulnerabilities", senses: [{ def: "CISA catalog." }] },
  ];
  const pal = queryPalette({
    query: "iam",
    topicHits: [{ id: "c123", title: "IAM Overview", summary: "Identity basics", subjectTitle: "Cybersecurity" }],
    pbqs: samplePbqs,
    lensPack: sampleLensPack,
    glossaryEntries: sampleGlossary,
  });
  check(
    "command palette aggregates Topics, PBQs, SY0-801 Objectives, and Glossary in flat order",
    pal.groups.map((g) => g.id).join(",") === "topics,pbqs,objectives,glossary" &&
    pal.flat.length === 4 &&
    pal.flat[0].kind === "topic" && pal.flat[0].flatIndex === 0 &&
    pal.flat[1].kind === "pbq" && pal.flat[1].badge === "PBQ" && pal.flat[1].id === "pbq-11-iam-hardening" &&
    pal.flat[2].kind === "objective" && pal.flat[2].badge === "SY0-801" && pal.flat[2].id === "4.5" &&
    pal.flat[3].kind === "glossary" && pal.flat[3].badge === "Glossary" && pal.flat[3].id === "iam"
  );

  const palObj = queryPalette({ query: "2.6", lensPack: sampleLensPack });
  check(
    "command palette matches SY0-801 objective IDs directly",
    palObj.flat.length === 1 && palObj.flat[0].kind === "objective" && palObj.flat[0].id === "2.6"
  );

  const palExpanded = queryPalette({
    query: "iam",
    lensPack: {
      lenses: [
        {
          id: "sy0-801",
          exam: "SY0-801",
          domains: [
            { id: "4.0", title: "Security Operations", objectives: [{ id: "4.5", title: "Identity and access management" }] },
          ],
        },
      ],
    },
    expandAbbr: (raw) => (raw === "iam" ? ["Identity and Access Management"] : []),
  });
  check(
    "command palette expandAbbr matches acronyms to full SY0-801 objective titles",
    palExpanded.flat.length === 1 && palExpanded.flat[0].kind === "objective" && palExpanded.flat[0].id === "4.5"
  );

  const palEmpty = queryPalette({ query: "", pbqs: samplePbqs, lensPack: sampleLensPack, glossaryEntries: sampleGlossary });
  check(
    "command palette empty query offers PBQ quick picks without dumping objectives/glossary",
    palEmpty.groups.length === 1 && palEmpty.groups[0].id === "pbqs" && palEmpty.flat.length === 2
  );

  // 2. Outline filter & ancestor preservation
  const tree = buildIndex([
    { id: "root", title: "Cyber", parentId: null },
    { id: "grpA", title: "Group A", parentId: "root", keyPoints: ["One."] },
    { id: "subA", title: "Sub A", parentId: "grpA" },
    { id: "leaf1", title: "Leaf 1", parentId: "subA", keyPoints: ["Alpha.", "Beta."] },
    { id: "grpB", title: "Group B", parentId: "root" },
    { id: "leaf2", title: "Leaf 2", parentId: "grpB", keyPoints: ["Gamma."] },
  ]);
  const filtered = filterOutlineIds(tree, "root", new Set(["leaf1"]));
  const emptyFilter = filterOutlineIds(tree, "root", new Set(["missing"]));
  check(
    "filterOutlineIds keeps ancestor folders and excludes unmatched branches",
    filtered.matchedCount === 1 &&
    filtered.keep.has("root") &&
    filtered.keep.has("grpA") &&
    filtered.keep.has("subA") &&
    filtered.keep.has("leaf1") &&
    !filtered.keep.has("grpB") &&
    !filtered.keep.has("leaf2") &&
    emptyFilter.matchedCount === 0 &&
    emptyFilter.keep.size === 0
  );

  // 3. Subject mastery & node mastery status dots
  const now = Date.parse("2026-12-23T12:00:00Z");
  const records = {
    [keyPointsCardId("leaf1")]: srsCard({ interval: 30, lastGrade: "good", due: now + 86400_000 * 10, last: now - 86400_000 }),
    [keyPointsCardId("grpA")]: srsCard({ interval: 2, lastGrade: "good", due: now + 86400_000 * 2, last: now - 86400_000 }),
  };
  const sm = subjectMastery(tree, "root", records, now);
  const nm = nodeMasteryMap(tree, "root", records, now);
  check(
    "subjectMastery and nodeMasteryMap classify unseen, learning, and mature cards",
    sm.total === 3 &&
    sm.mature === 1 &&
    sm.reviewed === 2 &&
    sm.pct === Math.round((100 + 55 + 0) / 3) &&
    nm.get("leaf1") === "mature" &&
    nm.get("grpA") === "learning" &&
    nm.get("leaf2") === "unseen"
  );

  const sy = sy0801NodeSet(sampleLensPack);
  check("sy0801NodeSet collects mapped nodeIds across domains", sy.nodeIds.has("c44c") && sy.nodeIds.has("c123"));

  // 3b. 3-lens switching helpers & multi-lens Command Palette
  const multiLensPack = {
    version: 1,
    lenses: [
      ...sampleLensPack.lenses,
      {
        id: "sy0-701",
        exam: "SY0-701",
        title: "Security+ SY0-701",
        domains: [{ id: "1.0", title: "General Security Concepts", weight: 12, objectives: [{ id: "1.1", title: "Security controls", nodeIds: ["c10"], pbqIds: [] }] }],
      },
      {
        id: "cs0-003",
        exam: "CS0-003",
        title: "CompTIA CySA+ CS0-003",
        domains: [
          { id: "1.0", title: "Security Operations", weight: 33, objectives: [{ id: "1.4", title: "Compare and contrast threat-intelligence and threat-hunting concepts.", nodeIds: ["c310"], pbqIds: [] }] },
          { id: "3.0", title: "Incident Response and Management", weight: 20, objectives: [{ id: "3.1", title: "Attack methodology frameworks", nodeIds: ["c311"], pbqIds: [] }] },
        ],
      },
    ],
  };
  check(
    "resolveActiveLens defaults to SY0-801 when unset and honors explicit cs0-003 preference",
    resolveActiveLens(multiLensPack, "", "801")?.id === "sy0-801" &&
    resolveActiveLens(multiLensPack, "cs0-003", "801")?.id === "cs0-003" &&
    resolveActiveLens(multiLensPack, "sy0-701", "801")?.id === "sy0-701" &&
    lensNodeSet(multiLensPack, "cs0-003", "801").code === "CS0-003" &&
    lensNodeSet(multiLensPack, "cs0-003", "801").nodeIds.has("c310")
  );
  const palCysa = queryPalette({ query: "threat hunting", lensPack: multiLensPack, activeLensId: "sy0-801" });
  const palCysaId = queryPalette({ query: "cs0-003 3.1", lensPack: multiLensPack, activeLensId: "sy0-801" });
  check(
    "command palette finds CS0-003 objectives even while SY0-801 is active",
    palCysa.flat.some((x) => x.kind === "objective" && x.lensId === "cs0-003" && x.id === "1.4" && x.badge === "CS0-003") &&
    palCysaId.flat[0]?.kind === "objective" &&
    palCysaId.flat[0]?.lensId === "cs0-003" &&
    palCysaId.flat[0]?.id === "3.1"
  );

  // 4. Real corpus check on c45a, cs0-003 lens, and pbqs.enc.json when KC_PASSPHRASE is available
  const pass = process.env.KC_PASSPHRASE || "";
  if (pass) {
    const idxFile = JSON.parse(await readFile(join(root, "data/index.json"), "utf8"));
    const key = await deriveKey(pass, b64ToBytes(idxFile.kdf.salt), idxFile.kdf.iterations, false);
    const cyberEntry = idxFile.branches.find((b) => b.id === "cybersecurity");
    const enc = JSON.parse(await readFile(join(root, "data", cyberEntry.file), "utf8"));
    const data = await decryptJson(key, enc, cyberEntry.id);
    const nodes = Array.isArray(data) ? data : data.nodes;
    const c45a = nodes.find((n) => n.id === "c45a");
    const c45aHtml = c45a ? renderStudyLayers(c45a) : "";
    const c45aPairs = c45a ? parsePracticePairs(c45a.expanded || "") : { items: [] };
    check(
      "real node c45a renders 3 collapsed Practice accordions and parsePracticePairs extracts 3 pairs",
      Boolean(c45a) &&
      c45aPairs.items.length === 3 &&
      (c45aHtml.match(/<details class="practice-item">/g) || []).length === 3 &&
      !c45aHtml.includes('<details class="practice-item" open')
    );

    const allNodeIds = new Set();
    for (const branch of idxFile.branches) {
      const bEnc = JSON.parse(await readFile(join(root, "data", branch.file), "utf8"));
      const bData = await decryptJson(key, bEnc, branch.id);
      for (const n of Array.isArray(bData) ? bData : bData.nodes) allNodeIds.add(n.id);
    }
    const lensEnc = JSON.parse(await readFile(join(root, "data/lenses.enc.json"), "utf8"));
    const lensPack = await decryptJson(key, lensEnc, "lenses");
    const pbqEnc = JSON.parse(await readFile(join(root, "data/pbqs.enc.json"), "utf8"));
    const pbqPack = await decryptJson(key, pbqEnc, "pbqs");
    const pbqIds = new Set((pbqPack.scenarios || []).map((s) => s.id));
    const lensIds = (lensPack.lenses || []).map((l) => l.id);
    const cysa = (lensPack.lenses || []).find((l) => l.id === "cs0-003");
    const cysaWeights = (cysa?.domains || []).map((d) => d.weight);
    const cysaObjs = (cysa?.domains || []).flatMap((d) => d.objectives || []);
    const cysaMissingNodes = cysaObjs.flatMap((o) => o.nodeIds || []).filter((id) => !allNodeIds.has(id));
    const cysaMissingPbqs = cysaObjs.flatMap((o) => o.pbqIds || []).filter((id) => !pbqIds.has(id));
    const cysaPbqTagged = (pbqPack.scenarios || []).filter((s) => Array.isArray(s.exams) && s.exams.includes("CS0-003")).length;
    check(
      "real corpus has sy0-801, sy0-701, and valid cs0-003 lens (33/30/20/17, 15 objs, 14 CS0-003 PBQs)",
      lensIds.includes("sy0-801") &&
      lensIds.includes("sy0-701") &&
      Boolean(cysa) &&
      cysaWeights.join(",") === "33,30,20,17" &&
      cysaObjs.length === 15 &&
      cysaObjs.every((o) => (o.nodeIds || []).length >= 5) &&
      cysaMissingNodes.length === 0 &&
      cysaMissingPbqs.length === 0 &&
      (pbqPack.scenarios || []).length === 15 &&
      cysaPbqTagged === 14
    );
  }
}
