import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, repoArg, modelsArg, ...tiersArg] = process.argv.slice(2);
if (!['baseline', 'candidate'].includes(mode) || !repoArg || !modelsArg) {
  throw new Error('Usage: node verify.mjs baseline|candidate <built research checkout> <v3 models directory> [lite] [full]');
}
const repo = resolve(repoArg);
const tiers = tiersArg.length ? tiersArg : ['lite', 'full'];
const src = surah => (ayah) => ({ surah, ayah });
const verses = [
  ...Array.from({ length: 4 }, (_, i) => src(112)(i + 1)),
  ...Array.from({ length: 5 }, (_, i) => src(113)(i + 1)),
  ...Array.from({ length: 6 }, (_, i) => src(114)(i + 1)),
];
const key = ({ surah, ayah }) => surah + ':' + ayah;
const wordKey = (word) => word && key(word) + ':' + word.word;
const page = { from: verses[0], to: verses.at(-1) };
const firstSurah = { surah: 112, fromAyah: 1, toAyah: 4 };
const withBasmalas = process.env.TILAWA_BASMALA === '1';
const controls = withBasmalas ? [{ id: 'clean-with-basmalas' }] : [
  { id: 'clean' },
  { id: 'skip-113-3', omit: { surah: 113, ayah: 3 } },
  { id: 'skip-114-3', omit: { surah: 114, ayah: 3 } },
];
const sampleRate = 16000;
const decode = file => execFileSync('ffmpeg', ['-v', 'error', '-i', join('audio', file), '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-']);
const audio = Object.fromEntries(verses.map(verse => {
  const file = String(verse.surah).padStart(3, '0') + String(verse.ayah).padStart(3, '0') + '.mp3';
  return [key(verse), decode(file)];
}));
const basmala = withBasmalas ? decode('001001.mp3') : undefined;

const importFile = file => import(pathToFileURL(file).href);
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const models = resolve(modelsArg);
let baseline;
let research;
if (mode === 'baseline') {
  baseline = await import('@tilawa/core/node');
} else {
  const sdkDir = join(repo, 'packages/sdk/dist');
  const coreDir = join(repo, 'packages/core');
  const { createEngine } = await importFile(join(sdkDir, 'session.js'));
  const { loadNodeModel } = await importFile(join(sdkDir, 'node.js'));
  const { loadReferenceIndex } = await importFile(join(coreDir, 'dist/index.js'));
  const reference = loadReferenceIndex(await json(join(coreDir, 'assets/ref-v3.json')));
  const phrases = await json(join(coreDir, 'assets/phrases-v1.json'));
  research = { createEngine, loadNodeModel, reference, phrases };
}

async function run(session, control, config, tier) {
  const seen = [];
  session.subscribe(event => seen.push(event));
  const joined = Buffer.concat(verses.flatMap(verse => {
    if (control.omit && key(verse) === key(control.omit)) return [];
    if (basmala && verse.surah > page.from.surah && verse.ayah === 1) return [basmala, audio[key(verse)]];
    return [audio[key(verse)]];
  }));
  const pcm = new Float32Array(joined.buffer, joined.byteOffset, joined.length / 4);
  const chunkSize = sampleRate / 10;
  for (let start = 0; start < pcm.length; start += chunkSize) {
    await session.pushAudio(pcm.subarray(start, start + chunkSize), sampleRate);
  }
  await session.end();
  const pos = seen.filter(event => event.type === 'position' && event.state === 'locked')
    .map(event => event.observed[0].word);
  const checkerEvents = seen.filter(event => event.type === 'checker').map(event => ({
    state: event.state,
    due: event.due ?? undefined,
    errorClass: event.errorClass,
    word: wordKey(event.location),
    timeMs: event.timeMs,
  }));
  const verdicts = session.mistakes().map(event => ({ errorClass: event.errorClass, word: wordKey(event.location) }));
  console.log(JSON.stringify({
    tier, config, input: control.id, durationMs: Math.round(1000 * pcm.length / sampleRate),
    passage: session.passage, firstLock: wordKey(pos[0]), lastLock: wordKey(pos.at(-1)),
    ayahsFollowed: [...new Set(pos.map(key))], checkerEvents, verdicts,
  }));
  session.dispose?.();
}

const version = mode === 'baseline'
  ? (await json('node_modules/@tilawa/core/package.json')).version
  : 'research SDK build';
console.log(JSON.stringify({ mode, version, node: process.version, platform: process.platform, arch: process.arch }));
for (const tier of tiers) {
  const modelDir = join(models, 'tilawa-v3-' + tier + '-c16-l256-int8', '1');
  if (baseline) {
    const engine = await baseline.createTilawa({ modelDir, tier, telemetry: false });
    try {
      try {
        engine.startMemorization(page).dispose();
        throw new Error('Unexpectedly accepted the page range');
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        console.log(JSON.stringify({ tier, config: 'declared-page', input: page, rejected: err.message }));
      }
      for (const control of controls) {
        await run(engine.startFreeRecitation(), control, 'free', tier);
        await run(engine.startMemorization(firstSurah), control, 'declared-first-surah', tier);
      }
    } finally {
      await engine.dispose();
    }
  }
  if (research) {
    const { createEngine, loadNodeModel, reference, phrases } = research;
    const model = await loadNodeModel(modelDir, { threads: 1 });
    try {
      const engine = createEngine({ reference, phrases, model });
      for (const control of controls) {
        await run(engine.startMemorization(page), control, 'declared-page', tier);
      }
    } finally {
      await model.backend.release();
    }
  }
}
