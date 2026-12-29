// node fat.mjs <repo, built> <out.json> <data folder> <shard i/n>: whole Al-Fatiha recordings, declared, Pronunciation Mode
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const [,,root,out,S,shard]=process.argv,[si,sn]=shard.split("/").map(Number); const sdk=await import(`${root}/packages/sdk/dist/node.js`),core=await import(`${root}/packages/core/dist/index.js`);
const A=(process.env.ASSETS??`${root}/packages/core/assets`)+"/"; const index=core.loadReferenceIndex(JSON.parse(readFileSync(A+"ref-v6-45.json","utf8"))),phrases=JSON.parse(readFileSync(A+"phrases-v1.json","utf8"));
const model=await sdk.loadNodeModel(S+"/mdl",{verifierPath:S+"/models/tilawa-v6-verifier-int8-2.onnx",verifierManifest:JSON.parse(readFileSync(S+"/mdl/ver.json")),gate:core.defaultV6GateConfig(),threads:1});
let spans=[]; const vc=model.verifier.verifyCandidate.bind(model.verifier); model.verifier.verifyCandidate=(s,...r)=>{if(s.kind==="aligned_word"&&!r[3]?.includePass)spans.push([s.wi,s.pausedBefore,s.start10ms,s.end10ms]);return vc(s,...r)};
const eng=sdk.createEngine({reference:index,phrases,model,requireVerifier:true}),res=[]; const files=readdirSync(S+"/fat").filter(f=>f.endsWith(".wav")).sort();
for(let i=si;i<files.length;i+=sn){spans=[];const w=await sdk.readWav(S+"/fat/"+files[i]);if(w.samples.length>16000*150)continue;const pcm=new Float32Array(w.samples.length+16000);pcm.set(w.samples);const s=eng.startMemorization({surah:1,fromAyah:1,toAyah:7},{pronunciation:true}),ev=[];s.subscribe(e=>e.type==="capabilities"||ev.push(e));for(let a=0;a<pcm.length;a+=1600)await s.pushAudio(pcm.subarray(a,a+1600),16000);await s.end();
res.push({id:files[i].split(".")[0],sec:pcm.length/16000,ev,spans:spans.map(([wi,p,a,b])=>{const x=index.words[wi];return [`${x.surah}:${x.ayah}:${x.word}`,p,a,b]})})}
writeFileSync(out,JSON.stringify(res));await model.backend.release();
