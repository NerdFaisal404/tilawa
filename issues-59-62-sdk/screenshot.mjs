import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const {chromium}=createRequire(resolve('web/frontend/package.json'))('@playwright/test');
const rows=JSON.parse(await readFile(new URL('verification.json',import.meta.url),'utf8'));
const sec=n=>(n/1000).toFixed(2)+' s';
const b=await chromium.launch();
try{
  const page=await b.newPage({viewport:{width:1230,height:730},deviceScaleFactor:1.5});
  await page.setContent(`<!doctype html><meta charset="utf-8"><title>Tilawa SDK browser verification</title>
  <style>
  *{box-sizing:border-box} body{margin:0;background:#edf3f0;color:#152e29;font:19px -apple-system,BlinkMacSystemFont,sans-serif}
  main{margin:34px auto;border:1px solid #c5d9d1;border-radius:20px;background:white;width:1150px;padding:30px 40px}
  h1{margin:8px 0 10px;font-size:40px;letter-spacing:-.03em} p{margin:8px 0;color:#415e56}
  table{border-collapse:collapse;margin:23px 0;width:100%;text-align:left;table-layout:fixed}
  th,td{padding:13px 12px;border-bottom:1px solid #d9e6df} th{font-size:15px;color:#47655c}
  td:first-child{font-weight:650} .note{background:#e8f2ed;border-radius:10px;padding:15px 20px;line-height:1.5}
  </style><main>
  <p>Apple M1 Pro MacBook Pro · macOS 26.2 · Chromium ${rows[0].browser}</p>
  <h1>Memorization SDK promotion</h1>
  <p>Tilawa issues #59 and #62 · v3 Lite and Full · ONNX Runtime WebAssembly 1.30.0</p>
  <table><thead><tr><th>REPLAY CHECK</th><th>SDK 2.5.1 ENGINE</th><th>PROMOTED ENGINE (LITE AND FULL)</th></tr></thead>
  <tbody>
  <tr><td>Declare one range across surahs</td><td>Rejected with RangeError</td><td>${rows[0].pageFirst} through ${rows[0].pageLast}</td></tr>
  <tr><td>Two whole-ayah omissions</td><td>Full page range unavailable</td><td>Confirmed ${rows[0].confirmedLocations.join(' and ')}</td></tr>
  <tr><td>Cross-surah report export</td><td>Range unavailable</td><td>Validated with the end at ${rows[0].reportEnd}</td></tr>
  <tr><td>Yā-Sīn omitted word, with opt-in</td><td>${sec(rows[0].previousMs)}</td><td>${sec(rows[0].earlyMs)} · 4.40 s earlier</td></tr>
  </tbody></table>
  <p class="note"><strong>Clean page through Al-Ikhlas, Al-Falaq and An-Nas showed zero warnings.</strong><br>
  The complete default Yā-Sīn event streams matched the baseline in both tiers.</p>
  </main>`);
  await page.screenshot({path:new URL('macos-sdk-promotion.png',import.meta.url).pathname});
}finally{await b.close();}
