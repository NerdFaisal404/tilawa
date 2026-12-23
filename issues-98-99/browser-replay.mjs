import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [repoArg, outArg = join(here, 'browser-proof')] = process.argv.slice(2);
if (!repoArg) throw new Error('Usage: node browser-replay.mjs <repo> [proof directory]');
const repo = resolve(repoArg);
const out = resolve(outArg);
const branch = resolve(process.env.TILAWA_METADATA_WORKTREE || join(repo, '.worktrees/position-event-metadata'));
const cachedFrontend = resolve(process.env.TILAWA_METADATA_FRONTEND || join(repo, '.worktrees/fix-microphone-startup/web/frontend'));
const assets = resolve(process.env.TILAWA_METADATA_ASSETS || join(cachedFrontend, 'dist/v3'));
const coreDir = join(branch, 'packages/core/dist');
const sdkDir = join(branch, 'packages/sdk/dist');
const frontendRequire = createRequire(join(cachedFrontend, 'package.json'));
const sdkRequire = createRequire(join(branch, 'packages/sdk/package.json'));
const { build } = createRequire(sdkRequire.resolve('tsx/package.json'))('esbuild');
const { chromium } = frontendRequire('playwright');
const ts = (await import(pathToFileURL(join(branch, 'node_modules/typescript/lib/typescript.js')).href)).default;
const base = (await readFile(join(here, 'baseline-sha.txt'), 'utf8')).trim();
const before = sourcePath => execFileSync('git', ['-C', branch, 'show', base + ':' + sourcePath], { encoding: 'utf8' });
const sha = value => createHash('sha256').update(value).digest('hex');
const built = path => JSON.stringify(path);
const baselineModules = await mkdtemp(join(tmpdir(), 'tilawa-98-browser-baseline.'));
const trackerFile = join(baselineModules, 'tracker.mjs');
const coreFile = join(baselineModules, 'core.mjs');
const sessionFile = join(baselineModules, 'session.mjs');
const earlierModules = {
  './local.js': join(baselineModules, 'local.mjs'),
  './slot-spans.js': join(baselineModules, 'slot-spans.mjs'),
};
async function emit(source, output, dir) {
  const transpiled = ts.transpileModule(before(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const fixed = transpiled.replace(/from "(\.\/[^"]+)"/g, (_all, rel) => 'from ' + built(earlierModules[rel] ?? resolve(dir, rel)))
    .replaceAll('from "@tilawa/core"', 'from ' + built(coreFile));
  await writeFile(output, fixed);
}
await emit('packages/core/src/local.ts', earlierModules['./local.js'], coreDir);
await emit('packages/core/src/slot-spans.ts', earlierModules['./slot-spans.js'], coreDir);
await emit('packages/core/src/tracker.ts', trackerFile, coreDir);
await writeFile(coreFile, 'export * from ' + built(join(coreDir, 'index.js')) + ';\n' +
  'export { createTracker } from ' + built(trackerFile) + ';\n');
await emit('packages/sdk/src/session.ts', sessionFile, sdkDir);

const tiers = (process.env.TILAWA_METADATA_TIERS || 'lite,full').split(',');
assert.ok(tiers.length && tiers.every(tier => ['lite', 'full'].includes(tier)), 'Unknown model tier');
const choice = process.env.TILAWA_METADATA_CASES?.split(',') ?? [];
const candidateTests = ['prefix', 'silence-tail', 'one-push', 'yasin-clean', 'yasin-cut-5-8', 'yasin-cut-12-15','ikhlas-clean','ikhlas-global','ikhlas-cut','ikhlas-no-local-guards'];
assert.ok(choice.every(name => candidateTests.includes(name)), 'Unknown case ID');
const specs = [
  { name: 'prefix', mode: 'declared', chunkMs: 200, audio: 'prefix' },
  { name: 'silence-tail', mode: 'declared', chunkMs: 200, audio: 'prefix', silenceMs: 20000 },
  { name: 'one-push', mode: 'declared', chunkMs: 4000, audio: 'prefix' },
  { name: 'ikhlas-clean', audio: 'ikhlas', mode: 'declared', chunkMs: 200 },
  { name: 'ikhlas-global', audio: 'ikhlas', mode: 'declared', chunkMs: 200, refinements: { declaredStart: false } },
  { name: 'ikhlas-no-local-guards', audio: 'ikhlas', mode: 'declared', chunkMs: 200, refinements: { consonantConfirm: false, rivalHold: false } },
  { name: 'ikhlas-cut', audio: 'ikhlas', mode: 'declared', chunkMs: 200, cut: [3.5, 4.7] },
  ...[
    { name: 'yasin-clean', audio: 'yasin' },
    { name: 'yasin-cut-5-8', audio: 'yasin', cut: [5, 8] },
    { name: 'yasin-cut-12-15', audio: 'yasin', cut: [12, 15] },
  ].flatMap(spec => ['declared', 'free'].map(mode => ({ ...spec, mode, chunkMs: 100 }))),
].filter(spec => !choice.length || choice.includes(spec.name));

const registry = { schema: 1, tiers: [] };
const modelRoutes = new Map();
for (const tier of tiers) {
  const id = 'tilawa-v3-' + tier + '-c16-l256-int8';
  const directory = join(assets, 'models', id, '1');
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  const filename = join(directory, manifest.file);
  const bytes = await readFile(filename);
  const sha256 = sha(bytes);
  assert.equal(sha256, manifest.sha256, 'Bad local model checksum: ' + id);
  registry.tiers.push({
    tier, id, version: '1', base: '/models/' + tier + '/', bytes: bytes.length, sha256, manifest,
    supported: ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'],
  });
  modelRoutes.set('/models/' + tier + '/' + manifest.file, bytes);
}
const husary = resolve(process.env.TILAWA_METADATA_HUSARY_MP3 || join(here, 'husary-001001.mp3'));
const prefix = execFileSync('ffmpeg', ['-v', 'error', '-i', husary, '-ac', '1', '-ar', '16000', '-t', '4', '-f', 'f32le', '-']);
assert.equal(prefix.byteLength, 16000 * 4 * 4);
const sourceAudio = resolve(process.env.TILAWA_METADATA_AUDIO_DIR || here);
const husaryPcm = name => execFileSync('ffmpeg', ['-v', 'error', '-i', join(sourceAudio, name + '.mp3'), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']);
const ikhlas = Buffer.concat([husaryPcm('112001'), husaryPcm('112002')]);
const yasin = await readFile(join(branch, 'web/frontend/e2e/fixtures/multi_036_001_005.wav'));
const wasmDir = join(assets, 'runtime/ort/1.30.0');
const files = new Map([
  ['/prefix.f32', ['application/octet-stream', prefix]],
  ['/ikhlas.f32', ['application/octet-stream', ikhlas]],
  ['/yasin.wav', ['audio/wav', yasin]],
  ['/ref.json', ['application/json', await readFile(join(branch, 'packages/core/assets/ref-v3.json'))]],
  ['/phrases.json', ['application/json', await readFile(join(branch, 'packages/core/assets/phrases-v1.json'))]],
  ['/runtime/ort-wasm-simd-threaded.jsep.mjs', ['text/javascript', await readFile(join(wasmDir, 'ort-wasm-simd-threaded.jsep.mjs'))]],
  ['/runtime/ort-wasm-simd-threaded.jsep.wasm', ['application/wasm', await readFile(join(wasmDir, 'ort-wasm-simd-threaded.jsep.wasm'))]],
]);
for (const [key, bytes] of modelRoutes) files.set(key, ['application/octet-stream', bytes]);

const client = `
import { createEngine as baselineEngine } from ${built(sessionFile)};
import { createEngine as candidateEngine } from ${built(join(sdkDir, 'session.js'))};
import { loadWebModel, decodeWav } from ${built(join(sdkDir, 'web.js'))};
import { loadReferenceIndex } from ${built(join(coreDir, 'index.js'))};

const json = url => fetch(url).then(r => r.json());
const data = url => fetch(url).then(r => r.arrayBuffer());
const silentTail = (samples, sampleRate, silenceMs) => {
  const out = new Float32Array(samples.length + Math.round(sampleRate * silenceMs / 1000));
  out.set(samples);
  return out;
};
const crop = (samples, rate, [start, end]) => {
  const from = Math.round(rate * start), to = Math.round(rate * end);
  const out = new Float32Array(samples.length - (to - from));
  out.set(samples.subarray(0, from));
  out.set(samples.subarray(to), from);
  return out;
};
const range = audio => audio === 'prefix' ? { surah: 1, fromAyah: 1, toAyah: 1 }
  : audio === 'ikhlas' ? { surah: 112, fromAyah: 1, toAyah: 2 } : { surah: 36, fromAyah: 1, toAyah: 5 };
async function run(engine, spec, pcm, rate) {
  const s = spec.mode === 'declared' ? engine.startMemorization(range(spec.audio), { refinements: spec.refinements }) : engine.startFreeRecitation();
  const events = [];
  let origin = { operation: 'subscribe' };
  s.subscribe(event => events.push({ ...origin, event }));
  const size = Math.round(rate * spec.chunkMs / 1000);
  for (let offset = 0; offset < pcm.length; offset += size) {
    origin = { operation: 'push', push: Math.round(offset / size) + 1 };
    await s.pushAudio(pcm.subarray(offset, offset + size), rate);
  }
  origin = { operation: 'end' };
  await s.end();
  return { events, mistakes: s.mistakes() };
}
window.replay = async ({ registry, specs }) => {
  const [ref, phrases, prefix, ikhlas, waveBuffer] = await Promise.all([
    json('/ref.json'), json('/phrases.json'), data('/prefix.f32'), data('/ikhlas.f32'), data('/yasin.wav'),
  ]);
  const inputs = {
    prefix: { samples: new Float32Array(prefix), sampleRate: 16000 },
    yasin: decodeWav(new Uint8Array(waveBuffer)),
    ikhlas: { samples: new Float32Array(ikhlas), sampleRate: 16000 },
  };
  const reference = loadReferenceIndex(ref);
  const runs = [];
  for (const { tier } of registry.tiers) {
    const model = await loadWebModel({
      tier, registry, providers: ['wasm'], threads: 1, wasmPaths: location.origin + '/runtime/',
    });
    try {
      const baseline = baselineEngine({ reference, phrases, model });
      const candidate = candidateEngine({ reference, phrases, model });
      for (const spec of specs) {
        document.querySelector('#status').textContent = 'Running ' + tier + ' · ' + spec.name + ' · ' + spec.mode;
        const { samples, sampleRate } = inputs[spec.audio];
        const pcm = spec.cut ? crop(samples, sampleRate, spec.cut)
          : spec.silenceMs ? silentTail(samples, sampleRate, spec.silenceMs) : samples;
        const old = await run(baseline, spec, pcm, sampleRate);
        const newRun = await run(candidate, spec, pcm, sampleRate);
        runs.push({ tier, provider: model.backend.name, spec, rate: sampleRate, samples: pcm.length, old, newRun });
      }
    } finally {
      await model.backend.release();
    }
  }
  return { crossOriginIsolated, runs };
};
`;
const bundle = await build({ stdin: { contents: client, resolveDir: sdkDir }, bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'warning' });
files.set('/harness.js', ['text/javascript', bundle.outputFiles[0].contents]);
files.set('/', ['text/html', `<!doctype html><meta charset="utf-8"><title>Tilawa position metadata browser verification</title>
<style>
body {font:16px system-ui,sans-serif; color:#19283d; background:#f5f8fb; max-width:1120px; margin:38px auto; padding:0 26px}
h1 {font-size:30px;margin:0 0 8px} #machine,#note {color:#4b586e}
#status {font-weight:650;color:#075d48;background:#e2f4ed;border-radius:8px;padding:14px}
table {width:100%;border-collapse:collapse;background:white;font-variant-numeric:tabular-nums}
th,td {text-align:left;padding:9px 11px;border-bottom:1px solid #dce4ed}
th {background:#edf3fa}
</style>
<h1>Tilawa #98 and #99 · Position evidence</h1><p id="machine">Chromium, WebAssembly</p>
<p id="status">Loading v3 models…</p>
<table><thead><tr><th>Tier</th><th>Recording</th><th>Mode</th><th>Legacy events</th><th>End audio / speech</th><th>Word evidence</th></tr></thead><tbody></tbody></table>
<p id="note"></p><script type="module" src="/harness.js"></script>`]);

const server = createServer((request, response) => {
  const route = new URL(request.url, 'http://localhost').pathname;
  const match = files.get(route);
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  if (!match) return response.writeHead(404).end();
  response.setHeader('Content-Type', match[0]);
  response.end(match[1]);
});

const createdAt = new Date().toISOString();
await mkdir(out, { recursive: true });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;

function key(location) {
  return location && [location.surah, location.ayah, location.word].join(':');
}
function strip({ audioMs, speechMs, freeRun, ...stable }) {
  if (stable.type === 'position') {
    stable.observed = stable.observed.map(({ support, ...candidate }) => candidate);
  }
  return stable;
}
function review(run) {
  const { tier, spec, old, newRun } = run;
  const label = [tier, spec.name, spec.mode].join(' ');
  assert.equal(run.provider, 'onnxruntime-web/wasm', label);
  const stable = newRun.events.map(({ event, ...where }) => ({ ...where, event: strip(event) }));
  assert.deepEqual(stable, old.events, label + ' event stream changed');
  assert.deepEqual(newRun.mistakes, old.mistakes, label + ' verdicts changed');
  const positions = newRun.events.filter(({ event }) => event.type === 'position');
  const live = positions.filter(({ operation }) => operation === 'push');
  const end = positions.at(-1);
  assert.equal(end.operation, 'end', label);
  assert.equal(end.event.freeRun, true, label);
  if (spec.name === 'one-push') assert.ok(live.every(({ event }) => !event.freeRun), label + ' live lock unexpectedly marked');
  const locks = positions.filter(({event}) => event.state === 'locked').flatMap(({event}) => event.observed);
  const supported = locks.filter(candidate => candidate.support !== undefined);
  assert.ok(supported.length > 0, label + ' expected observed word evidence');
  for (const {support:{matched,covered,length}} of supported) {
    assert.ok(Number.isInteger(matched) && Number.isInteger(covered) && Number.isInteger(length)
      && 0 <= matched && matched <= covered && covered <= length, label + ' invalid support counts');
  }
  if (spec.audio === 'prefix') {
    assert.deepEqual(supported[0].support,{matched:5,covered:5,length:5},label);
    assert.deepEqual(locks.at(-1).support,locks.at(-2).support,label + ' repeat changed support');
  }
  const checker = newRun.events.filter(({ event }) => event.type === 'checker').map(({ event }) => event);
  if (spec.audio === 'prefix' || spec.name === 'yasin-clean') assert.deepEqual(checker, [], label);
  if (spec.name === 'yasin-cut-5-8' && spec.mode === 'declared') {
    assert.ok(checker.some(e => e.state === 'confirmed' && e.errorClass === 'omitted_word'), label);
  }
  if (spec.audio === 'prefix') {
    assert.equal(end.event.speechMs, 3520, label);
    assert.equal(end.event.audioMs, spec.silenceMs ? 23920 : 3920, label);
    assert.equal(key(end.event.observed[0].word), '1:1:4', label);
  }
  const groups = new Map();
  for (const { push, event } of live) {
    if (event.state !== 'locked' || event.audioMs === undefined) continue;
    const group = [push, event.audioMs].join('/');
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(key(event.observed[0].word));
  }
  const maxWords = Math.max(0, ...Array.from(groups.values(), set => set.size));
  if (spec.name === 'one-push') assert.equal(maxWords, 4, label + ' expected four fresh locks in the same audio window');
  return {
    tier, name: spec.name, mode: spec.mode, unchanged: true, events: stable.length,
    phase: end.operation, last: key(end.event.observed[0]?.word), freeRun: end.event.freeRun,
    audioMs: end.event.audioMs, speechMs: end.event.speechMs, shared: maxWords, locks: locks.length, supported: supported.length,
    checkerStates: checker.map(({ errorClass, state }) => state + ' ' + errorClass),
    legacyDigest: sha(JSON.stringify(old.events)),
  };
}

try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1250, height: 1080 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.replay === 'function');
  let timeout;
  const result = await Promise.race([
    page.evaluate(config => window.replay(config), { registry, specs }),
    new Promise((_resolve, reject) => { timeout = setTimeout(() => reject(new Error('Browser verification exceeded four minutes')), 240000); }),
  ]).finally(() => clearTimeout(timeout));
  const report = {
    createdAt, base, chromium: browser.version(), architecture: process.arch, node: process.version,
    macOS: execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(),
    device: execFileSync('sysctl', ['-n', 'hw.model'], { encoding: 'utf8' }).trim(),
    runtime: 'ONNX Runtime Web 1.30.0 WASM SIMD, one thread',
    crossOriginIsolated: result.crossOriginIsolated,
    samples: { prefix: sha(prefix), ikhlas: sha(ikhlas), yasin: sha(yasin) },
    modelHashes: Object.fromEntries(registry.tiers.map(t => [t.tier, t.sha256])),
    pageErrors,
    runs: result.runs,
  };
  await writeFile(join(out, 'browser-raw.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(pageErrors, []);
  assert.ok(result.crossOriginIsolated);
  const summaries = result.runs.map(review);
  assert.equal(summaries.length, specs.length * tiers.length);
  const { runs: _, ...metadata } = report;
  await writeFile(join(out, 'browser-results.json'), JSON.stringify({ ...metadata, summaries }, null, 2));
  await page.evaluate(({ summaries, version, macOS, device }) => {
    document.querySelector('#machine').textContent = device + ' · macOS ' + macOS + ' · Chromium ' + version + ' · WASM SIMD, 1 thread';
    document.querySelector('#status').textContent = summaries.length + ' exact baseline comparisons passed after removing only the new metadata fields.';
    for (const s of summaries) {
      const tr = document.createElement('tr');
      for (const value of [s.tier.toUpperCase(), s.name, s.mode, s.events + ' matched', s.audioMs + ' / ' + s.speechMs + ' ms', s.supported + ' / ' + s.locks + ' locks']) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      document.querySelector('tbody').append(tr);
    }
    document.querySelector('#note').textContent = 'The terminal repeat is marked. Four distinct live locks share one decoder watermark in the one-push cases. The repeated position keeps its word evidence.';
  }, { summaries, version: report.chromium, macOS: report.macOS, device: report.device });
  await page.screenshot({ path: join(out, 'browser-evidence.png'), fullPage: true });
  for (const line of summaries) console.log(JSON.stringify(line));
  console.log(summaries.length + ' exact browser comparisons passed on Chromium ' + report.chromium);
} finally {
  await browser?.close();
  server.close();
}
