import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [checkout, modelDir] = process.argv.slice(2);
if (!checkout || !modelDir) throw new Error("Usage: node bench-page.mjs <built-tilawa-checkout> <v3-lite-model-directory>");
const repo = resolve(checkout);
const load = (path) => import(pathToFileURL(join(repo, path)).href);
const { loadReferenceIndex, pageRange } = await load("packages/core/dist/index.js");
const { createEngine } = await load("packages/sdk/dist/session.js");
const { MEMORIZATION_CLASSES } = await load("packages/sdk/dist/capabilities.js");
const asset = (name) => JSON.parse(readFileSync(join(repo, "packages/core/assets", name), "utf8"));
const page = pageRange(asset("madani-pages-v1.json"), 604);
const index = loadReferenceIndex(asset("ref-v3.json"));
const model = {
  manifest: JSON.parse(readFileSync(join(modelDir, "manifest.json"), "utf8")),
  supported: MEMORIZATION_CLASSES,
  backend: {
    name: "setup benchmark",
    async run() { throw new Error("Session setup should not run inference"); },
    async release() {},
  },
};
const engine = createEngine({ reference: index, phrases: asset("phrases-v1.json"), model });

try {
  const split = [
    { surah: 112, fromAyah: 1, toAyah: 4 },
    { surah: 113, fromAyah: 1, toAyah: 5 },
    { surah: 114, fromAyah: 1, toAyah: 6 },
  ];
  const combined = [page];
  assert.deepEqual(engine.startMemorization(page).passage, {
    from: { surah: 112, ayah: 1, word: 1 },
    to: { surah: 114, ayah: 6, word: 3 },
  });
  const measure = (passages) => {
    const start = performance.now();
    const sessions = passages.map((passage) => engine.startMemorization(passage));
    const elapsed = performance.now() - start;
    for (const session of sessions) session.endEvidence();
    return elapsed;
  };
  for (let i = 0; i < 20; i++) {
    measure(split);
    measure(combined);
  }
  const three = [];
  const one = [];
  for (let i = 0; i < 120; i++) {
    if (i % 2 === 0) {
      three.push(measure(split));
      one.push(measure(combined));
    } else {
      one.push(measure(combined));
      three.push(measure(split));
    }
  }
  const quantile = (xs, p) => xs.slice().sort((a, b) => a - b)[Math.ceil(xs.length * p) - 1];
  const metric = (xs) => ({ medianMs: quantile(xs, 0.5), p95Ms: quantile(xs, 0.95) });
  console.log(JSON.stringify({
    node: process.version, arch: process.arch, model: model.manifest.id,
    page: 604, warmupPairs: 20, measuredPairs: three.length,
    threeSessions: metric(three), oneSession: metric(one),
    medianReductionPercent: 100 * (1 - quantile(one, 0.5) / quantile(three, 0.5)),
    samplesMs: { threeSessions: three, oneSession: one },
  }, null, 2));
} finally {
  await model.backend.release();
}
