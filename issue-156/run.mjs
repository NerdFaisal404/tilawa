// node run.mjs <repo with packages/core and packages/sdk built> <out.json> <recitation ids> <data dir> [shard i/n] [surahs]
// <data dir>: mdl/ (manifest.json, model.onnx, ver.json), models/, seg/ and wav/, see README.md.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const [,, root, out, recs, S, shard="0/1", surahs="2,78,112,113,114"] = process.argv; const [si,sn]=shard.split("/").map(Number); let ti=0;
const sdk = await import(`${root}/packages/sdk/dist/node.js`);
const core = await import(`${root}/packages/core/dist/index.js`);
const A=`${root}/packages/core/assets/`;
const index = core.loadReferenceIndex(JSON.parse(readFileSync(A+"ref-v6-45.json","utf8")));
const phrases = JSON.parse(readFileSync(A+"phrases-v1.json","utf8"));
const vm = JSON.parse(readFileSync(S+"/mdl/ver.json","utf8"));
const model = await sdk.loadNodeModel(S+"/mdl",{verifierPath:S+"/models/tilawa-v6-verifier-int8-2.onnx",...(vm&&{verifierManifest:vm}),gate:core.defaultV6GateConfig(),threads:1});
const eng = sdk.createEngine({reference:index,phrases,model,requireVerifier:true});
const ay = async (r,c,a)=>{const p=`${S}/wav/${r}-${c}-${a}.mp3.wav`; if(!existsSync(p)) return null; const w=await sdk.readWav(p); const j=JSON.parse(readFileSync(`${S}/seg/${r}-${c}-${a}.json`)).audio_files[0].segments.map(s=>[s[1],s[2],s[3]]); return {s:w.samples,seg:new Map(j.map(x=>[x[0],[x[1]*16,x[2]*16]]))};};
const P={2:[1,5],78:[1,8],112:[1,4],113:[1,5],114:[1,6]};
const takes=[];
for(const c of Object.keys(P).map(Number)){const n=P[c][1]; takes.push({c,n,kind:"clean"});
 for(let a=2;a<n;a++) takes.push({c,n,kind:"skip",a});
 for(let a=2;a<n;a++) takes.push({c,n,kind:"swap",a,from:a===2?3:a-1});
 for(let a=2;a<n;a++) takes.push({c,n,kind:"cut",a});}
const res=[]; const cat=(l)=>{const o=new Float32Array(l.reduce((s,x)=>s+x.length,0));let k=0;for(const x of l){o.set(x,k);k+=x.length}return o};
for(const r of recs.split(",")) for(const t of takes){
  if(!surahs.split(",").includes(String(t.c))) continue; if(ti++%sn!==si) continue;
  const parts=[]; let ok=true, word=null;
  for(let a=1;a<=t.n;a++){ const x=await ay(r,t.c,a); if(!x){ok=false;break}
    if(t.a===a&&t.kind==="skip") continue;
    if(t.a===a&&t.kind!=="clean"){ const nw=Math.max(...x.seg.keys()); word=nw>=3?nw-1:nw; const g=x.seg.get(word); if(!g){ok=false;break}
      parts.push(x.s.subarray(0,g[0])); if(t.kind==="swap"){const y=await ay(r,t.c,t.from); const lw=Math.max(...y.seg.keys()); const h=y.seg.get(lw>=3?2:lw); if(!h){ok=false;break} parts.push(y.s.subarray(h[0],h[1]));}
      parts.push(x.s.subarray(g[1])); continue;}
    parts.push(x.s);}
  if(!ok) continue; parts.push(new Float32Array(16000));
  const pcm=cat(parts); const s=eng.startMemorization({surah:t.c,fromAyah:1,toAyah:t.n},{pronunciation:true}); const ev=[]; let at=0;
  s.subscribe(e=>{if(e.type!=="capabilities")ev.push({push:at,...e})});
  for(let i=0;i<pcm.length;i+=1600){at=i/16; await s.pushAudio(pcm.subarray(i,i+1600),16000);} at=pcm.length/16; await s.end();
  res.push({r,...t,word,sec:pcm.length/16000,ev,mistakes:s.mistakes()});
}
writeFileSync(out,JSON.stringify(res)); await model.backend.release();
