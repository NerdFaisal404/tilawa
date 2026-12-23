import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [mode, tier, repo = process.cwd(), assets = resolve(repo, '../fix-microphone-startup/web/frontend/dist/v3')] = process.argv.slice(2);
if (!['baseline','candidate'].includes(mode) || !['lite','full'].includes(tier)) {
  throw new Error('Usage: node replay.mjs baseline|candidate lite|full <candidate checkout> <prepared v3 asset directory>');
}
const sdk = resolve(repo, 'packages/tilawa-core');
const { build } = createRequire(join(sdk, 'package.json'))('esbuild');
const { chromium } = createRequire(resolve(repo,'web/frontend/package.json'))('@playwright/test');
const dist = mode === 'baseline' ? join(here,'baseline-dist') : join(sdk,'dist');
const bundle = await build({
  stdin: { contents: `
    import { createTilawa } from ${JSON.stringify(join(dist,'web.js'))};
    import { createRecorder, encodeReport, validateReport } from ${JSON.stringify(join(dist,'report/index.js'))};
    const rate = 16000;
    const key = w => w && [w.surah,w.ayah,w.word].join(':');
    const load = async name => {
      const response = await fetch('/'+name+'.f32');
      if (!response.ok) throw Error(name + ' returned ' + response.status);
      return new Float32Array(await response.arrayBuffer());
    };
    const concat = chunks => {
      const pcm = new Float32Array(chunks.reduce((n,x) => n+x.length,0));
      let at=0;
      for(const chunk of chunks){pcm.set(chunk,at);at+=chunk.length;}
      return pcm;
    };
    const pageRange = {from:{surah:112,ayah:1},to:{surah:114,ayah:6}};
    const yasinRange = {surah:36,fromAyah:1,toAyah:5};
    window.replay = async ({tier,mode}) => {
      const t = await createTilawa({assetBase:location.origin+'/v3/',tier,providers:['wasm'],threads:1,telemetry:false,
        ...(mode==='baseline' ? {} : {recordEvidence:false})});
      try {
        const referenceCases=[];
        for(const [name,declared] of [
          ['cross-page',pageRange],
          ['descending-ayah-cross-surah',{from:{surah:112,ayah:4},to:{surah:113,ayah:1}}],
          ['reversed-surahs',{from:pageRange.to,to:pageRange.from}],
        ]) {
          try{const s=t.startMemorization(declared);referenceCases.push({name,passage:s.passage});s.dispose();}
          catch(e){referenceCases.push({name,exception:e.name,message:e.message});}
        }
        const run = async (name,pcm,passage,policy,report=false) => {
          const s = t.startMemorization(passage,policy);
          const events=[];
          s.subscribe(e => {if(e.type!=='capabilities') events.push(e);});
          const recorder=report ? createRecorder(s,{source:'local-promotion-test',retain:{take:true,maxMs:300_000}}) : undefined;
          let proof;
          try{
            for(let p=0;p<pcm.length;p+=1600) await s.pushAudio(pcm.subarray(p,p+1600),rate);
            await s.end();
            if(recorder){
              const contribution=await recorder.contribution({consent:{policy:'local-test',version:'test',send:true,training:false,publicDataset:false},incidents:[]});
              const encoded=encodeReport(contribution);
              const validation=await validateReport(encoded.json,encoded.wav);
              proof={passage:contribution.session.passage,errors:validation.errors};
            }
            const locks=events.filter(e=>e.type==='position'&&e.state==='locked').map(e=>key(e.observed[0]?.word));
            const checker=events.filter(e=>e.type==='checker').map(e=>({state:e.state, word:key(e.location), errorClass:e.errorClass, timeMs:e.timeMs}));
            const result={name,passage:s.passage,first:locks[0],last:locks.at(-1),checker,events,mistakes:s.mistakes().map(e=>({errorClass:e.errorClass,word:key(e.location),timeMs:e.timeMs})),report:proof};
            console.log(JSON.stringify({tier,mode,name,first:result.first,last:result.last,mistakes:result.mistakes}));
            return result;
          } finally {recorder?.dispose();s.dispose();}
        };
        const yasin = await load('yasin');
        const edited = concat([yasin.subarray(0,5*rate),yasin.subarray(8*rate)]);
        const early = {confirmOmission:{afterWords:2}};
        const runs=[
          await run('yasin-clean',yasin,yasinRange),
          await run('yasin-cut-default',edited,yasinRange),
          await run('yasin-cut-opt-in',edited,yasinRange,early),
        ];
        if(mode==='candidate'){
          const ids=[...Array.from({length:4},(_,i)=>112001+i),...Array.from({length:5},(_,i)=>113001+i),...Array.from({length:6},(_,i)=>114001+i)];
          const audio=new Map(await Promise.all(ids.map(async id=>[id,await load(String(id))])));
          for (const [name,omit] of [['page-clean',0],['page-skip-113:3',113003],['page-skip-114:3',114003]]) {
            runs.push(await run(name,concat(ids.filter(id=>id!==omit).map(id=>audio.get(id))),pageRange));
          }
          const boundary={from:{surah:112,ayah:4},to:{surah:113,ayah:1}};
          const basmala = await load('001001');
          runs.push(await run('descending-ayah-report',concat([audio.get(112004),basmala,audio.get(113001)]),boundary,undefined,true));
        }
        return {mode,tier,model:t.model,referenceCases,runs};
      } finally{await t.dispose();}
    };
  `, resolveDir: sdk },
  bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'warning',
});
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname;
  try {
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    if (url === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html><title>Tilawa engine promotion replay</title><script type="module" src="/harness.js"></script>');
    } else if (url === '/harness.js') {
      response.setHeader('Content-Type','text/javascript');
      response.end(bundle.outputFiles[0].contents);
    } else if (url.startsWith('/v3/')) {
      const suffix = url.split('.').at(-1);
      const mime = {mjs:'text/javascript',wasm:'application/wasm',json:'application/json'};
      response.setHeader('Content-Type', mime[suffix] || 'application/octet-stream');
      response.end(await readFile(join(assets,url.slice(4))));
    } else if (/^\/(\d{6}|yasin)\.f32$/.test(url)) {
      response.setHeader('Content-Type','application/octet-stream');
      response.end(await readFile(join(here,url)));
    } else response.writeHead(404).end();
  } catch (e) { console.error(url,e.message);response.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('Browser error:',e));
  page.on('console', message => { if (message.type() === 'log') console.log(message.text()); });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => !!window.replay, null, { timeout:60000 });
  let timeout;
  const result = await Promise.race([
    page.evaluate(options => window.replay(options), {mode,tier}),
    new Promise((_,reject) => { timeout=setTimeout(() => reject(new Error('Replay exceeded four minutes')),240000); }),
  ]).finally(() => clearTimeout(timeout));
  const record={browser:browser.version(),arch:process.arch,...result};
  await writeFile(join(here,mode+'-'+tier+'.json'), JSON.stringify(record,null,2));
  for(const r of record.runs) console.log(JSON.stringify({
    name:r.name, first:r.first,last:r.last,mistakes:r.mistakes, report:r.report,
    digest:createHash('sha256').update(JSON.stringify(r.events)).digest('hex'),
  }));
} finally { await browser?.close(); server.close(); }
