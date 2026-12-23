import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadReferenceIndex } from './packages/core/dist/index.js';
import { createEngine } from './packages/sdk/dist/session.js';
import { loadNodeModel } from './packages/sdk/dist/node.js';
import { MODEL_REGISTRY } from '/tmp/tilawa-dec23-device.v7Tyi3/node_modules/@tilawa/core/dist/registry.js';
import { ortBackend } from './packages/sdk/dist/ort.js';
import { createWordVerifier } from './packages/sdk/dist/word-verifier.js';
import { createTilawa } from '/tmp/tilawa-dec23-device.v7Tyi3/node_modules/@tilawa/core/dist/node.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, 'packages', 'sdk', 'package.json'));
const ort = require('onnxruntime-node');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const reference = loadReferenceIndex(await readJson(join(here, 'packages', 'core', 'assets', 'ref-v3.json')));
const phrases = await readJson(join(here, 'packages', 'core', 'assets', 'phrases-v1.json'));
const sampleRate = 16000;
const chunkSamples = 1600;
const frame = ms => Math.round(ms * sampleRate / 1000);
const sources = new Map();
for (const surah of [31, 36, 87]) {
  const raw = await readFile(join(here, 'husary-' + surah + '.f32'));
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const stamps = (await readJson(join(here, 'segments-' + surah + '.json'))).audio_file;
  sources.set(surah, { pcm, stamps });
}

function ranges(surah, ayah, word) {
  const {pcm, stamps} = sources.get(surah);
  const {timestamp_from: from, timestamp_to: to, segments} = stamps.timestamps.find(t => t.verse_key === surah + ':' + ayah);
  const [, start, end] = segments.find(s => s[0] === word);
  const ayahWords = reference.words.filter(w => w.surah === surah && w.ayah === ayah);
  const text = reference.phonemes.slice(ayahWords[word - 1].start, ayahWords[word - 1].end);
  return {pcm, from, to, start, end, text, source: stamps.audio_url, surah, ayah, word};
}

function mix(parts, fadeMs) {
  const fade = frame(fadeMs);
  const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0) - (parts.length - 1) * fade);
  let offset = 0;
  for (const [i, part] of parts.entries()) {
    if (i > 0 && fade > 0) {
      offset -= fade;
      for (let j = 0; j < fade; j++) out[offset + j] = out[offset + j] * (1 - j / fade) + part[j] * j / fade;
    }
    const from = i > 0 ? fade : 0;
    out.set(part.subarray(from), offset + from);
    offset += part.length;
  }
  return out;
}

const pairs = [
  [[36, 67, 9], [36, 76, 1]],
  [[36, 67, 9], [87, 6, 2]],
  [[87, 6, 2], [36, 67, 9]],
  [[31, 18, 5], [31, 15, 12]],
  [[31, 15, 12], [31, 18, 5]],
];
const runs = [];
const cleanIds = new Set();
for (const [host, donor] of pairs) {
  const a = ranges(...host);
  const b = ranges(...donor);
  assert.ok((a.text === 'وaلA' && b.text === 'فaلA') || (a.text === 'فaلA' && b.text === 'وaلA'), [a.text, b.text].join(' to '));
  const data = {
    host: host.join(':'), hostSource: a.source, expected: a.text, donor: donor.join(':'), donorSource: b.source, observed: b.text,
    hostRange: [a.from, a.to], replaceRange: [a.start, a.end], donorRange: [b.start, b.end],
    passage: { surah: a.surah, fromAyah: a.ayah, toAyah: a.ayah },
  };
  if (!cleanIds.has(data.host)) {
    const pcm = a.pcm.subarray(frame(a.from), frame(a.to));
    runs.push({ ...data, label: 'clean', pcm, donor: null, donorSource: null, observed: data.expected, fadeMs: 0 });
    cleanIds.add(data.host);
  }
  for (const fadeMs of [0, 5]) {
    const pcm = mix([
      a.pcm.subarray(frame(a.from), frame(a.start)),
      b.pcm.subarray(frame(b.start), frame(b.end)),
      a.pcm.subarray(frame(a.end), frame(a.to)),
    ], fadeMs);
    runs.push({ ...data, label: 'swapped', pcm, fadeMs });
  }
}

const variants = process.env.VARIANTS?.split(',') || ['candidate', 'npm'];
const tiers = process.env.TIERS?.split(',') || ['lite', 'full'];
for (const tier of tiers) {
  const modelDir = '/tmp/tilawa-dec23-device.v7Tyi3/' + tier;
  for (const variant of variants) {
    let engine, dispose, modelHash, verifierHash;
    if (variant === 'candidate') {
      const model = await loadNodeModel(modelDir, { threads: 1 });
      const verifierSpec = MODEL_REGISTRY.verifier;
      const verifierPath = join(modelDir, 'word-verifier.onnx');
      verifierHash = createHash('sha256').update(await readFile(verifierPath)).digest('hex');
      assert.equal(verifierHash, verifierSpec.sha256);
      const verifier = await ortBackend(ort, verifierPath, 'onnxruntime-node', {executionProviders: ['cpu'], intraOpNumThreads: 1});
      model.wordVerifier = createWordVerifier(verifierSpec, verifier);
      modelHash = createHash('sha256').update(await readFile(join(modelDir, 'model.onnx'))).digest('hex');
      engine = createEngine({ reference, phrases, model });
      dispose = async () => { await verifier.release(); await model.backend.release(); };
    } else {
      engine = await createTilawa({ modelDir, tier, threads: 1, telemetry: false });
      modelHash = engine.model.sha256;
      verifierHash = engine.model.wordVerifier.sha256;
      dispose = () => engine.dispose();
    }
    console.log(JSON.stringify({stage: 'engine', variant, tier, modelHash, verifierHash, node: process.version, arch: process.arch}));
    try {
      for (const {pcm, ...test} of runs) {
        if (process.env.HOST && test.host !== process.env.HOST) continue;
        const session = engine.startMemorization(test.passage, { pronunciation: true });
        try {
          const events = [];
          session.subscribe(e => events.push(e));
          for (let i = 0; i < pcm.length; i += chunkSamples) await session.pushAudio(pcm.subarray(i, i + chunkSamples), sampleRate);
          await session.end();
          const compact = e => ({
            word: e.location && [e.location.surah, e.location.ayah, e.location.word].join(':'),
            type: e.errorClass, state: e.state, expected: e.expected, observed: e.observed, timeMs: e.timeMs, confidence: e.confidence,
          });
          const checker = events.filter(e => e.type === 'checker').map(compact);
          console.log(JSON.stringify({ ...test, variant, tier, durationMs: pcm.length / sampleRate * 1000, checker }));
        } finally { session.dispose?.(); }
      }
    } finally { await dispose(); }
  }
}
