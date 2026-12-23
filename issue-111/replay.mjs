import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = dirname(fileURLToPath(import.meta.url));
const [mode, repo = process.cwd(), assets = resolve(repo, '../fix-microphone-startup/web/frontend/dist/v3')] = process.argv.slice(2);
if (!['baseline', 'candidate'].includes(mode)) throw Error('Expected baseline or candidate');
const sdk = resolve(repo, 'packages/tilawa-core');
const require = createRequire(join(sdk, 'package.json'));
const playwrightRequire = createRequire(resolve(repo, 'web/frontend/package.json'));
const { build } = require('esbuild');
const { chromium } = playwrightRequire('@playwright/test');
const entry = mode === 'baseline' ? join(cwd, 'baseline-dist/web.js') : join(sdk, 'dist/web.js');
const bundle = await build({
  stdin: { contents: `
    import { createTilawa } from ${JSON.stringify(entry)};
    import { InferenceSession } from 'onnxruntime-web/all';
    const key = w => w && [w.surah,w.ayah,w.word].join(':');
    const samples = async name => new Float32Array(await (await fetch('/' + name + '.f32')).arrayBuffer());
    const chunkSize = 1600;
    const spec = [
      ['lite', 'follow-through', {surah:111,fromAyah:1,toAyah:5}],
      ['lite', 'surah-112', {surah:112,fromAyah:1,toAyah:4}],
      ['full', 'surah-111', {surah:111,fromAyah:1,toAyah:5}],
    ];
    const data = await Promise.all(spec.map(([,name]) => samples(name)));
    const originalRun = InferenceSession.prototype.run;
    const overlapError = 'Regression probe: concurrent run on the same ONNX session';
    let strict = false;
    let submitted = 0;
    let sameSessionOverlaps = 0;
    let maxSameSession = 0;
    let inFlight = new WeakMap();
    InferenceSession.prototype.run = async function(...args) {
      const active = inFlight.get(this) ?? 0;
      submitted++;
      maxSameSession = Math.max(maxSameSession, active + 1);
      if (active) {
        sameSessionOverlaps++;
        if (strict) throw new Error(overlapError);
      }
      inFlight.set(this, active + 1);
      try {
        return await originalRun.apply(this, args);
      } finally {
        inFlight.set(this, inFlight.get(this) - 1);
      }
    };
    const setups = {};
    for(const tier of ['lite','full']) {
      setups[tier] = await createTilawa({assetBase: location.origin + '/v3/', tier, providers:['wasm'],
        threads:1, telemetry:false, recordEvidence:true});
    }
    const run = async (label, schedule, guard, pronunciation, limit) => {
      strict = guard;
      submitted = maxSameSession = sameSessionOverlaps = 0;
      inFlight = new WeakMap();
      const sessions = spec.map(([tier,,passage]) => setups[tier].startMemorization(passage,{pronunciation}));
      const tracks = sessions.map(session => {
        const events = [];
        session.subscribe(event => { if (event.type !== 'capabilities') events.push(event); });
        return events;
      });
      const failures = [];
      const perform = async (index, work) => {
        try { await work(); }
        catch(error) { failures.push({ index, reason: error.message }); }
      };
      const count = Math.min(limit ?? Infinity, Math.max(...data.map(pcm => pcm.length)));
      for(let p=0;p<count;p+=chunkSize) {
        const toRun = sessions.map((session,index) => () => p<data[index].length && session.state==='active'
          ? perform(index, () => session.pushAudio(data[index].subarray(p,p+chunkSize),16000)) : undefined);
        if(schedule === 'all') await Promise.all(toRun.map(fn => fn()));
        else if(schedule === 'split') { await Promise.all([toRun[0](),toRun[2]()]); await toRun[1](); }
        else for(const fn of toRun) await fn();
      }
      const ends = sessions.map((session,index) => () => perform(index, () => session.end()));
      if(schedule === 'all') await Promise.all(ends.map(fn => fn()));
      else if(schedule === 'split') { await Promise.all([ends[0](),ends[2]()]); await ends[1](); }
      else for(const fn of ends) await fn();
      const cases = tracks.map((events,index) => {
        const locks = events.filter(e => e.type === 'position' && e.state === 'locked').map(e => key(e.observed[0]?.word));
        return {name:spec[index][1], locks, events, state:sessions[index].state,
          mistakes:sessions[index].mistakes(), frames:sessions[index].evidence().length};
      });
      for(const session of sessions) session.dispose();
      return {label, pronunciation, failures, submitted, sameSessionOverlaps, maxSameSession, cases};
    };
    window.replay = async ({scenarios, shortened, onlyPlain}) => {
      try {
        const results = [];
        for (const pronunciation of onlyPlain ? [false] : [false,true]) {
          for(const label of scenarios) {
            const schedule = label === 'serial' ? 'serial' : label === 'split' ? 'split' : 'all';
            const result = await run(label,schedule,label === 'guarded',pronunciation,shortened ? 16000 * 8 : undefined);
            results.push(result);
            console.log(JSON.stringify({test:label,pronunciation,submitted:result.submitted,
              failures:result.failures,sameSessionOverlaps:result.sameSessionOverlaps}));
          }
        }
        return {model: Object.fromEntries(Object.entries(setups).map(([tier,t]) => [tier,t.model])), results};
      } finally {
        await Promise.all(Object.values(setups).map(t => t.dispose()));
      }
    };
  `, resolveDir: sdk },
  bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'warning',
});
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  try {
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    if (url === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html><title>Tilawa shared inference replay</title><script type="module" src="/harness.js"></script>');
    } else if (url === '/harness.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(bundle.outputFiles[0].contents);
    } else if (url.startsWith('/v3/')) {
      const filename = join(assets,url.slice(4));
      response.setHeader('Content-Type',url.endsWith('.mjs')?'text/javascript':url.endsWith('.wasm')?'application/wasm':url.endsWith('.json')?'application/json':'application/octet-stream');
      response.end(await readFile(filename));
    } else if (/^\/(surah-11[12]|follow-through)\.f32$/.test(url)) {
      response.setHeader('Content-Type','application/octet-stream');
      response.end(await readFile(join(cwd,url)));
    } else response.writeHead(404).end();
  } catch(error) { console.error(url,error.message); response.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', error => console.error('Page error:', error));
  page.on('console', message => { if (message.type() === 'log') console.error(message.text()); });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => !!window.replay, {timeout:90000});
  const profile = process.env.TILAWA_REPLAY_PROFILE ?? 'full';
  const scenarios = (process.env.TILAWA_REPLAY_CASES ?? 'serial,concurrent,guarded').split(',');
  let deadline;
  const result = await Promise.race([
    page.evaluate(options => window.replay(options), {scenarios,shortened:profile==='smoke',onlyPlain:profile!=='full'}),
    new Promise((_,reject) => { deadline = setTimeout(() => reject(Error('Inference replay exceeded three minutes')), 180000); }),
  ]).finally(() => clearTimeout(deadline));
  const report = {mode, browser:browser.version(), architecture:process.arch, node:process.version,...result};
  await writeFile(join(cwd, (process.env.TILAWA_REPLAY_OUTPUT ?? mode) + '.json'), JSON.stringify(report,null,2));
  for (const {cases,...run} of report.results) {
    const compact = cases.map(({name,locks,events,state,mistakes,frames}) => ({
      name, state, first:locks[0], last:locks.at(-1), count:locks.length, frames, mistakes:mistakes.length,
      eventDigest:createHash('sha256').update(JSON.stringify(events)).digest('hex'),
    }));
    console.log(JSON.stringify({...run,cases:compact}));
  }
} finally { await browser?.close(); server.close(); }
