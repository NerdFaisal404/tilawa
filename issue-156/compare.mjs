// node compare.mjs <baseline prefix> <candidate prefix> [1 = list what remains], in the folder with the outputs of run.mjs
import { readFileSync, readdirSync } from "node:fs";
const [,,a,b,show]=process.argv; const L=p=>new Map(readdirSync(".").filter(f=>f.startsWith(p+"-")&&f.endsWith(".json")).flatMap(f=>JSON.parse(readFileSync(f))).map(t=>[`${t.r}|${t.c}|${t.kind}|${t.a??""}`,t]));
const A=L(a),B=L(b); const MEM=new Set(["wrong_word","omitted_word","added_word","skipped_passage"]); const loc=e=>`${e.location.surah}:${e.location.ayah}:${e.location.word}`;
const strip=(t)=>JSON.stringify(t.ev.filter(e=>e.type==="position"||(MEM.has(e.errorClass)&&!e.id.startsWith("v6-lex"))));
const S={}; const row=k=>S[k]??={takes:0,min:0,notesA:0,notesB:0,confA:0,confB:0,removed:0,added:0,delayed:0,onMistakeA:0,onMistakeB:0,takesOnMistakeA:0,takesOnMistakeB:0};
let same=0,ev=0,lexDiff=0; const delays=[]; const removedElsewhere=[];
for(const [k,x] of A){const y=B.get(k); if(!y){console.log("missing",k);continue} const o=row(x.kind); o.takes++;o.min+=x.sec/60; if(strip(x)===strip(y))same++; else console.log("DIFF",k); ev+=x.ev.length;
 const lex=t=>JSON.stringify(t.ev.filter(e=>e.id?.startsWith("v6-lex")).map(e=>loc(e)+e.push)); if(lex(x)!==lex(y)){lexDiff++;console.log("LEX",k,lex(x),lex(y))}
 const N=t=>t.ev.filter(e=>e.type==="checker"&&!MEM.has(e.errorClass)); const nx=N(x),ny=N(y); o.notesA+=nx.length;o.notesB+=ny.length;o.confA+=nx.filter(e=>e.state==="confirmed").length;o.confB+=ny.filter(e=>e.state==="confirmed").length;
 const mem=t=>t.ev.filter(e=>e.type==="checker"&&MEM.has(e.errorClass)&&e.state==="confirmed");
 const on=(t,e)=>mem(t).some(m=>loc(m)===loc(e)||(x.kind==="skip"&&m.errorClass==="skipped_passage"&&m.location.ayah===x.a&&e.location.ayah===x.a));
 const ax=nx.filter(e=>on(x,e)),by=ny.filter(e=>on(y,e)); o.onMistakeA+=ax.length;o.onMistakeB+=by.length;o.takesOnMistakeA+=ax.length>0;o.takesOnMistakeB+=by.length>0;
 const rest=[...ny]; for(const e of nx){const i=rest.findIndex(f=>loc(f)===loc(e)&&f.errorClass===e.errorClass&&f.state===e.state); if(i<0){o.removed++; if(!on(x,e))removedElsewhere.push(k+" "+loc(e)+" "+e.errorClass+"/"+e.state)} else {const d=rest[i].push-e.push; if(d>0){o.delayed++;delays.push([k,loc(e),e.errorClass,d])} rest.splice(i,1)}} o.added+=rest.length; if(rest.length)console.log("ADDED",k,rest.map(e=>loc(e)+" "+e.errorClass+"/"+e.state).join(", "));
 if(show&&by.length)console.log("REMAIN",k,by.map(e=>`${loc(e)} ${e.errorClass}/${e.state}@${e.push}`).join(", "),"|",y.ev.filter(e=>MEM.has(e.errorClass)).map(e=>`${e.state} ${e.errorClass} ${loc(e)}@${e.push}`).join(" "));}
for(const o of Object.values(S))o.min=+o.min.toFixed(1); console.table(S); console.log({takes:A.size,sameMemAndPosition:same,events:ev,lexDiff}); console.log("delays",delays.map(d=>d.join(" ")).join("\n")); console.log("removed off-mistake",removedElsewhere);
