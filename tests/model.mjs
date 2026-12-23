import { check, root } from "./harness.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { decryptJson, deriveKey } from "../js/crypto.js";
import { assignSides, boxesOverlap, layoutMap } from "../js/layout.js";
import { buildIndex, editCount, emptyEdits, filterHidesChildren, idsPassingDocFilter, materialize, normalizeEdits, normalizeNode, searchBlob, subtreeIds, wouldCycle } from "../js/model.js";
import { formatInlineBold, renderKeyTerms, renderNotes } from "../js/notes.js";
import { parseHash } from "../js/route.js";
import { allocateMockQuestions, domainsForVersion } from "../js/cards.js";

export async function runModel() {
  check("SY0-801 and SY0-701 domains", domainsForVersion("801")[1].label.includes("Attacks (24%)") && domainsForVersion("701")[1].label.includes("Mitigations (22%)"));

  function plenty(domains, n = 1000) {
    const avail = {};
    for (const d of domains) avail[d.id] = n;
    return avail;
  }
  function drawnOf(domains, total, available) {
    return allocateMockQuestions(domains, total, available).map((row) => row.drawn);
  }
  function weightSum(domains) {
    return domains.reduce((sum, d) => sum + d.weight, 0);
  }
  const sy801 = domainsForVersion("801");
  const sy701 = domainsForVersion("701");
  const full801 = drawnOf(sy801, 90, plenty(sy801));
  const full701 = drawnOf(sy701, 90, plenty(sy701));
  check("SY0-801 full mock weights", full801.join() === "14,22,17,24,13" && full801.reduce((a, b) => a + b, 0) === 90);
  check("SY0-701 full mock weights", full701.join() === "11,20,16,25,18" && full701.reduce((a, b) => a + b, 0) === 90);
  check("SY0-801 and SY0-701 proportions differ", full801.join() !== full701.join());
  check("quick and half mocks follow each blueprint",
    drawnOf(sy801, 25, plenty(sy801)).join() === "4,6,5,7,3"
    && drawnOf(sy701, 25, plenty(sy701)).join() === "3,6,4,7,5"
    && drawnOf(sy801, 45, plenty(sy801)).join() === "7,11,9,12,6"
    && drawnOf(sy701, 45, plenty(sy701)).join() === "5,10,8,13,9");
  for (const [label, domains, total, got] of [
    ["801/90", sy801, 90, full801],
    ["701/90", sy701, 90, full701],
    ["801/25", sy801, 25, drawnOf(sy801, 25, plenty(sy801))],
    ["701/45", sy701, 45, drawnOf(sy701, 45, plenty(sy701))],
  ]) {
    const sum = weightSum(domains);
    const close = got.every((n, i) => Math.abs(n - Math.round((total * domains[i].weight) / sum)) <= 1);
    check(`mock share within one seat (${label})`, close);
  }
  const scarce = { "sy0-d1": 100, "sy0-d2": 100, "sy0-d3": 100, "sy0-d4": 2, "sy0-d5": 100 };
  const capped = allocateMockQuestions(sy801, 25, scarce);
  check("mock caps a short domain and redistributes",
    capped.map((row) => row.drawn).join() === "5,8,6,2,4"
    && capped.every((row) => row.drawn <= row.available)
    && capped.reduce((sum, row) => sum + row.drawn, 0) === 25);
  const tiny = plenty(sy801, 2);
  const short = allocateMockQuestions(sy801, 90, tiny);
  check("mock draws only what exists",
    short.every((row) => row.drawn === 2)
    && short.reduce((sum, row) => sum + row.drawn, 0) === 10);
  const emptyDomain = { "sy0-d1": 80, "sy0-d2": 0, "sy0-d3": 80, "sy0-d4": 80, "sy0-d5": 80 };
  const skipped = allocateMockQuestions(sy701, 25, emptyDomain);
  check("mock gives nothing to an empty domain",
    skipped.find((row) => row.id === "sy0-d2").drawn === 0
    && skipped.every((row) => row.drawn <= row.available)
    && skipped.reduce((sum, row) => sum + row.drawn, 0) === 25);
  check("malformed legacy hash safe", parseHash("#%E0%A4%A", { index: buildIndex([{ id: "root", title: "Root", parentId: null }]), subjects: [] }).mode === "overview");

  const base = [
    { id: "root", title: "Root", parentId: null, summary: "", text: "", docs: [], tags: [] },
    { id: "a", title: "A", parentId: "root", summary: "old", text: "body", docs: ["OV"], tags: [] },
    { id: "b", title: "B", parentId: "a", summary: "", text: "", docs: [], tags: ["glossary"] },
  ];
  const edits = normalizeEdits({
    added: [{ id: "n1", title: "New", parentId: "a", summary: "", text: "fresh", docs: [], tags: [] }],
    changed: { a: { summary: "new", parentId: "root" } },
    deleted: ["b"],
  });
  let nodes = materialize(base, edits);
  let index = buildIndex(nodes);
  check("edit apply", index.byId.get("a").summary === "new" && index.byId.has("n1") && !index.byId.has("b"));
  check("cycle", wouldCycle(index, "a", "n1") === true && wouldCycle(index, "n1", "root") === false);
  check("subtree", subtreeIds(index, "a").sort().join() === ["a", "n1"].sort().join());
  const keep = idsPassingDocFilter(index, "OV");
  check("doc filter", keep.has("a") && keep.has("root") && !keep.has("n1"));
  check("filter hides children", filterHidesChildren(index, keep, "root") === false);
  check("filter hides bare branch", filterHidesChildren(index, keep, "a") === true);
  check("filter hides root-only", filterHidesChildren(index, new Set(["root"]), "root") === true);
  check("filter hides when off", filterHidesChildren(index, null, "root") === false);
  check("edit count", editCount(edits) === 3 && editCount(emptyEdits()) === 0);

  const withTerms = normalizeNode({
    id: "kt", title: "Key terms test", parentId: "root",
    keyTerms: [
      { term: "CFA (checkpoint-factor admission)", def: "Two different factor types.", link: "c48" },
      { term: "  ", def: "skip" },
      { def: "no term" },
    ],
  });
  check("keyTerms kept", Array.isArray(withTerms.keyTerms) && withTerms.keyTerms.length === 1 && withTerms.keyTerms[0].link === "c48");
  check("keyTerms dropped when empty", !("keyTerms" in normalizeNode({ id: "x", title: "X" })));
  const ktBlob = searchBlob(withTerms);
  check("searchBlob includes keyTerms", ktBlob.includes("checkpoint-factor admission") && ktBlob.includes("two different factor types"));
  const ktHtml = renderKeyTerms(withTerms);
  check("renderKeyTerms block", ktHtml.includes("key-terms") && ktHtml.includes("open") && ktHtml.includes("c48") && ktHtml.includes("Two different factor types."));
  check("renderKeyTerms empty", renderKeyTerms({ id: "z" }) === "");

  const naclDef = "On a practice bench, a **security group** is a sticky, desk-level permit card; a **network ACL** is a one-shot, aisle-level numbered card and must list both inbound and outbound rows.";
  const naclHtml = renderKeyTerms({
    id: "nacl",
    keyTerms: [{ term: "Subnet filter vs instance filter", def: naclDef, link: "ncloud-vpc" }],
  });
  check(
    "renderKeyTerms renders glossary bold and escapes other HTML",
    naclHtml.includes("<strong>security group</strong>") &&
    naclHtml.includes("<strong>network ACL</strong>") &&
    !naclHtml.includes("**security group**") &&
    formatInlineBold("a **<script>alert(1)</script>** x").includes("<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong>") &&
    formatInlineBold("for example ***-**-1234)").includes("***-**-1234)") &&
    !formatInlineBold("for example ***-**-1234)").includes("<strong>")
  );

}
export async function runPrivateCorpus() {
  const catalogPath = join(root, "data", "index.json");
  try {
    const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
    let hasSample = true;
    try { await readFile(join(root, "sample-data", "tree.json")); } catch { hasSample = false; }
    if (hasSample) {
      const demoKey = await deriveKey("open-sesame", Buffer.from(catalog.kdf.salt, "base64"), catalog.kdf.iterations, true);
      for (const branch of catalog.branches) {
        const payload = JSON.parse(await readFile(join(root, "data", branch.file), "utf8"));
        const plain = await decryptJson(demoKey, payload, branch.id);
        const expected = JSON.parse(await readFile(join(root, "sample-data", `${branch.id}.json`), "utf8"));
        check(`committed ${branch.id} matches sample`, JSON.stringify(plain) === JSON.stringify(expected));
      }
    } else {
      for (const branch of catalog.branches) {
        const payload = JSON.parse(await readFile(join(root, "data", branch.file), "utf8"));
        check(`committed ${branch.id} envelope valid`, payload.v === 1 && payload.alg === "AES-GCM" && typeof payload.iv === "string" && typeof payload.ciphertext === "string");
      }
    }
  } catch (err) {
    check(`committed catalog (${err.message})`, false);
  }

  const privateDir = join(root, "private");
  try {
    const cyber = JSON.parse(await readFile(join(privateDir, "cybersecurity.json"), "utf8"));
    const tree = JSON.parse(await readFile(join(privateDir, "tree.json"), "utf8"));
    const all = [...tree.nodes, ...cyber.nodes];
    const priv = buildIndex(all);
    check("private node count", priv.byId.size === tree.nodes.length + cyber.nodes.length);
    const rendered = { blocks: 0, tables: 0 };
    for (const node of cyber.nodes) {
      if (!node.text) continue;
      const out = renderNotes(node.text);
      if (out.includes("src-block")) rendered.blocks += 1;
      if (out.includes("<table>")) rendered.tables += 1;
    }
    check(`private render blocks ${rendered.blocks} tables ${rendered.tables}`, rendered.blocks > 10 && rendered.tables > 10);
    const pSides = assignSides(priv.rootId, priv.children);
    const t1 = performance.now();
    const laid = layoutMap({
      rootId: priv.rootId,
      children: priv.children,
      measure: (id) => ({ w: 180, h: id === priv.rootId ? 54 : 40 }),
      isOpen: () => true,
      kidsOf: (id) => priv.children.get(id) || [],
      sides: pSides,
      colors: new Map(),
    });
    const layoutMs = performance.now() - t1;
    let bad = 0;
    const boxes = [...laid.values()];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) if (boxesOverlap(boxes[i], boxes[j], 1)) bad += 1;
    }
    check(`private layout ${laid.size} in ${layoutMs.toFixed(0)}ms overlaps ${bad}`, laid.size === priv.byId.size && bad === 0 && layoutMs < 400);
  } catch {
    console.log("skip private corpus (private/ not present)");
  }

}
