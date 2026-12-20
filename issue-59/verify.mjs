import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, checkout, modelsDir, tier = 'lite', ...chosen] = process.argv.slice(2);
if (!['baseline', 'candidate'].includes(mode) || !checkout || !modelsDir || !['lite', 'full'].includes(tier)) {
  throw new Error('Usage: node verify.mjs baseline|candidate <built Tilawa checkout> <v3 models directory> [lite|full] [case IDs...]');
}
const dir = resolve(checkout);
const sdk = join(dir, 'packages/sdk/dist');
const core = join(dir, 'packages/core');
const importFile = path => import(pathToFileURL(path).href);
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const sha = value => createHash('sha256').update(value).digest('hex');
const { createEngine } = await importFile(join(sdk, 'session.js'));
const { loadNodeModel, readWav } = await importFile(join(sdk, 'node.js'));
const { loadReferenceIndex } = await importFile(join(core, 'dist/index.js'));
const reference = loadReferenceIndex(await json(join(core, 'assets/ref-v3.json')));
const phrases = await json(join(core, 'assets/phrases-v1.json'));
const modelDir = join(resolve(modelsDir), 'tilawa-v3-' + tier + '-c16-l256-int8', '1');

const yasinPath = join(dir, 'web/frontend/e2e/fixtures/multi_036_001_005.wav');
const yasin = await readWav(yasinPath);
const yasinPassage = { surah: 36, fromAyah: 1, toAyah: 5 };
const audioDir = process.env.HUSARY_AUDIO_DIR || 'audio';
const husaryRate = 16000;
const audio = (surah, ayah) => {
  const name = String(surah).padStart(3, '0') + String(ayah).padStart(3, '0') + '.mp3';
  return execFileSync('ffmpeg', ['-v', 'error', '-i', join(audioDir, name), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']);
};
const combine = (surah, toAyah, skip) => {
  const parts = Array.from({ length: toAyah }, (_, i) => i + 1)
    .filter(ayah => ayah !== skip)
    .map(ayah => audio(surah, ayah));
  const result = Buffer.concat(parts);
  return new Float32Array(result.buffer, result.byteOffset, result.length / 4);
};
const sampleCut = ({ samples, sampleRate }, fromSeconds, toSeconds) => {
  const from = Math.round(fromSeconds * sampleRate);
  const to = Math.round(toSeconds * sampleRate);
  const result = new Float32Array(samples.length - (to - from));
  result.set(samples.subarray(0, from));
  result.set(samples.subarray(to), from);
  return result;
};
const yasinCase = (id, from, to) => ({
  id,
  passage: yasinPassage,
  sampleRate: yasin.sampleRate,
  samples: from === undefined ? yasin.samples : sampleCut(yasin, from, to),
});
const husaryCase = (id, surah, toAyah, skip) => ({
  id,
  passage: { surah, fromAyah: 1, toAyah },
  sampleRate: husaryRate, samples: combine(surah, toAyah, skip),
});
const specs = [
  ['yasin-clean', () => yasinCase('yasin-clean')],
  ['yasin-cut-5-8', () => yasinCase('yasin-cut-5-8', 5, 8)],
  ['yasin-cut-8-11', () => yasinCase('yasin-cut-8-11', 8, 11)],
  ['yasin-cut-12-15', () => yasinCase('yasin-cut-12-15', 12, 15)],
  ['falaq-clean', () => husaryCase('falaq-clean', 113, 5)],
  ['falaq-skip-3', () => husaryCase('falaq-skip-3', 113, 5, 3)],
  ['nas-clean', () => husaryCase('nas-clean', 114, 6)],
  ['nas-skip-3', () => husaryCase('nas-skip-3', 114, 6, 3)],
];
const unknown = chosen.filter(id => !specs.some(([known]) => known === id));
if (unknown.length) throw new Error('Unknown case IDs: ' + unknown.join(', '));
const cases = specs.filter(([id]) => !chosen.length || chosen.includes(id)).map(([, make]) => make());
const modes = [
  { kind: 'declared', option: 'default' },
  { kind: 'free', option: 'default' },
  ...(mode === 'candidate' ? [
    { kind: 'declared', option: 'afterWords=2', policy: { confirmOmission: { afterWords: 2 } } },
    { kind: 'free', option: 'afterWords=2', policy: { confirmOmission: { afterWords: 2 } } },
  ] : []),
];

const write = (record) => console.log(JSON.stringify(record));
const word = (location) => location && [location.surah, location.ayah, location.word].join(':');
const compactChecker = (event) => ({
  id: event.id, state: event.state, class: event.errorClass, word: word(event.location), atMs: event.timeMs,
  ...(event.due ? { due: true } : {}),
});

write({
  proof: '#59', mode, tier, node: process.version, platform: process.platform, arch: process.arch,
  startedAt: new Date().toISOString(), checkout: execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  checkerBuild: sha(await readFile(join(core, 'dist/checker.js'))),
  sdkBuild: sha(await readFile(join(sdk, 'session.js'))),
  model: sha(await readFile(join(modelDir, 'model.onnx'))),
  yasinFixture: sha(await readFile(yasinPath)),
});

const model = await loadNodeModel(modelDir, { threads: 1 });
try {
  const engine = createEngine({ reference, phrases, model });
  for (const spec of cases) {
    for (const { kind, option, policy } of modes) {
      const session = kind === 'declared' ? engine.startMemorization(spec.passage, policy) : engine.startFreeRecitation(policy);
      const events = [];
      session.subscribe(event => events.push(event));
      const chunkSize = Math.round(spec.sampleRate / 10);
      for (let start = 0; start < spec.samples.length; start += chunkSize) {
        await session.pushAudio(spec.samples.subarray(start, start + chunkSize), spec.sampleRate);
      }
      const beforeEnd = events.length;
      await session.end();
      const locks = events.filter(e => e.type === 'position' && e.state === 'locked');
      const checker = events.flatMap((event, index) => event.type === 'checker'
        ? [{ ...compactChecker(event), ...(index >= beforeEnd ? { atEnd: true } : {}) }]
        : []);
      write({
        case: spec.id, kind, option,
        firstLock: word(locks[0]?.observed[0]?.word), lastLock: word(locks.at(-1)?.observed[0]?.word),
        events: events.length, eventDigest: sha(JSON.stringify(events)), checker,
        verdicts: session.mistakes().map(compactChecker),
        durationMs: Math.round(1000 * spec.samples.length / spec.sampleRate),
      });
      if (process.env.FULL_EVENTS === '1') {
        const filename = [mode, tier, spec.id, kind, option].join('-') + '-events.json';
        await writeFile(filename, JSON.stringify(events, null, 2));
      }
    }
  }
} finally {
  await model.backend.release();
}
write({ completedAt: new Date().toISOString() });
