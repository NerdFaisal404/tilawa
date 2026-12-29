// node [--jitless] engine-time.mjs <repo, built> <data folder, see issue-156/README.md> <pronunciation 0|1> [recitation id]
import { readFileSync, existsSync } from "node:fs";
const [,,root,S,pron,r="6",mult="1"]=process.argv;
const sdk=await import(`${root}/packages/sdk/dist/node.js`), core=await import(`${root}/packages/core/dist/index.js`);
const WA=`${root}/packages/core/assets/`;
const index=core.loadReferenceIndex(JSON.parse(readFileSync(WA+"ref-v6-45.json","utf8"))), phrases=JSON.parse(readFileSync(WA+"phrases-v1.json","utf8"));
const model=await sdk.loadNodeModel(S+"/mdl",{verifierPath:S+"/models/tilawa-v6-verifier-int8-2.onnx",verifierManifest:JSON.parse(readFileSync(S+"/mdl/ver.json")),gate:core.defaultV6GateConfig(),threads:1});
let ortMs=0; const wrap=b=>{const f=b.run.bind(b);b.run=async x=>{const t=performance.now();try{return await f(x)}finally{ortMs+=performance.now()-t}}}; wrap(model.backend); wrap(model.verifier.backend);
const eng=sdk.createEngine({reference:index,phrases,model,requireVerifier:true});
const parts=[];for(const [c,n] of [[78,12]])for(let a=1;a<=n;a++){const p=`${S}/wav/${r}-${c}-${a}.mp3.wav`;if(existsSync(p))parts.push((await sdk.readWav(p)).samples)}
let pcm=new Float32Array(parts.reduce((s,x)=>s+x.length,0));let k=0;for(const x of parts){pcm.set(x,k);k+=x.length}
for(const free of [false,true]){ortMs=0;const s=free?eng.startFreeRecitation({pronunciation:pron==="1"}):eng.startMemorization({surah:78,fromAyah:1,toAyah:12},{pronunciation:pron==="1"});
const t0=performance.now();for(let i=0;i<pcm.length;i+=1600)await s.pushAudio(pcm.subarray(i,i+1600),16000);await s.end();const t=performance.now()-t0,sec=pcm.length/16000;
console.log({free,pron,sec:sec.toFixed(0),totalMsPerSec:(t/sec).toFixed(1),ort:(ortMs/sec).toFixed(1),js:((t-ortMs)/sec).toFixed(1)})}
await model.backend.release();
