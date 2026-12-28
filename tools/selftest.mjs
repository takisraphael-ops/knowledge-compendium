#!/usr/bin/env node
// Runs the Knowledge Compendium self-test suites in order.
import { getFailedCount } from "../tests/harness.mjs";
import { runNotes, runNotesExtra } from "../tests/notes.mjs";
import { runModel, runPrivateCorpus } from "../tests/model.mjs";
import { runCrypto } from "../tests/crypto.mjs";
import { runProgress, runInbox } from "../tests/progress.mjs";
import { runPbq } from "../tests/pbq.mjs";
import { runLensesReadiness } from "../tests/lenses-readiness.mjs";
import { runSearch, runHighlight } from "../tests/search.mjs";
import { runSubjects } from "../tests/subjects.mjs";
import { runGistSync } from "../tests/gist-sync.mjs";
import { runGlossaryAbbr } from "../tests/glossary-abbr.mjs";
import { runPuzzle } from "../tests/puzzle.mjs";
import { runRail } from "../tests/rail.mjs";
import { runSiteShell, runSiteShellFinal, runArchitectureChecks } from "../tests/site-shell.mjs";
import { runSealedStorage } from "../tests/sealed-storage.mjs";
import { runUxPart2 } from "../tests/ux-part2.mjs";
import { runMcq } from "../tests/mcq.mjs";
import { runReaderRedesign } from "../tests/reader-redesign.mjs";
import { runReaderPolish } from "../tests/reader-polish.mjs";
import { runKnowledgeGraph } from "../tests/knowledge-graph.mjs";

await runNotes();
await runModel();
await runNotesExtra();
await runCrypto();
await runPrivateCorpus();
const progressKey = await runProgress();
await runPbq(progressKey);
await runLensesReadiness();
await runMcq();
await runSearch();
await runSubjects();
await runInbox();
await runGistSync();
await runGlossaryAbbr();
await runPuzzle();
await runRail();
await runSiteShell();
await runHighlight();
await runSealedStorage();
await runUxPart2();
await runReaderRedesign();
await runReaderPolish();
await runKnowledgeGraph();
await runSiteShellFinal();
await runArchitectureChecks();

const failed = getFailedCount();
if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("all checks passed");
