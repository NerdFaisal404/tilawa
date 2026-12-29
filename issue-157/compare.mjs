// node evcmp.mjs <baseline prefix> <candidate prefix>: every event of every take, then the `observed` text of hold notes
import { readFileSync, readdirSync } from "node:fs";
const [,,a,b]=process.argv; const L=p=>new Map(readdirSync(".").filter(f=>f.startsWith(p+"-")&&f.endsWith(".json")).flatMap(f=>JSON.parse(readFileSync(f))).map(t=>[`${t.r}|${t.c}|${t.kind}|${t.a??""}`,t]));
const A=L(a),B=L(b),HOLD=new Set(["madd_natural","ghunna","missing_shadda"]); let takes=0,min=0,ev=0,same=0,sameButText=0,missing=0; const o={notes:0,textChanged:0,longerBy3Before:0,longerBy3After:0,equalBefore:0,equalAfter:0,longerBy3AfterList:[]}; let otherText=0; const ex=[];
const blank=e=>JSON.stringify(HOLD.has(e.errorClass)?{...e,observed:0}:e);
for(const [k,y] of B){const x=A.get(k); if(!x){missing++;continue} takes++;min+=y.sec/60;ev+=y.ev.length; if(JSON.stringify(x.ev)===JSON.stringify(y.ev)&&JSON.stringify(x.mistakes)===JSON.stringify(y.mistakes))same++; if(x.ev.length===y.ev.length&&x.ev.every((e,i)=>blank(e)===blank(y.ev[i])))sameButText++; else console.log("DIFF",k);
 x.ev.forEach((e,i)=>{if(e.type!=="checker"||!HOLD.has(e.errorClass))return;const f=y.ev[i],n=e.expected.length;o.notes++;if(e.observed!==f.observed){o.textChanged++;if(ex.length<400&&o.textChanged%25===1)ex.push(`${e.location.surah}:${e.location.ayah}:${e.location.word} ${e.errorClass} | ${e.expected} | ${e.observed} | ${f.observed}`)}
 o.longerBy3Before+=e.observed.length>=n+3;if(f.observed.length>=n+3){o.longerBy3After++;o.longerBy3AfterList.push(k+" "+e.expected+" "+f.observed)}o.equalBefore+=e.observed===e.expected;o.equalAfter+=f.observed===f.expected})}
console.log({takes,minutes:+min.toFixed(1),events:ev,identicalTakes:same,identicalButHoldText:sameButText,missing});console.log(o);console.log(ex.join("\n"));
