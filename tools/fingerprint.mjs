#!/usr/bin/env node
// Produces a SHA-256 content fingerprint of every decrypted node and data file
// without ever writing plaintext or secrets to disk or stdout.
//
// Usage:
//   node tools/fingerprint.mjs --pass-env KC_PASSPHRASE1 --out baseline/fingerprint.json

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { b64ToBytes, decryptJson, deriveKey } from "../js/crypto.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { passEnv: "KC_PASSPHRASE1", out: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--pass-env" && argv[i + 1]) args.passEnv = argv[++i];
    else if (arg === "--out" && argv[i + 1]) args.out = argv[++i];
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  if (!args.out) throw new Error("Missing required --out <path>");
  return args;
}

function sha256(input) {
  return createHash("sha256").update(input).digest("hex");
}

function canonicalValue(val) {
  if (Array.isArray(val)) return val.map(canonicalValue);
  if (val && typeof val === "object") {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = canonicalValue(val[k]);
    }
    return out;
  }
  return val;
}

function canonicalJson(val) {
  return JSON.stringify(canonicalValue(val));
}

function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

async function main() {
  const { passEnv, out } = parseArgs(process.argv.slice(2));
  const passphrase = process.env[passEnv];
  if (!passphrase) {
    throw new Error(`Environment variable ${passEnv} is not set or empty`);
  }

  const dataDir = join(ROOT, "data");
  const indexRaw = await readFile(join(dataDir, "index.json"));
  const index = JSON.parse(indexRaw.toString("utf8"));

  const salt = b64ToBytes(index.kdf.salt);
  const iterations = index.kdf.iterations;
  const key = await deriveKey(passphrase, salt, iterations, false);

  const files = {};
  files["index.json"] = sha256(indexRaw);

  const redirectsRaw = await readFile(join(dataDir, "redirects.json"));
  files["redirects.json"] = sha256(redirectsRaw);
  const redirectsHash = sha256(canonicalJson(JSON.parse(redirectsRaw.toString("utf8"))));

  const nodes = {};
  for (const branch of index.branches) {
    const raw = await readFile(join(dataDir, branch.file));
    files[branch.file] = sha256(raw);
    const payload = JSON.parse(raw.toString("utf8"));
    const decoded = await decryptJson(key, payload, branch.id);
    const list = Array.isArray(decoded) ? decoded : (decoded && Array.isArray(decoded.nodes) ? decoded.nodes : null);
    if (!list) throw new Error(`Unexpected branch payload shape for ${branch.id}`);

    for (const node of list) {
      if (!node || typeof node.id !== "string" || !node.id) {
        throw new Error(`Node missing valid id in ${branch.file}`);
      }
      if (Object.prototype.hasOwnProperty.call(nodes, node.id)) {
        throw new Error(`Duplicate node id "${node.id}" found in ${branch.file} (already in ${nodes[node.id].file})`);
      }
      const fields = {};
      for (const k of Object.keys(node).sort()) {
        fields[k] = sha256(canonicalJson(node[k]));
      }
      nodes[node.id] = {
        file: branch.file,
        all: sha256(canonicalJson(node)),
        fields,
      };
    }
  }

  const lensesRaw = await readFile(join(dataDir, "lenses.enc.json"));
  files["lenses.enc.json"] = sha256(lensesRaw);
  const lensesDecoded = await decryptJson(key, JSON.parse(lensesRaw.toString("utf8")), "lenses");
  const lensesHash = sha256(canonicalJson(lensesDecoded));

  const pbqsRaw = await readFile(join(dataDir, "pbqs.enc.json"));
  files["pbqs.enc.json"] = sha256(pbqsRaw);
  const pbqsDecoded = await decryptJson(key, JSON.parse(pbqsRaw.toString("utf8")), "pbqs");
  const pbqsHash = sha256(canonicalJson(pbqsDecoded));

  const sortedFiles = {};
  for (const k of Object.keys(files).sort()) sortedFiles[k] = files[k];
  const sortedNodes = {};
  for (const k of Object.keys(nodes).sort()) sortedNodes[k] = nodes[k];

  const nodeCount = Object.keys(sortedNodes).length;
  const output = {
    version: 1,
    commit: gitHead(),
    generatedAt: new Date().toISOString(),
    nodeCount,
    topicCount: nodeCount - 1,
    files: sortedFiles,
    nodes: sortedNodes,
    lenses: lensesHash,
    pbqs: pbqsHash,
    redirects: redirectsHash,
  };

  const outPath = resolve(ROOT, out);
  await mkdir(dirname(outPath), { recursive: true });
  const serialized = JSON.stringify(output, null, 2) + "\n";
  await writeFile(outPath, serialized, "utf8");

  const contentHash = sha256(canonicalJson({
    files: sortedFiles,
    nodes: sortedNodes,
    lenses: lensesHash,
    pbqs: pbqsHash,
    redirects: redirectsHash,
  }));

  console.log(
    `fingerprint ok: nodeCount=${nodeCount} topicCount=${nodeCount - 1} files=${Object.keys(sortedFiles).length} sha256=${contentHash}`
  );
}

main().catch((err) => {
  console.error(`fingerprint failed: ${err.message}`);
  process.exit(1);
});
